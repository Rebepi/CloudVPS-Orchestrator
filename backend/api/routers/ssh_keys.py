import base64
import hashlib
from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session
from ..models.base import get_db
from ..models.entities import SshKey, User
from ..security.auth import get_current_user, record_audit
from ..schemas.api_schemas import SshKeyCreate, SshKeyResponse, SshKeyEmailBackupRequest
from ..services.email_service import send_ssh_key_backup_email

router = APIRouter(prefix="/ssh-keys", tags=["SSH Keys"])

def parse_and_validate_openssh(public_key_str: str) -> tuple[str, str, str]:
    cleaned = public_key_str.strip()
    if "PRIVATE KEY" in cleaned:
        raise ValueError("Private SSH keys are strictly forbidden")

    parts = cleaned.split()
    if len(parts) < 2:
        raise ValueError("Invalid OpenSSH public key format")

    key_type = parts[0]
    valid_types = {
        "ssh-ed25519", "ssh-rsa",
        "ecdsa-sha2-nistp256", "ecdsa-sha2-nistp384", "ecdsa-sha2-nistp521"
    }
    if key_type not in valid_types:
        raise ValueError(f"Unsupported key type {key_type}. Must be one of: {', '.join(sorted(valid_types))}")

    try:
        raw_bytes = base64.b64decode(parts[1], validate=True)
    except Exception:
        raise ValueError("Key body contains invalid base64 encoding")

    if len(raw_bytes) < 32:
        raise ValueError("Key payload too short to be a valid public key")

    digest = hashlib.sha256(raw_bytes).digest()
    fp = f"SHA256:{base64.b64encode(digest).decode('utf-8').rstrip('=')}"
    return key_type, fp, f"{key_type} {parts[1]}"

@router.get("", response_model=list[SshKeyResponse])
def list_ssh_keys(current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    if current_user.role in ("admin", "operator"):
        return db.query(SshKey).all()
    return db.query(SshKey).filter(SshKey.user_id == current_user.id).all()

@router.post("", response_model=SshKeyResponse, status_code=status.HTTP_201_CREATED)
def create_ssh_key(req: SshKeyCreate, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    try:
        key_type, fingerprint, canonical_pub = parse_and_validate_openssh(req.public_key)
    except ValueError as ve:
        raise HTTPException(status_code=400, detail=str(ve))

    existing = db.query(SshKey).filter(SshKey.user_id == current_user.id, SshKey.fingerprint == fingerprint).first()
    if existing:
        raise HTTPException(status_code=400, detail="SSH key with this fingerprint already exists in your account")

    ssh_key = SshKey(
        user_id=current_user.id,
        name=req.name.strip(),
        public_key=canonical_pub,
        fingerprint=fingerprint,
        key_type=key_type
    )
    db.add(ssh_key)
    db.commit()
    db.refresh(ssh_key)

    record_audit(db, current_user.id, "ssh_key.create", "ssh_key", str(ssh_key.id), {"fingerprint": fingerprint})
    return ssh_key

@router.delete("/{key_id}")
def delete_ssh_key(key_id: int, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    key = db.query(SshKey).filter(SshKey.id == key_id).first()
    if not key:
        raise HTTPException(status_code=404, detail="SSH key not found")

    if current_user.role not in ("admin", "operator") and key.user_id != current_user.id:
        raise HTTPException(status_code=403, detail="Not authorized to delete this key")

    db.delete(key)
    db.commit()
    record_audit(db, current_user.id, "ssh_key.delete", "ssh_key", str(key_id))
    return {"deleted": True, "id": key_id}

@router.post("/email-backup")
def email_ssh_key_backup(
    req: SshKeyEmailBackupRequest,
    current_user: User = Depends(get_current_user)
):
    if not current_user.email:
        raise HTTPException(status_code=400, detail="Tu cuenta de usuario no tiene un correo electrónico asociado")

    recipient_name = current_user.username or "Usuario"
    res = send_ssh_key_backup_email(
        recipient_email=current_user.email,
        recipient_name=recipient_name,
        key_name=req.key_name,
        private_key_pem=req.private_key_pem,
        ssh_port=req.ssh_port
    )

    if not res.get("sent"):
        err_msg = res.get("error") or res.get("reason") or "No se pudo despachar el correo de respaldo"
        raise HTTPException(status_code=500, detail=f"Error al enviar correo: {err_msg}")

    return {"sent": True, "recipient": current_user.email}