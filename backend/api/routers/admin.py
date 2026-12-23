import datetime
import hashlib
import secrets
import urllib.parse
import uuid
from fastapi import APIRouter, Depends, HTTPException, status, Request
from sqlalchemy.orm import Session
from ..config import settings
from ..models.base import get_db
from ..models.entities import (
    User, Invitation, UserQuota, ProvisionRequest, AuditEvent,
    Node, StoragePool, Image, Instance, Operation, SshKey, utcnow
)
from ..security.auth import require_role, record_audit, hash_token, revoke_all_user_sessions
from ..services.capacity import capacity_service
from ..services.email_service import send_invitation_email
from ..schemas.api_schemas import (
    InvitationCreate, InvitationResponse, UserResponse,
    UserQuotaUpdate
)

router = APIRouter(prefix="/admin", tags=["Admin"], dependencies=[Depends(require_role(["admin", "operator"]))])

@router.get("/users", response_model=list[UserResponse])
def list_users(db: Session = Depends(get_db)):
    return db.query(User).all()

@router.post("/users/{user_id}/status")
def toggle_user_status(user_id: int, is_active: bool, current_user: User = Depends(require_role(["admin"])), db: Session = Depends(get_db)):
    user = db.query(User).filter(User.id == user_id).first()
    if not user:
        raise HTTPException(status_code=404, detail="User not found")

    if not is_active and user.role == "admin":
        active_admins = db.query(User).filter(User.role == "admin", User.is_active == True, User.id != user_id).count()
        if active_admins == 0:
            raise HTTPException(status_code=400, detail="Cannot deactivate the only active administrator")

    user.is_active = is_active
    if not is_active:
        revoke_all_user_sessions(db, user.id)
    db.commit()

    record_audit(db, current_user.id, "admin.user_status_changed", "user", str(user_id), {"is_active": is_active})
    return {"status": "updated", "user_id": user_id, "is_active": is_active}

@router.post("/users/{user_id}/role")
def change_user_role(user_id: int, role: str, current_user: User = Depends(require_role(["admin"])), db: Session = Depends(get_db)):
    if role not in ("admin", "operator", "customer"):
        raise HTTPException(status_code=400, detail="Invalid role specified")

    user = db.query(User).filter(User.id == user_id).first()
    if not user:
        raise HTTPException(status_code=404, detail="User not found")

    if user.role == "admin" and role != "admin":
        active_admins = db.query(User).filter(User.role == "admin", User.is_active == True, User.id != user_id).count()
        if active_admins == 0:
            raise HTTPException(status_code=400, detail="Cannot demote the only active administrator")

    old_role = user.role
    user.role = role
    db.commit()

    record_audit(db, current_user.id, "admin.user_role_changed", "user", str(user_id), {"from": old_role, "to": role})
    return {"status": "updated", "user_id": user_id, "role": role}

@router.get("/invitations", response_model=list[InvitationResponse])
def list_invitations(db: Session = Depends(get_db)):
    invs = db.query(Invitation).filter(Invitation.used_at.is_(None)).all()
    results = []
    for inv in invs:
        encoded_email = urllib.parse.quote(inv.email)
        base = (settings.public_url or "http://localhost:28000").rstrip("/")
        invite_url = f"{base}/invite?token={inv.token_hash}&email={encoded_email}"
        results.append(InvitationResponse(
            id=inv.id,
            email=inv.email,
            role=inv.role,
            token=inv.token_hash,
            invite_url=invite_url,
            expires_at=inv.expires_at
        ))
    return results

@router.post("/invitations", response_model=InvitationResponse)
def create_invitation(req: InvitationCreate, request: Request, current_user: User = Depends(require_role(["admin"])), db: Session = Depends(get_db)):
    raw_token = secrets.token_urlsafe(32)
    t_hash = hash_token(raw_token)
    expires_at = utcnow() + datetime.timedelta(days=7)

    invitation = Invitation(
        token_hash=t_hash,
        email=req.email.lower().strip(),
        role=req.role,
        expires_at=expires_at,
        created_by_id=current_user.id
    )
    db.add(invitation)
    db.commit()
    db.refresh(invitation)

    base = (settings.public_url or "http://localhost:28000").rstrip("/")
    encoded_email = urllib.parse.quote(invitation.email)
    invite_url = f"{base}/invite?token={raw_token}&email={encoded_email}"
    send_invitation_email(invitation.email, invitation.role, invite_url, invitation.expires_at)
    record_audit(db, current_user.id, "admin.create_invitation", "invitation", str(invitation.id), {"email": req.email, "role": req.role})

    return InvitationResponse(
        id=invitation.id,
        email=invitation.email,
        role=invitation.role,
        token=raw_token,
        invite_url=invite_url,
        expires_at=invitation.expires_at
    )

