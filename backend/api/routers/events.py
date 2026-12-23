import asyncio
import datetime
import json
from fastapi import APIRouter, Depends, Request
from fastapi.responses import StreamingResponse
from sqlalchemy.orm import Session
from ..models.base import get_db, SessionLocal
from ..models.entities import Operation, Instance, User, utcnow
from ..security.auth import get_current_user

router = APIRouter(prefix="/events", tags=["Events"])

def fetch_events_snapshot(db: Session, user_id: int, user_role: str) -> dict:
    cutoff = utcnow() - datetime.timedelta(minutes=5)
    query_ops = db.query(Operation).filter(
        (Operation.state.in_(["queued", "running", "compensating"])) |
        (Operation.updated_at >= cutoff)
    )
    if user_role not in ("admin", "operator"):
        query_ops = query_ops.filter(Operation.user_id == user_id)
        insts = db.query(Instance).filter(Instance.owner_id == user_id, Instance.status != "deleted").all()
    else:
        insts = db.query(Instance).filter(Instance.status != "deleted").all()

    ops = query_ops.order_by(Operation.updated_at.desc()).limit(20).all()

    return {
        "operations": [
            {
                "id": o.id,
                "instance_id": o.instance_id,
                "type": o.type,
                "state": o.state,
                "progress": o.progress,
                "current_step": o.current_step,
                "error_message": o.error_message,
                "error_details": o.error_details,
                "updated_at": o.updated_at.isoformat() if o.updated_at else None
            }
            for o in ops
        ],
        "instances": [
            {
                "id": i.id,
                "uuid": i.uuid,
                "name": i.name,
                "status": i.status,
                "desired_status": i.desired_status,
                "ssh_port": i.ssh_port,
                "host_fingerprint": i.host_fingerprint
            }
            for i in insts
        ]
    }

async def event_generator(user_id: int, user_role: str):
    while True:
        db: Session = SessionLocal()
        try:
            data = fetch_events_snapshot(db, user_id, user_role)
            yield f"data: {json.dumps(data)}\n\n"
        finally:
            db.close()
        await asyncio.sleep(2.0)

@router.get("")
async def stream_events(current_user: User = Depends(get_current_user)):
    return StreamingResponse(
        event_generator(current_user.id, current_user.role),
        media_type="text/event-stream"
    )

@router.get("/poll")
def poll_events(current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    return fetch_events_snapshot(db, current_user.id, current_user.role)