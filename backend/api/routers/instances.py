import math
import uuid
import socket
from fastapi import APIRouter, Depends, HTTPException, status, Response, Request
from sqlalchemy.orm import Session
from ..config import settings
from ..models.base import get_db
from ..models.entities import (
    Instance, User, Image, SshKey, Node, StoragePool,
    ResourceReservation, Operation, UserQuota, Snapshot, Volume, utcnow
)
from ..security.auth import get_current_user, record_audit
from ..services.capacity import capacity_service
from ..schemas.api_schemas import (
    InstanceCreateRequest, InstanceResponse, InstanceActionRequest,
    InstanceResizeRequest, InstanceConnectionResponse, OperationResponse,
    SnapshotCreateRequest, SnapshotResponse
)

router = APIRouter(prefix="/instances", tags=["Instances"])

def verify_instance_ownership(instance_id: int, current_user: User, db: Session) -> Instance:
    instance = db.query(Instance).filter(Instance.id == instance_id).first()
    if not instance:
        raise HTTPException(status_code=404, detail="Instance not found")
    if current_user.role not in ("admin", "operator") and instance.owner_id != current_user.id:
        raise HTTPException(status_code=403, detail="Access denied to this instance")
    return instance

@router.get("", response_model=list[InstanceResponse])
def list_instances(current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    base_query = db.query(Instance).filter(
        Instance.status != "deleted",
        Instance.is_protected == False
    )
    if current_user.role in ("admin", "operator"):
        return base_query.all()
    return base_query.filter(Instance.owner_id == current_user.id).all()

@router.get("/{instance_id}", response_model=InstanceResponse)
def get_instance(instance_id: int, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    return verify_instance_ownership(instance_id, current_user, db)

@router.post("", status_code=status.HTTP_202_ACCEPTED)
def request_instance_creation(
    req: InstanceCreateRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    idempotency_key = req.idempotency_key or f"create-{uuid.uuid4().hex}"
    existing_op = db.query(Operation).filter(
        Operation.user_id == current_user.id,
        Operation.idempotency_key == idempotency_key
    ).first()

    if existing_op:
        return {
            "status": "already_queued",
            "operation_id": existing_op.id,
            "instance_id": existing_op.instance_id,
            "state": existing_op.state
        }

    image = db.query(Image).filter(Image.id == req.image_id, Image.is_active == True).first()
    if not image:
        raise HTTPException(status_code=400, detail="Invalid image selected")

    ssh_key = db.query(SshKey).filter(SshKey.id == req.ssh_key_id).first()
    if not ssh_key:
        raise HTTPException(status_code=400, detail="SSH key not found")
    if current_user.role not in ("admin", "operator") and ssh_key.user_id != current_user.id:
        raise HTTPException(status_code=403, detail="Not authorized to use this SSH key")

    node_query = db.query(Node).filter(Node.status == "online", Node.is_maintenance.isnot(True))
    if req.node_id:
        node = node_query.filter(Node.id == req.node_id).first()
    else:
        node = node_query.first()

    if not node:
        raise HTTPException(status_code=503, detail="No active hypervisor node available")

    pool_query = db.query(StoragePool).filter(StoragePool.node_id == node.id)
    if req.storage_pool_id:
        pool = pool_query.filter(StoragePool.id == req.storage_pool_id).first()
    else:
        pool = pool_query.first()

    if not pool:
        raise HTTPException(status_code=503, detail="No storage pool available on node")

    memory_bytes = int(req.memory_gib * 1024 * 1024 * 1024)
    disk_bytes = int(req.disk_gib * 1024 * 1024 * 1024)

    if disk_bytes < image.min_disk_bytes:
        min_gib = round(image.min_disk_bytes / (1024**3), 2)
        raise HTTPException(status_code=400, detail=f"Disk size must be at least {min_gib} GiB for {image.name}")

    quota = db.query(UserQuota).filter(UserQuota.user_id == current_user.id).with_for_update().first()
    if quota and current_user.role not in ("admin", "operator"):
        user_instances = db.query(Instance).filter(
            Instance.owner_id == current_user.id,
            Instance.status.in_(["running", "stopped", "provisioning"])
        ).all()

        if len(user_instances) >= quota.max_instances:
            raise HTTPException(status_code=400, detail=f"Quota exceeded: maximum {quota.max_instances} instances allowed")

        used_vcpu = sum(i.vcpu for i in user_instances)
        if used_vcpu + req.vcpu > quota.max_vcpu:
            raise HTTPException(status_code=400, detail=f"Quota exceeded: maximum {quota.max_vcpu} vCPUs allowed")

        used_ram = sum(i.memory_bytes for i in user_instances)
        if used_ram + memory_bytes > quota.max_memory_bytes:
            raise HTTPException(status_code=400, detail="Quota exceeded: memory limit reached")

        used_disk = sum(i.disk_bytes for i in user_instances)
        if used_disk + disk_bytes > quota.max_disk_bytes:
            raise HTTPException(status_code=400, detail="Quota exceeded: disk limit reached")

    quote_res = capacity_service.quote(db, node.id, req.vcpu, memory_bytes, disk_bytes, pool.id)
    if not quote_res["fits"]:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={
                "message": "Insufficient hypervisor capacity",
                "reasons": quote_res["reasons"],
                "available": quote_res["breakdown"]
            }
        )

    active_ports = {
        row[0] for row in db.query(Instance.ssh_port).filter(
            Instance.status != "deleted",
            Instance.ssh_port.isnot(None)
        ).all()
    }
    all_assigned_ports = {
        row[0] for row in db.query(Instance.ssh_port).filter(
            Instance.ssh_port.isnot(None)
        ).all()
    }

    min_port = 2201
    max_port = 2999
    max_ever = max(all_assigned_ports) if all_assigned_ports else (min_port - 1)
    start_candidate = max_ever + 1
    if start_candidate > max_port or start_candidate < min_port:
        start_candidate = min_port

    candidates = list(range(start_candidate, max_port + 1)) + list(range(min_port, start_candidate))

    allocated_ssh_port = None
    for p in candidates:
        if p not in active_ports:
            try:
                with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
                    s.settimeout(0.1)
                    s.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
                    s.bind(("0.0.0.0", p))
                    allocated_ssh_port = p
                    break
            except OSError:
                continue

    if not allocated_ssh_port:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="No hay puertos SSH libres en el rango de reenvío asignable (2201-2999)"
        )

    inst_uuid = str(uuid.uuid4())
    instance = Instance(
        uuid=inst_uuid,
        name=req.name,
        owner_id=current_user.id,
        node_id=node.id,
        storage_pool_id=pool.id,
        image_id=image.id,
        project_id=req.project_id,
        vcpu=req.vcpu,
        memory_bytes=memory_bytes,
        disk_bytes=disk_bytes,
        is_dedicated_cpu=req.is_dedicated_cpu,
        status="provisioning",
        desired_status="running",
        is_protected=False,
        auto_start=True,
        start_priority=10,
        ssh_port=allocated_ssh_port,
        ssh_user="vpsuser",
        ssh_key_id=ssh_key.id,
        ssh_public_key=ssh_key.public_key
    )
    db.add(instance)
    db.flush()

    operation = Operation(
        idempotency_key=idempotency_key,
        instance_id=instance.id,
        user_id=current_user.id,
        type="create_instance",
        state="queued",
        progress=0,
        current_step="Request accepted and validated"
    )
    db.add(operation)
    db.flush()

    try:
        capacity_service.reserve_capacity_locked(
            db=db,
            node_id=node.id,
            storage_pool_id=pool.id,
            instance_id=instance.id,
            operation_id=operation.id,
            vcpu=req.vcpu,
            memory_bytes=memory_bytes,
            disk_bytes=disk_bytes
        )
    except ValueError as e:
        db.rollback()
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=str(e))

    db.commit()
    record_audit(db, current_user.id, "instance.request_creation", "instance", str(instance.id), req.model_dump())

    return {
        "status": "queued",
        "operation_id": operation.id,
        "instance_id": instance.id,
        "uuid": instance.uuid
    }

