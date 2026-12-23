from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session
from ..models.base import get_db
from ..models.entities import Node, User
from ..security.auth import get_current_user
from ..services.capacity import capacity_service
from ..schemas.api_schemas import CapacityQuoteRequest, CapacityQuoteResponse

router = APIRouter(prefix="/capacity", tags=["Capacity"])

@router.get("")
def get_overall_capacity(
    node_id: int | None = Query(None),
    storage_pool_id: int | None = Query(None),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    if node_id:
        node = db.query(Node).filter(Node.id == node_id).first()
    else:
        node = db.query(Node).first()

    if not node:
        raise HTTPException(status_code=404, detail="No hypervisor nodes registered")

    return capacity_service.get_node_capacity(db, node.id, storage_pool_id)

@router.post("/quote", response_model=CapacityQuoteResponse)
def quote_capacity(
    req: CapacityQuoteRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    node = db.query(Node).filter(Node.id == req.node_id).first()
    if not node:
        raise HTTPException(status_code=404, detail="Node not found")

    memory_bytes = int(req.memory_gib * 1024 * 1024 * 1024)
    disk_bytes = int(req.disk_gib * 1024 * 1024 * 1024)

    return capacity_service.quote(db, node.id, req.vcpu, memory_bytes, disk_bytes, req.storage_pool_id)