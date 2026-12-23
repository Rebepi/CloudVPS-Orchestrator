import uuid
from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session
from ..models.base import get_db
from ..models.entities import Volume, Instance, Node, StoragePool, User, UserQuota, utcnow
from ..security.auth import get_current_user, record_audit
from ..schemas.api_schemas import VolumeCreateRequest, VolumeResponse, VolumeAttachRequest

router = APIRouter(prefix="/volumes", tags=["Volumes"])

@router.get("", response_model=list[VolumeResponse])
def list_volumes(current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    if current_user.role in ("admin", "operator"):
        return db.query(Volume).filter(Volume.status != "deleted").all()
    return db.query(Volume).filter(Volume.owner_id == current_user.id, Volume.status != "deleted").all()

@router.post("", response_model=VolumeResponse, status_code=status.HTTP_201_CREATED)
def create_volume(req: VolumeCreateRequest, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    size_bytes = int(req.size_gib * 1024 * 1024 * 1024)

    quota = db.query(UserQuota).filter(UserQuota.user_id == current_user.id).first()
    if quota and current_user.role not in ("admin", "operator"):
        user_vols = db.query(Volume).filter(Volume.owner_id == current_user.id, Volume.status != "deleted").all()
        used_disk = sum(v.size_bytes for v in user_vols)
        user_insts = db.query(Instance).filter(Instance.owner_id == current_user.id, Instance.status != "deleted").all()
        used_inst_disk = sum(i.disk_bytes for i in user_insts)
        if used_disk + used_inst_disk + size_bytes > quota.max_disk_bytes:
            raise HTTPException(status_code=400, detail="Volume creation exceeds quota disk limits")

    pool = db.query(StoragePool).filter(StoragePool.id == req.storage_pool_id).first()
    if not pool:
        raise HTTPException(status_code=404, detail="Storage pool not found")

    vol = Volume(
        uuid=str(uuid.uuid4()),
        name=req.name.strip(),
        owner_id=current_user.id,
        node_id=req.node_id,
        storage_pool_id=req.storage_pool_id,
        size_bytes=size_bytes,
        status="available"
    )
    db.add(vol)
    db.commit()
    db.refresh(vol)

    record_audit(db, current_user.id, "volume.create", "volume", str(vol.id), {"name": req.name})
    return vol

@router.post("/{volume_id}/attach")
def attach_volume(volume_id: int, req: VolumeAttachRequest, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    vol = db.query(Volume).filter(Volume.id == volume_id).first()
    if not vol:
        raise HTTPException(status_code=404, detail="Volume not found")
    if current_user.role not in ("admin", "operator") and vol.owner_id != current_user.id:
        raise HTTPException(status_code=403, detail="Access denied")

    if vol.instance_id:
        raise HTTPException(status_code=400, detail="Volume is already attached to an instance")

    inst = db.query(Instance).filter(Instance.id == req.instance_id).first()
    if not inst:
        raise HTTPException(status_code=404, detail="Target instance not found")
    if current_user.role not in ("admin", "operator") and inst.owner_id != current_user.id:
        raise HTTPException(status_code=403, detail="Access denied to target instance")

    vol.instance_id = inst.id
    vol.mount_point = req.mount_point or "/mnt/data"
    vol.status = "attached"
    db.commit()

    record_audit(db, current_user.id, "volume.attach", "volume", str(vol.id), {"instance_id": inst.id})
    return {"status": "attached", "volume_id": volume_id, "instance_id": inst.id}

@router.post("/{volume_id}/detach")
def detach_volume(volume_id: int, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    vol = db.query(Volume).filter(Volume.id == volume_id).first()
    if not vol:
        raise HTTPException(status_code=404, detail="Volume not found")
    if current_user.role not in ("admin", "operator") and vol.owner_id != current_user.id:
        raise HTTPException(status_code=403, detail="Access denied")

    vol.instance_id = None
    vol.mount_point = None
    vol.status = "available"
    db.commit()

    record_audit(db, current_user.id, "volume.detach", "volume", str(vol.id))
    return {"status": "detached", "volume_id": volume_id}

@router.delete("/{volume_id}")
def delete_volume(volume_id: int, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    vol = db.query(Volume).filter(Volume.id == volume_id).first()
    if not vol:
        raise HTTPException(status_code=404, detail="Volume not found")
    if current_user.role not in ("admin", "operator") and vol.owner_id != current_user.id:
        raise HTTPException(status_code=403, detail="Access denied")

    if vol.instance_id:
        raise HTTPException(status_code=400, detail="Cannot delete an attached volume. Detach first.")

    vol.status = "deleted"
    db.commit()
    record_audit(db, current_user.id, "volume.delete", "volume", str(vol.id))
    return {"status": "deleted", "volume_id": volume_id}