@router.post("/{instance_id}/actions", status_code=status.HTTP_202_ACCEPTED)
def perform_instance_action(
    instance_id: int,
    req: InstanceActionRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    instance = verify_instance_ownership(instance_id, current_user, db)

    if instance.is_protected or instance.status == "host_reserved":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Operación rechazada: El anfitrión físico (host) y los recursos protegidos no pueden ser operados (prender, apagar, reiniciar, forzar parada) desde el panel ni por la API."
        )

    active_op = db.query(Operation).filter(
        Operation.instance_id == instance.id,
        Operation.state.in_(["queued", "running"])
    ).first()
    if active_op:
        raise HTTPException(status_code=409, detail=f"Operation {active_op.type} ({active_op.state}) already in progress on this instance")

    op_type = f"{req.action}_instance"
    operation = Operation(
        idempotency_key=f"act-{instance.uuid}-{req.action}-{uuid.uuid4().hex[:6]}",
        instance_id=instance.id,
        user_id=current_user.id,
        type=op_type,
        state="queued",
        progress=0,
        current_step=f"Queued {req.action}"
    )
    db.add(operation)
    db.commit()

    record_audit(db, current_user.id, f"instance.{req.action}", "instance", str(instance.id))
    return {"status": "queued", "operation_id": operation.id, "action": req.action}

