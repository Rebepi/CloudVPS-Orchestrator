import datetime
import hashlib
import secrets
from fastapi import APIRouter, Depends, HTTPException, Response, Request, status
import pyotp
from sqlalchemy.orm import Session
from ..config import settings
from ..models.base import get_db
from ..models.entities import User, Session as UserSession, Invitation, UserQuota, PasswordResetToken, utcnow
from ..security.auth import (
    hash_password, verify_password, hash_token,
    create_session, revoke_session, revoke_all_user_sessions,
    set_session_cookie, clear_session_cookie, get_current_user, record_audit
)
from ..schemas.api_schemas import (
    UserLogin, UserRegister, UserResponse,
    PasswordChangeRequest, PasswordResetRequest, PasswordResetConfirm,
    MfaSetupResponse, MfaEnableRequest, MfaVerifyRequest, MfaDisableRequest
)

router = APIRouter(prefix="/auth", tags=["Authentication"])

@router.post("/login")
def login(req: UserLogin, response: Response, request: Request, db: Session = Depends(get_db)):
    ip = request.client.host if request.client else None
    user = db.query(User).filter(User.email == req.email).first()

    if not user:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid email or password")

    if user.locked_until and user.locked_until > utcnow():
        remaining = int((user.locked_until - utcnow()).total_seconds())
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail=f"Account temporarily locked due to failed attempts. Try again in {remaining} seconds."
        )

    if not verify_password(req.password, user.hashed_password):
        user.failed_login_attempts = (user.failed_login_attempts or 0) + 1
        if user.failed_login_attempts >= 5:
            user.locked_until = utcnow() + datetime.timedelta(minutes=15)
            record_audit(db, user.id, "user.locked", "user", str(user.id), {"reason": "too_many_failed_logins"}, ip)
        db.commit()
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid email or password")

    if not user.is_active:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Account is deactivated")

    if user.mfa_enabled:
        if not req.mfa_code:
            challenge_raw = secrets.token_urlsafe(32)
            challenge_hash = hash_token(challenge_raw)
            sess = UserSession(
                user_id=user.id,
                token_hash=challenge_hash,
                expires_at=utcnow() + datetime.timedelta(minutes=5),
                ip_address=ip
            )
            db.add(sess)
            db.commit()
            return {
                "status": "mfa_required",
                "challenge_token": challenge_raw,
                "message": "Two-factor authentication code required"
            }

        totp = pyotp.TOTP(user.mfa_secret)
        code_valid = totp.verify(req.mfa_code, valid_window=1)
        if not code_valid and user.mfa_recovery_hashes:
            req_hash = hashlib.sha256(req.mfa_code.strip().encode("utf-8")).hexdigest()
            if req_hash in user.mfa_recovery_hashes:
                user.mfa_recovery_hashes.remove(req_hash)
                code_valid = True
                record_audit(db, user.id, "mfa.recovery_code_used", "user", str(user.id), None, ip)

        if not code_valid:
            raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid two-factor code or recovery code")

    user.failed_login_attempts = 0
    user.locked_until = None
    db.commit()

    sess_rec, raw_token = create_session(db, user.id, ip, request.headers.get("user-agent"))
    set_session_cookie(response, raw_token)
    record_audit(db, user.id, "user.login", "user", str(user.id), None, ip)

    return {
        "status": "success",
        "token": raw_token,
        "user": {
            "id": user.id,
            "email": user.email,
            "role": user.role,
            "mfa_enabled": user.mfa_enabled
        }
    }

