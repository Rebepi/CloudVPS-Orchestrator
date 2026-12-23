import httpx
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session
from ..config import settings
from ..models.base import get_db
from ..models.entities import Node, StoragePool, User
from ..security.auth import get_current_user, require_role
from ..services.capacity import capacity_service
from ...agent.inventory.profile import compute_adaptive_budgets, recommend_wslconfig

router = APIRouter(prefix="/nodes", tags=["Nodes"])

@router.get("")
def list_nodes(current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    nodes = db.query(Node).all()
    results = []
    for n in nodes:
        node_info = {
            "id": n.id,
            "name": n.name,
            "hostname": n.hostname,
            "status": n.status,
            "hypervisor_type": n.hypervisor_type,
            "is_maintenance": n.is_maintenance,
            "updated_at": n.updated_at
        }
        if current_user.role in ("admin", "operator"):
            node_info.update({
                "total_cpu_cores": n.total_cpu_cores,
                "total_cpu_threads": n.total_cpu_threads,
                "total_memory_bytes": n.total_memory_bytes,
                "host_reserved_cpu": n.host_reserved_cpu,
                "host_reserved_memory_bytes": n.host_reserved_memory_bytes,
                "safety_margin_memory_bytes": n.safety_margin_memory_bytes,
                "vm_overhead_memory_bytes": n.vm_overhead_memory_bytes
            })
        results.append(node_info)
    return results

@router.get("/{node_id}/pools")
def list_node_storage_pools(node_id: int, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    node = db.query(Node).filter(Node.id == node_id).first()
    if not node:
        raise HTTPException(status_code=404, detail="Node not found")
    pools = db.query(StoragePool).filter(StoragePool.node_id == node_id).all()
    return [{
        "id": p.id,
        "name": p.name,
        "path": p.path if current_user.role in ("admin", "operator") else "",
        "total_bytes": p.total_bytes,
        "updated_at": p.updated_at
    } for p in pools]

@router.get("/{node_id}/capacity")
def get_node_capacity(node_id: int, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    return capacity_service.get_node_capacity(db, node_id)

@router.get("/{node_id}/diagnostics")
def get_node_diagnostics(node_id: int, current_user: User = Depends(require_role(["admin", "operator"])), db: Session = Depends(get_db)):
    node = db.query(Node).filter(Node.id == node_id).first()
    if not node:
        raise HTTPException(status_code=404, detail="Node not found")
    try:
        with httpx.Client(timeout=10.0) as client:
            resp = client.get(
                f"{node.agent_url}/diagnostics",
                headers={"X-Agent-Token": settings.agent_token}
            )
            if resp.status_code != 200:
                raise HTTPException(status_code=502, detail=f"Agent returned error: {resp.text}")
            return resp.json()
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=502, detail=f"Failed to communicate with agent: {str(e)}")

@router.post("/{node_id}/sync")
def sync_node_inventory(node_id: int, current_user: User = Depends(require_role(["admin"])), db: Session = Depends(get_db)):
    node = db.query(Node).filter(Node.id == node_id).first()
    if not node:
        raise HTTPException(status_code=404, detail="Node not found")

    try:
        with httpx.Client(timeout=10.0) as client:
            resp = client.get(
                f"{node.agent_url}/inventory",
                headers={"X-Agent-Token": settings.agent_token}
            )
            if resp.status_code != 200:
                raise HTTPException(status_code=502, detail=f"Agent returned error: {resp.text}")
            inv = resp.json()

        node.total_cpu_cores = inv["cpu"]["physical_cores"]
        node.total_cpu_threads = inv["cpu"]["logical_threads"]
        node.total_memory_bytes = inv["memory"]["total_bytes"]
        node.hypervisor_type = inv.get("virtualization", {}).get("hypervisor", node.hypervisor_type)
        node.status = "online"

        disks = inv.get("disks", [])
        primary_disk_total = disks[0]["total_bytes"] if disks else 100 * 1024 * 1024 * 1024
        budgets = compute_adaptive_budgets(
            physical_cores=node.total_cpu_cores,
            logical_threads=node.total_cpu_threads,
            total_memory_bytes=node.total_memory_bytes,
            total_disk_bytes=primary_disk_total,
        )
        node.host_reserved_cpu = budgets["host_reserved_cpu"]
        node.host_reserved_memory_bytes = budgets["host_reserved_memory_bytes"]
        node.safety_margin_memory_bytes = budgets["safety_margin_memory_bytes"]
        node.vm_overhead_memory_bytes = budgets["vm_overhead_memory_bytes"]

        pool = db.query(StoragePool).filter(StoragePool.node_id == node.id).first()
        if pool and disks:
            matched = next((d for d in disks if d["path"] == pool.path), disks[0])
            pool.path = matched["path"]
            pool.name = matched["name"]
            pool.total_bytes = matched["total_bytes"]
            pool.host_reserved_bytes = budgets["disk_host_reserved_bytes"]
            pool.safety_margin_bytes = budgets["disk_safety_margin_bytes"]

        db.commit()
        return {"status": "synced", "inventory": inv}
    except HTTPException:
        raise
    except Exception as e:
        node.status = "unreachable"
        db.commit()
        raise HTTPException(status_code=502, detail=f"Failed to communicate with agent: {str(e)}")

@router.post("/{node_id}/test-vm")
def run_test_vm(node_id: int, current_user: User = Depends(require_role(["admin"])), db: Session = Depends(get_db)):
    node = db.query(Node).filter(Node.id == node_id).first()
    if not node:
        raise HTTPException(status_code=404, detail="Node not found")

    try:
        with httpx.Client(timeout=45.0) as client:
            resp = client.post(
                f"{node.agent_url}/test-vm",
                headers={"X-Agent-Token": settings.agent_token}
            )
            if resp.status_code != 200:
                raise HTTPException(status_code=500, detail=f"Self-test VM failed: {resp.text}")
            return resp.json()
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Error executing test VM: {str(e)}")


@router.get("/{node_id}/wslconfig")
def get_node_wslconfig(
    node_id: int,
    mode: str | None = None,
    processors: int | None = None,
    memory_gb: int | None = None,
    swap_gb: int | None = None,
    nested: bool | None = None,
    current_user: User = Depends(require_role(["admin", "operator"])),
    db: Session = Depends(get_db),
):
    node = db.query(Node).filter(Node.id == node_id).first()
    if not node:
        raise HTTPException(status_code=404, detail="Node not found")

    effective_mode = mode or settings.wsl_mode
    eff_processors = processors if processors is not None else settings.wsl_processors
    eff_memory = memory_gb if memory_gb is not None else settings.wsl_memory_gb
    eff_swap = swap_gb if swap_gb is not None else settings.wsl_swap_gb
    eff_nested = nested if nested is not None else settings.wsl_nested_virtualization

    try:
        return recommend_wslconfig(
            logical_threads=node.total_cpu_threads or 4,
            host_memory_bytes=node.total_memory_bytes or (8 * 1024 * 1024 * 1024),
            mode=effective_mode,
            processors=eff_processors,
            memory_gib=eff_memory,
            swap_gib=eff_swap,
            nested_virtualization=eff_nested,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))