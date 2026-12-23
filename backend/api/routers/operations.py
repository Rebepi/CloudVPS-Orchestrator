from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session
from ..models.base import get_db
from ..models.entities import Operation, User
from ..security.auth import get_current_user
from ..schemas.api_schemas import OperationResponse

router = APIRouter(prefix="/operations", tags=["Operations"])

@router.get("", response_model=list[OperationResponse])
def list_operations(
    instance_id: int | None = Query(None),
    state: str | None = Query(None),
    limit: int = Query(50, ge=1, le=200),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    query = db.query(Operation)
    if current_user.role not in ("admin", "operator"):
        query = query.filter(Operation.user_id == current_user.id)
    if instance_id:
        query = query.filter(Operation.instance_id == instance_id)
    if state:
        query = query.filter(Operation.state == state)
    return query.order_by(Operation.created_at.desc()).limit(limit).all()

@router.get("/{operation_id}", response_model=OperationResponse)
def get_operation_status(operation_id: int, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    op = db.query(Operation).filter(Operation.id == operation_id).first()
    if not op:
        raise HTTPException(status_code=404, detail="Operation not found")

    if current_user.role not in ("admin", "operator") and op.user_id != current_user.id:
        raise HTTPException(status_code=403, detail="Not authorized")

    return op