@router.post("/{instance_id}/resize", status_code=status.HTTP_202_ACCEPTED)
def resize_instance(
    instance_id: int,
    req: InstanceResizeRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    instance = verify_instance_ownership(instance_id, current_user, db)

    if instance.is_protected or instance.status == "host_reserved":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Operación rechazada: El anfitrión físico (host) y los recursos protegidos tienen asignación fija y no pueden ser redimensionados."
        )

    if instance.status != "stopped":
        raise HTTPException(status_code=400, detail="Instance must be gracefully stopped before resizing")

    new_memory_bytes = int(req.new_memory_gib * 1024 * 1024 * 1024)
    new_disk_bytes = int(req.new_disk_gib * 1024 * 1024 * 1024)

    if new_disk_bytes < instance.disk_bytes:
        raise HTTPException(status_code=400, detail="Disk shrinking is not supported")

    delta_vcpu = max(0, req.new_vcpu - instance.vcpu)
    delta_ram = max(0, new_memory_bytes - instance.memory_bytes)
    delta_disk = max(0, new_disk_bytes - instance.disk_bytes)

    quota = db.query(UserQuota).filter(UserQuota.user_id == instance.owner_id).with_for_update().first()
    if quota and current_user.role not in ("admin", "operator"):
        other_instances = db.query(Instance).filter(
            Instance.owner_id == instance.owner_id,
            Instance.id != instance.id,
            Instance.status.in_(["running", "stopped", "provisioning"])
        ).all()
        if sum(i.vcpu for i in other_instances) + req.new_vcpu > quota.max_vcpu:
            raise HTTPException(status_code=400, detail="Resize exceeds quota: max vCPU exceeded")
        if sum(i.memory_bytes for i in other_instances) + new_memory_bytes > quota.max_memory_bytes:
            raise HTTPException(status_code=400, detail="Resize exceeds quota: max RAM exceeded")
        if sum(i.disk_bytes for i in other_instances) + new_disk_bytes > quota.max_disk_bytes:
            raise HTTPException(status_code=400, detail="Resize exceeds quota: max disk exceeded")

    if delta_vcpu > 0 or delta_ram > 0 or delta_disk > 0:
        quote_res = capacity_service.quote(db, instance.node_id, delta_vcpu, delta_ram, delta_disk, instance.storage_pool_id)
        if not quote_res["fits"]:
            raise HTTPException(status_code=409, detail={"message": "Insufficient capacity for resize", "reasons": quote_res["reasons"]})

    active_op = db.query(Operation).filter(
        Operation.instance_id == instance.id,
        Operation.state.in_(["queued", "running"])
    ).first()
    if active_op:
        raise HTTPException(status_code=409, detail="Another operation is currently in progress")

    operation = Operation(
        idempotency_key=f"resize-{instance.uuid}-{uuid.uuid4().hex[:6]}",
        instance_id=instance.id,
        user_id=current_user.id,
        type="resize_instance",
        state="queued",
        progress=0,
        current_step="Validating and resizing resources",
        error_details={
            "new_vcpu": req.new_vcpu,
            "new_memory_bytes": new_memory_bytes,
            "new_disk_bytes": new_disk_bytes
        }
    )
    db.add(operation)
    db.flush()

    if delta_vcpu > 0 or delta_ram > 0 or delta_disk > 0:
        delta_reservation = ResourceReservation(
            instance_id=instance.id,
            operation_id=operation.id,
            node_id=instance.node_id,
            storage_pool_id=instance.storage_pool_id,
            vcpu=delta_vcpu,
            memory_bytes=delta_ram,
            disk_bytes=delta_disk,
            state="pending"
        )
        db.add(delta_reservation)

    db.commit()
    record_audit(db, current_user.id, "instance.resize", "instance", str(instance.id), req.model_dump())
    return {"status": "queued", "operation_id": operation.id}