@router.post("/invitations/{invitation_id}/resend")
def resend_invitation(invitation_id: int, request: Request, current_user: User = Depends(require_role(["admin"])), db: Session = Depends(get_db)):
    inv = db.query(Invitation).filter(Invitation.id == invitation_id, Invitation.used_at.is_(None)).first()
    if not inv:
        raise HTTPException(status_code=404, detail="Invitation not found or already used")
    if inv.expires_at < utcnow():
        inv.expires_at = utcnow() + datetime.timedelta(days=7)

    raw_token = secrets.token_urlsafe(32)
    inv.token_hash = hash_token(raw_token)
    db.commit()

    base = (settings.public_url or "http://localhost:28000").rstrip("/")
    encoded_email = urllib.parse.quote(inv.email)
    invite_url = f"{base}/invite?token={raw_token}&email={encoded_email}"
    res = send_invitation_email(inv.email, inv.role, invite_url, inv.expires_at)
    record_audit(db, current_user.id, "admin.resend_invitation", "invitation", str(inv.id), {"email": inv.email})
    return {"status": "sent" if res.get("sent") else "queued", "email": inv.email, "invite_url": invite_url, "email_result": res}

@router.delete("/invitations/{invitation_id}")
def revoke_invitation(invitation_id: int, current_user: User = Depends(require_role(["admin"])), db: Session = Depends(get_db)):
    inv = db.query(Invitation).filter(Invitation.id == invitation_id).first()
    if not inv:
        raise HTTPException(status_code=404, detail="Invitation not found")
    db.delete(inv)
    db.commit()
    record_audit(db, current_user.id, "admin.revoke_invitation", "invitation", str(invitation_id))
    return {"status": "revoked", "id": invitation_id}

@router.get("/quotas/{user_id}")
def get_user_quota(user_id: int, db: Session = Depends(get_db)):
    user = db.query(User).filter(User.id == user_id).first()
    if not user:
        raise HTTPException(status_code=404, detail="User not found")
    quota = db.query(UserQuota).filter(UserQuota.user_id == user_id).first()
    if not quota:
        quota = UserQuota(user_id=user_id)
        db.add(quota)
        db.commit()
        db.refresh(quota)
    return {
        "user_id": user_id,
        "max_instances": quota.max_instances,
        "max_vcpu": quota.max_vcpu,
        "max_memory_gib": round(quota.max_memory_bytes / (1024**3), 2),
        "max_disk_gib": round(quota.max_disk_bytes / (1024**3), 2)
    }

@router.put("/quotas/{user_id}")
def update_user_quota(user_id: int, req: UserQuotaUpdate, current_user: User = Depends(require_role(["admin"])), db: Session = Depends(get_db)):
    user = db.query(User).filter(User.id == user_id).first()
    if not user:
        raise HTTPException(status_code=404, detail="User not found")

    quota = db.query(UserQuota).filter(UserQuota.user_id == user_id).first()
    if not quota:
        quota = UserQuota(user_id=user_id)
        db.add(quota)

    quota.max_instances = req.max_instances
    quota.max_vcpu = req.max_vcpu
    quota.max_memory_bytes = int(req.max_memory_gib * 1024 * 1024 * 1024)
    quota.max_disk_bytes = int(req.max_disk_gib * 1024 * 1024 * 1024)
    db.commit()

    record_audit(db, current_user.id, "admin.update_quota", "user", str(user_id), req.model_dump())
    return {"status": "updated", "user_id": user_id}

@router.get("/requests")
def list_provision_requests(db: Session = Depends(get_db)):
    return db.query(ProvisionRequest).filter(ProvisionRequest.status == "pending").all()

