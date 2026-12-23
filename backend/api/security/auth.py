import datetime
import hashlib
import secrets
from argon2 import PasswordHasher
from argon2.exceptions import VerifyMismatchError, InvalidHashError
from fastapi import Depends, HTTPException, Request, Response, status
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials
from sqlalchemy.orm import Session
from ..config import settings
from ..models.base import get_db
from ..models.entities import User, Session as UserSession, AuditEvent, ApiToken, utcnow

ph = PasswordHasher()
security_bearer = HTTPBearer(auto_error=False)

def hash_password(password: str) -> str:
    return ph.hash(password)

def verify_password(plain_password: str, hashed_password: str) -> bool:
    try:
        return ph.verify(hashed_password, plain_password)
    except (VerifyMismatchError, InvalidHashError):
        return False

def hash_token(raw_token: str) -> str:
    return hashlib.sha256(raw_token.encode("utf-8")).hexdigest()

def create_session(db: Session, user_id: int, ip_address: str | None = None, user_agent: str | None = None) -> tuple[UserSession, str]:
    raw_token = secrets.token_urlsafe(32)
    t_hash = hash_token(raw_token)
    expires_at = utcnow() + datetime.timedelta(hours=settings.session_expire_hours)
    session_record = UserSession(
        user_id=user_id,
        token_hash=t_hash,
        expires_at=expires_at,
        ip_address=ip_address,
        user_agent=user_agent
    )
    db.add(session_record)
    db.commit()
    db.refresh(session_record)
    return session_record, raw_token

def revoke_session(db: Session, raw_token: str) -> bool:
    t_hash = hash_token(raw_token)
    sess = db.query(UserSession).filter(UserSession.token_hash == t_hash, UserSession.revoked == False).first()
    if sess:
        sess.revoked = True
        db.commit()
        return True
    return False

def revoke_all_user_sessions(db: Session, user_id: int) -> int:
    count = db.query(UserSession).filter(UserSession.user_id == user_id, UserSession.revoked == False).update({"revoked": True})
    db.commit()
    return count

def set_session_cookie(response: Response, raw_token: str) -> None:
    response.set_cookie(
        key=settings.cookie_name,
        value=raw_token,
        httponly=True,
        secure=settings.cookie_secure,
        samesite=settings.cookie_samesite,
        max_age=settings.session_expire_hours * 3600,
        path="/"
    )

def clear_session_cookie(response: Response) -> None:
    response.delete_cookie(key=settings.cookie_name, path="/")

def verify_csrf(request: Request) -> None:
    if request.method in ("POST", "PUT", "DELETE", "PATCH"):
        origin = request.headers.get("origin")
        referer = request.headers.get("referer")
        host = request.headers.get("host")
        allowed_origins = settings.allowed_hosts
        if origin:
            clean_origin = origin.split("://")[-1]
            if host and clean_origin != host and clean_origin not in allowed_origins:
                raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Cross-origin request blocked")
        elif referer:
            clean_ref = referer.split("://")[-1].split("/")[0]
            if host and clean_ref != host and clean_ref not in allowed_origins:
                raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Cross-origin referer blocked")

def get_current_user(
    request: Request,
    credentials: HTTPAuthorizationCredentials | None = Depends(security_bearer),
    db: Session = Depends(get_db)
) -> User:
    token = None
    is_api_token = False
    if credentials:
        token = credentials.credentials
        is_api_token = token.startswith("vps_")
    elif settings.cookie_name in request.cookies:
        token = request.cookies[settings.cookie_name]
        verify_csrf(request)

    if not token:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Not authenticated")

    t_hash = hash_token(token)

    if is_api_token:
        api_token = db.query(ApiToken).filter(
            ApiToken.token_hash == t_hash,
            ApiToken.revoked == False
        ).first()
        if api_token:
            if api_token.expires_at and api_token.expires_at < utcnow():
                raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="API token expired")
            api_token.last_used_at = utcnow()
            db.commit()
            user = db.query(User).filter(User.id == api_token.user_id, User.is_active == True).first()
            if not user:
                raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="User inactive or not found")
            request.state.api_token = api_token
            return user
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid API token")

    session_record = db.query(UserSession).filter(
        UserSession.token_hash == t_hash,
        UserSession.revoked == False,
        UserSession.expires_at > utcnow()
    ).first()

    if session_record:
        user = db.query(User).filter(User.id == session_record.user_id, User.is_active == True).first()
        if user:
            request.state.session_id = session_record.id
            return user

    raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid or expired session")

def require_role(roles: list[str]):
    def role_checker(current_user: User = Depends(get_current_user)) -> User:
        if current_user.role not in roles:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Insufficient permissions")
        return current_user
    return role_checker

def record_audit(
    db: Session,
    actor_id: int | None,
    action: str,
    target_type: str,
    target_id: str | None = None,
    details: dict | None = None,
    ip: str | None = None
) -> None:
    event = AuditEvent(
        actor_id=actor_id,
        action=action,
        target_type=target_type,
        target_id=str(target_id) if target_id is not None else None,
        details=details or {},
        ip_address=ip
    )
    db.add(event)
    try:
        db.commit()
    except Exception:
        db.rollback()