@router.post("/mfa/verify")
def verify_mfa_login(req: MfaVerifyRequest, response: Response, request: Request, db: Session = Depends(get_db)):
    ip = request.client.host if request.client else None
    c_hash = hash_token(req.challenge_token)
    challenge_sess = db.query(UserSession).filter(
        UserSession.token_hash == c_hash,
        UserSession.revoked == False,
        UserSession.expires_at > utcnow()
    ).first()

    if not challenge_sess:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid or expired challenge token")

    user = db.query(User).filter(User.id == challenge_sess.user_id, User.is_active == True).first()
    if not user or not user.mfa_enabled or not user.mfa_secret:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="MFA not configured for user")

    totp = pyotp.TOTP(user.mfa_secret)
    code_valid = totp.verify(req.code, valid_window=1)
    if not code_valid and user.mfa_recovery_hashes:
        req_hash = hashlib.sha256(req.code.strip().encode("utf-8")).hexdigest()
        if req_hash in user.mfa_recovery_hashes:
            user.mfa_recovery_hashes.remove(req_hash)
            code_valid = True
            record_audit(db, user.id, "mfa.recovery_code_used", "user", str(user.id), None, ip)

    if not code_valid:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid MFA code")

    challenge_sess.revoked = True
    db.commit()

    sess_rec, raw_token = create_session(db, user.id, ip, request.headers.get("user-agent"))
    set_session_cookie(response, raw_token)
    record_audit(db, user.id, "user.login_mfa_verified", "user", str(user.id), None, ip)

    return {
        "status": "success",
        "token": raw_token,
        "user": {
            "id": user.id,
            "email": user.email,
            "role": user.role,
            "mfa_enabled": user.mfa_enabled
        }
    }

