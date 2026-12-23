import os
import uuid
from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session
from ..models.base import get_db
from ..models.entities import Backup, BackupSchedule, Instance, Operation, User, ResourceReservation, StoragePool, Node, utcnow
from ..security.auth import get_current_user, record_audit
from ..services.capacity import capacity_service
from ..schemas.api_schemas import BackupResponse, BackupScheduleCreate

router = APIRouter(prefix="/backups", tags=["Backups"])

@router.get("", response_model=list[BackupResponse])
def list_backups(instance_id: int | None = None, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    query = db.query(Backup).join(Instance)
    if current_user.role not in ("admin", "operator"):
        query = query.filter(Instance.owner_id == current_user.id)
    if instance_id:
        query = query.filter(Backup.instance_id == instance_id)
    return query.order_by(Backup.created_at.desc()).all()

@router.post("/{backup_id}/restore", status_code=status.HTTP_202_ACCEPTED)
def restore_backup(
    backup_id: int,
    restore_as_new: bool = True,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    backup = db.query(Backup).filter(Backup.id == backup_id).first()
    if not backup:
        raise HTTPException(status_code=404, detail="Backup not found")

    orig_inst = db.query(Instance).filter(Instance.id == backup.instance_id).first()
    if current_user.role not in ("admin", "operator") and orig_inst and orig_inst.owner_id != current_user.id:
        raise HTTPException(status_code=403, detail="Not authorized to restore this backup")

    if restore_as_new:
        node = db.query(Node).filter(Node.id == orig_inst.node_id).first() if orig_inst else db.query(Node).first()
        pool = db.query(StoragePool).filter(StoragePool.node_id == node.id).first() if node else None
        if not node or not pool:
            raise HTTPException(status_code=503, detail="No active node or storage pool available for restoration")

        quote_res = capacity_service.quote(db, node.id, orig_inst.vcpu, orig_inst.memory_bytes, orig_inst.disk_bytes, pool.id)
        if not quote_res["fits"]:
            raise HTTPException(status_code=409, detail={"message": "Insufficient capacity to restore as new VM", "reasons": quote_res["reasons"]})

        new_uuid = str(uuid.uuid4())
        new_instance = Instance(
            uuid=new_uuid,
            name=f"{orig_inst.name}-restored",
            owner_id=current_user.id,
            node_id=node.id,
            storage_pool_id=pool.id,
            image_id=orig_inst.image_id,
            vcpu=orig_inst.vcpu,
            memory_bytes=orig_inst.memory_bytes,
            disk_bytes=orig_inst.disk_bytes,
            status="provisioning",
            desired_status="running",
            ssh_user=orig_inst.ssh_user,
            ssh_key_id=orig_inst.ssh_key_id,
            ssh_public_key=orig_inst.ssh_public_key
        )
        db.add(new_instance)
        db.flush()

        op = Operation(
            idempotency_key=f"restore-{new_uuid}-{uuid.uuid4().hex[:6]}",
            instance_id=new_instance.id,
            user_id=current_user.id,
            type="create_instance",
            state="queued",
            progress=0,
            current_step="Restoring VM from backup"
        )
        db.add(op)
        db.flush()

        capacity_service.reserve_capacity_locked(
            db=db,
            node_id=node.id,
            storage_pool_id=pool.id,
            instance_id=new_instance.id,
            operation_id=op.id,
            vcpu=new_instance.vcpu,
            memory_bytes=new_instance.memory_bytes,
            disk_bytes=new_instance.disk_bytes
        )
        db.commit()

        record_audit(db, current_user.id, "backup.restore_as_new", "backup", str(backup_id), {"new_instance_id": new_instance.id})
        return {"status": "queued", "new_instance_id": new_instance.id, "operation_id": op.id}
    else:
        raise HTTPException(status_code=400, detail="In-place restore requires restore_as_new=True to prevent accidental data loss")

@router.delete("/{backup_id}")
def delete_backup(backup_id: int, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    backup = db.query(Backup).filter(Backup.id == backup_id).first()
    if not backup:
        raise HTTPException(status_code=404, detail="Backup not found")

    orig_inst = db.query(Instance).filter(Instance.id == backup.instance_id).first()
    if current_user.role not in ("admin", "operator") and orig_inst and orig_inst.owner_id != current_user.id:
        raise HTTPException(status_code=403, detail="Not authorized to delete this backup")

    if os.path.exists(backup.backup_path):
        try:
            os.remove(backup.backup_path)
        except Exception:
            pass

    db.delete(backup)
    db.commit()
    record_audit(db, current_user.id, "backup.delete", "backup", str(backup_id))
    return {"deleted": True, "id": backup_id}

@router.post("/schedules")
def create_backup_schedule(
    instance_id: int,
    req: BackupScheduleCreate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    inst = db.query(Instance).filter(Instance.id == instance_id).first()
    if not inst:
        raise HTTPException(status_code=404, detail="Instance not found")
    if current_user.role not in ("admin", "operator") and inst.owner_id != current_user.id:
        raise HTTPException(status_code=403, detail="Not authorized")

    sched = BackupSchedule(
        instance_id=instance_id,
        frequency=req.frequency,
        keep_count=req.keep_count,
        retention_days=req.retention_days,
        is_active=True
    )
    db.add(sched)
    db.commit()
    db.refresh(sched)
    record_audit(db, current_user.id, "backup.create_schedule", "backup_schedule", str(sched.id))
    return {"status": "created", "schedule_id": sched.id}