@router.delete("/{instance_id}", status_code=status.HTTP_202_ACCEPTED)
def delete_instance(
    instance_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    instance = verify_instance_ownership(instance_id, current_user, db)

    if instance.is_protected or instance.status == "host_reserved":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Operación rechazada: El anfitrión físico (host) y los recursos protegidos no pueden ser eliminados."
        )

    active_op = db.query(Operation).filter(
        Operation.instance_id == instance.id,
        Operation.state.in_(["queued", "running"])
    ).first()
    if active_op and active_op.type == "delete_instance":
        return {"status": "queued", "operation_id": active_op.id, "message": "Deletion already in progress"}

    instance.status = "deleting"
    operation = Operation(
        idempotency_key=f"del-{instance.uuid}-{uuid.uuid4().hex[:6]}",
        instance_id=instance.id,
        user_id=current_user.id,
        type="delete_instance",
        state="queued",
        progress=0,
        current_step="Deletion queued; awaiting physical cleanup"
    )
    db.add(operation)
    db.commit()

    record_audit(db, current_user.id, "instance.delete_requested", "instance", str(instance.id))
    return {"status": "queued", "operation_id": operation.id}

@router.get("/{instance_id}/connection", response_model=InstanceConnectionResponse)
def get_instance_connection(
    instance_id: int,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    instance = verify_instance_ownership(instance_id, current_user, db)
    port_str = str(instance.ssh_port) if instance.ssh_port else "22"
    user_str = instance.ssh_user or "vpsuser"

    public_domain = getattr(settings, "public_domain", None)
    request_host = request.headers.get("host", "").split(":")[0]
    if public_domain and public_domain not in ("localhost", "127.0.0.1", ""):
        host_ip = public_domain
    elif request_host and request_host != "":
        host_ip = request_host
    else:
        host_ip = "localhost"

    direct_cmd = f"ssh -p {port_str} {user_str}@{host_ip}"
    lan_cmd = f"ssh -p {port_str} {user_str}@{host_ip}"
    config_snippet = f"Host {instance.name}\n    HostName {host_ip}\n    Port {port_str}\n    User {user_str}\n"

    return InstanceConnectionResponse(
        instance_name=instance.name,
        ssh_user=user_str,
        guest_ip="10.0.2.15",
        host_ip=host_ip,
        ssh_port=instance.ssh_port,
        direct_ssh_command=direct_cmd,
        lan_ssh_command=lan_cmd,
        ssh_config_snippet=config_snippet,
        host_fingerprint=instance.host_fingerprint
    )

@router.get("/{instance_id}/operations", response_model=list[OperationResponse])
def get_instance_operations(
    instance_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    instance = verify_instance_ownership(instance_id, current_user, db)
    return db.query(Operation).filter(Operation.instance_id == instance.id).order_by(Operation.id.desc()).all()

@router.post("/{instance_id}/backup", status_code=status.HTTP_202_ACCEPTED)
def backup_instance(
    instance_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    instance = verify_instance_ownership(instance_id, current_user, db)
    operation = Operation(
        idempotency_key=f"bak-{instance.uuid}-{uuid.uuid4().hex[:6]}",
        instance_id=instance.id,
        user_id=current_user.id,
        type="backup_instance",
        state="queued",
        progress=0,
        current_step="Queued backup creation"
    )
    db.add(operation)
    db.commit()
    record_audit(db, current_user.id, "instance.backup_requested", "instance", str(instance.id))
    return {"status": "queued", "operation_id": operation.id}

@router.get("/{instance_id}/snapshots", response_model=list[SnapshotResponse])
def list_snapshots(instance_id: int, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    instance = verify_instance_ownership(instance_id, current_user, db)
    return db.query(Snapshot).filter(Snapshot.instance_id == instance.id, Snapshot.is_active == True).all()

@router.post("/{instance_id}/snapshots")
def create_snapshot(
    instance_id: int,
    req: SnapshotCreateRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    instance = verify_instance_ownership(instance_id, current_user, db)
    node = db.query(Node).filter(Node.id == instance.node_id).first()
    if not node:
        raise HTTPException(status_code=503, detail="Node unavailable")

    snap = Snapshot(
        instance_id=instance.id,
        name=req.name,
        description=req.description,
        is_active=True
    )
    db.add(snap)
    db.commit()
    db.refresh(snap)

    record_audit(db, current_user.id, "snapshot.create", "snapshot", str(snap.id), {"name": req.name})
    return {"status": "created", "snapshot_id": snap.id, "name": req.name}