@router.post("/mfa/setup", response_model=MfaSetupResponse)
def setup_mfa(current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    secret = pyotp.random_base32()
    current_user.mfa_secret = secret
    db.commit()
    uri = pyotp.totp.TOTP(secret).provisioning_uri(
        name=current_user.email,
        issuer_name="VPS Platform"
    )
    return MfaSetupResponse(secret=secret, otpauth_url=uri)

@router.post("/mfa/enable")
def enable_mfa(req: MfaEnableRequest, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    if not current_user.mfa_secret:
        raise HTTPException(status_code=400, detail="MFA setup has not been initiated")

    totp = pyotp.TOTP(current_user.mfa_secret)
    if not totp.verify(req.code, valid_window=1):
        raise HTTPException(status_code=400, detail="Verification code is invalid")

    recovery_codes = [secrets.token_hex(4).upper() for _ in range(8)]
    recovery_hashes = [hashlib.sha256(c.encode("utf-8")).hexdigest() for c in recovery_codes]

    current_user.mfa_enabled = True
    current_user.mfa_recovery_hashes = recovery_hashes
    db.commit()

    record_audit(db, current_user.id, "mfa.enabled", "user", str(current_user.id))
    return {
        "status": "enabled",
        "recovery_codes": recovery_codes,
        "message": "Store these recovery codes securely. They will not be shown again."
    }

@router.post("/mfa/disable")
def disable_mfa(req: MfaDisableRequest, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    if not verify_password(req.current_password, current_user.hashed_password):
        raise HTTPException(status_code=401, detail="Current password incorrect")

    if current_user.mfa_secret:
        totp = pyotp.TOTP(current_user.mfa_secret)
        if not totp.verify(req.code, valid_window=1):
            raise HTTPException(status_code=400, detail="Invalid two-factor code")

    current_user.mfa_enabled = False
    current_user.mfa_secret = None
    current_user.mfa_recovery_hashes = None
    db.commit()

    record_audit(db, current_user.id, "mfa.disabled", "user", str(current_user.id))
    return {"status": "disabled"}

@router.post("/register")
def register(req: UserRegister, response: Response, request: Request, db: Session = Depends(get_db)):
    ip = request.client.host if request.client else None
    token_hash = hash_token(req.invitation_token)

    invitation = db.query(Invitation).filter(
        Invitation.token_hash == token_hash,
        Invitation.used_at.is_(None)
    ).with_for_update().first()

    if not invitation or invitation.expires_at < utcnow():
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid or expired invitation token")

    if invitation.email.lower() != req.email.lower():
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Email does not match invitation recipient")

    existing_user = db.query(User).filter(User.email == req.email.lower()).first()
    if existing_user:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="User already registered")

    user = User(
        email=req.email.lower(),
        hashed_password=hash_password(req.password),
        role=invitation.role,
        is_active=True
    )
    db.add(user)
    db.flush()

    quota = UserQuota(user_id=user.id)
    db.add(quota)

    invitation.used_at = utcnow()
    db.commit()

    sess_rec, raw_token = create_session(db, user.id, ip, request.headers.get("user-agent"))
    set_session_cookie(response, raw_token)
    record_audit(db, user.id, "user.register", "user", str(user.id), None, ip)

    return {
        "status": "success",
        "token": raw_token,
        "user": {
            "id": user.id,
            "email": user.email,
            "role": user.role,
            "mfa_enabled": user.mfa_enabled
        }
    }

@router.post("/password/change")
def change_password(req: PasswordChangeRequest, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    if not verify_password(req.current_password, current_user.hashed_password):
        raise HTTPException(status_code=400, detail="Current password incorrect")

    current_user.hashed_password = hash_password(req.new_password)
    db.commit()
    record_audit(db, current_user.id, "user.password_changed", "user", str(current_user.id))
    return {"status": "password_changed"}

@router.post("/password/reset-request")
def request_password_reset(req: PasswordResetRequest, db: Session = Depends(get_db)):
    user = db.query(User).filter(User.email == req.email).first()
    if user and user.is_active:
        raw_token = secrets.token_urlsafe(32)
        t_hash = hash_token(raw_token)
        prt = PasswordResetToken(
            user_id=user.id,
            token_hash=t_hash,
            expires_at=utcnow() + datetime.timedelta(hours=2)
        )
        db.add(prt)
        db.commit()
        record_audit(db, user.id, "user.password_reset_requested", "user", str(user.id))
        return {
            "status": "initiated",
            "reset_token": raw_token,
            "message": "Reset token generated. In production, this is sent securely via internal notification/channel."
        }
    return {"status": "initiated", "message": "If the account exists, a reset instruction has been generated."}

@router.post("/password/reset-confirm")
def confirm_password_reset(req: PasswordResetConfirm, db: Session = Depends(get_db)):
    t_hash = hash_token(req.token)
    prt = db.query(PasswordResetToken).filter(
        PasswordResetToken.token_hash == t_hash,
        PasswordResetToken.used_at.is_(None)
    ).with_for_update().first()

    if not prt or prt.expires_at < utcnow():
        raise HTTPException(status_code=400, detail="Invalid or expired reset token")

    user = db.query(User).filter(User.id == prt.user_id).first()
    if not user:
        raise HTTPException(status_code=404, detail="User not found")

    user.hashed_password = hash_password(req.new_password)
    user.locked_until = None
    user.failed_login_attempts = 0
    prt.used_at = utcnow()
    revoke_all_user_sessions(db, user.id)
    db.commit()

    record_audit(db, user.id, "user.password_reset_confirmed", "user", str(user.id))
    return {"status": "password_reset_successful"}

@router.post("/logout")
def logout(request: Request, response: Response, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    token = request.cookies.get(settings.cookie_name)
    if token:
        revoke_session(db, token)
    elif hasattr(request.state, "session_id"):
        db.query(UserSession).filter(UserSession.id == request.state.session_id).update({"revoked": True})
        db.commit()
    clear_session_cookie(response)
    return {"status": "logged_out"}

@router.post("/logout-all")
def logout_all(response: Response, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    revoke_all_user_sessions(db, current_user.id)
    clear_session_cookie(response)
    return {"status": "all_sessions_revoked"}

@router.get("/me")
def get_me(current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    quota = db.query(UserQuota).filter(UserQuota.user_id == current_user.id).first()
    return {
        "id": current_user.id,
        "email": current_user.email,
        "role": current_user.role,
        "is_active": current_user.is_active,
        "mfa_enabled": current_user.mfa_enabled,
        "created_at": current_user.created_at,
        "quota": {
            "max_instances": quota.max_instances if quota else 3,
            "max_vcpu": quota.max_vcpu if quota else 8,
            "max_memory_gib": round(quota.max_memory_bytes / (1024**3), 2) if quota else 16.0,
            "max_disk_gib": round(quota.max_disk_bytes / (1024**3), 2) if quota else 80.0
        } if quota else None
    }