@router.post("/requests/{request_id}/approve")
def approve_request(request_id: int, current_user: User = Depends(require_role(["admin"])), db: Session = Depends(get_db)):
    req = db.query(ProvisionRequest).filter(ProvisionRequest.id == request_id).with_for_update().first()
    if not req:
        raise HTTPException(status_code=404, detail="Request not found")
    if req.status != "pending":
        raise HTTPException(status_code=400, detail=f"Request is already {req.status}")

    data = req.instance_data
    user = db.query(User).filter(User.id == req.user_id, User.is_active == True).first()
    if not user:
        raise HTTPException(status_code=400, detail="Request owner is inactive or deleted")

    image = db.query(Image).filter(Image.id == data.get("image_id"), Image.is_active == True).first()
    if not image:
        raise HTTPException(status_code=400, detail="Invalid image specified in request")

    ssh_key = db.query(SshKey).filter(SshKey.id == data.get("ssh_key_id")).first()
    if not ssh_key:
        raise HTTPException(status_code=400, detail="SSH key specified in request not found")

    node = db.query(Node).filter(Node.id == data.get("node_id", 1)).first() or db.query(Node).first()
    if not node:
        raise HTTPException(status_code=503, detail="No active hypervisor node available")

    pool = db.query(StoragePool).filter(StoragePool.node_id == node.id).first()
    if not pool:
        raise HTTPException(status_code=503, detail="No storage pool available")

    vcpu = int(data.get("vcpu", 1))
    memory_bytes = int(float(data.get("memory_gib", 1.0)) * 1024 * 1024 * 1024)
    disk_bytes = int(float(data.get("disk_gib", 10.0)) * 1024 * 1024 * 1024)

    quote_res = capacity_service.quote(db, node.id, vcpu, memory_bytes, disk_bytes, pool.id)
    if not quote_res["fits"]:
        raise HTTPException(status_code=409, detail={"message": "Insufficient capacity to approve request", "reasons": quote_res["reasons"]})

    inst_uuid = str(uuid.uuid4())
    instance = Instance(
        uuid=inst_uuid,
        name=data.get("name", f"vps-{inst_uuid[:8]}"),
        owner_id=user.id,
        node_id=node.id,
        storage_pool_id=pool.id,
        image_id=image.id,
        vcpu=vcpu,
        memory_bytes=memory_bytes,
        disk_bytes=disk_bytes,
        status="provisioning",
        desired_status="running",
        ssh_user="vpsuser",
        ssh_key_id=ssh_key.id,
        ssh_public_key=ssh_key.public_key
    )
    db.add(instance)
    db.flush()

    operation = Operation(
        idempotency_key=f"prov-req-{req.id}-{uuid.uuid4().hex[:6]}",
        instance_id=instance.id,
        user_id=user.id,
        type="create_instance",
        state="queued",
        progress=0,
        current_step="Approved by admin; queued for provisioning"
    )
    db.add(operation)
    db.flush()

    capacity_service.reserve_capacity_locked(
        db=db,
        node_id=node.id,
        storage_pool_id=pool.id,
        instance_id=instance.id,
        operation_id=operation.id,
        vcpu=vcpu,
        memory_bytes=memory_bytes,
        disk_bytes=disk_bytes
    )

    req.status = "approved"
    req.reviewed_by_id = current_user.id
    req.reviewed_at = utcnow()
    db.commit()

    record_audit(db, current_user.id, "admin.approve_request", "provision_request", str(request_id), {"instance_id": instance.id})
    return {"status": "approved", "request_id": request_id, "instance_id": instance.id, "operation_id": operation.id}

@router.post("/requests/{request_id}/reject")
def reject_request(request_id: int, notes: str | None = None, current_user: User = Depends(require_role(["admin"])), db: Session = Depends(get_db)):
    req = db.query(ProvisionRequest).filter(ProvisionRequest.id == request_id).with_for_update().first()
    if not req:
        raise HTTPException(status_code=404, detail="Request not found")
    if req.status != "pending":
        raise HTTPException(status_code=400, detail=f"Request is already {req.status}")

    req.status = "rejected"
    req.review_notes = notes
    req.reviewed_by_id = current_user.id
    req.reviewed_at = utcnow()
    db.commit()

    record_audit(db, current_user.id, "admin.reject_request", "provision_request", str(request_id), {"notes": notes})
    return {"status": "rejected", "request_id": request_id}

@router.get("/audit")
def list_audit_events(limit: int = 50, db: Session = Depends(get_db)):
    return db.query(AuditEvent).order_by(AuditEvent.created_at.desc()).limit(limit).all()

@router.get("/tunnels")
def get_tunnels_status():
    has_token = bool(settings.cloudflare_tunnel_token)
    return {
        "configured": has_token,
        "status": "active" if has_token else "local_only",
        "domain": settings.public_domain,
        "mode": "named_tunnel" if has_token else "direct_lan"
    }

@router.post("/nodes/{node_id}/maintenance")
def toggle_node_maintenance(node_id: int, is_maintenance: bool, current_user: User = Depends(require_role(["admin"])), db: Session = Depends(get_db)):
    node = db.query(Node).filter(Node.id == node_id).first()
    if not node:
        raise HTTPException(status_code=404, detail="Node not found")
    node.is_maintenance = is_maintenance
    db.commit()
    record_audit(db, current_user.id, "admin.node_maintenance", "node", str(node_id), {"maintenance": is_maintenance})
    return {"status": "updated", "node_id": node_id, "is_maintenance": is_maintenance}