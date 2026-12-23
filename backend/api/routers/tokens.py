import datetime
import hashlib
import secrets
from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session
from ..models.base import get_db
from ..models.entities import ApiToken, User, utcnow
from ..security.auth import get_current_user, record_audit, hash_token
from ..schemas.api_schemas import ApiTokenCreateRequest, ApiTokenResponse, ApiTokenCreatedResponse

router = APIRouter(prefix="/tokens", tags=["API Tokens"])

@router.get("", response_model=list[ApiTokenResponse])
def list_api_tokens(current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    return db.query(ApiToken).filter(ApiToken.user_id == current_user.id, ApiToken.revoked == False).all()

@router.post("", response_model=ApiTokenCreatedResponse, status_code=status.HTTP_201_CREATED)
def create_api_token(req: ApiTokenCreateRequest, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    raw_secret = f"vps_{secrets.token_urlsafe(32)}"
    t_hash = hash_token(raw_secret)
    expires_at = None
    if req.expires_in_days:
        expires_at = utcnow() + datetime.timedelta(days=req.expires_in_days)

    token_obj = ApiToken(
        user_id=current_user.id,
        name=req.name.strip(),
        token_hash=t_hash,
        scopes=req.scopes,
        expires_at=expires_at,
        revoked=False
    )
    db.add(token_obj)
    db.commit()
    db.refresh(token_obj)

    record_audit(db, current_user.id, "api_token.create", "api_token", str(token_obj.id), {"name": req.name})

    return ApiTokenCreatedResponse(
        id=token_obj.id,
        name=token_obj.name,
        scopes=token_obj.scopes or [],
        expires_at=token_obj.expires_at,
        last_used_at=token_obj.last_used_at,
        revoked=token_obj.revoked,
        created_at=token_obj.created_at,
        token=raw_secret
    )

@router.delete("/{token_id}")
def revoke_api_token(token_id: int, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    token_obj = db.query(ApiToken).filter(ApiToken.id == token_id).first()
    if not token_obj:
        raise HTTPException(status_code=404, detail="API token not found")

    if current_user.role not in ("admin", "operator") and token_obj.user_id != current_user.id:
        raise HTTPException(status_code=403, detail="Not authorized")

    token_obj.revoked = True
    db.commit()
    record_audit(db, current_user.id, "api_token.revoke", "api_token", str(token_id))
    return {"status": "revoked", "id": token_id}