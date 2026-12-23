from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session
from ..models.base import get_db
from ..models.entities import ScheduledTask, SystemNotification, Node, Instance, Operation, User, utcnow
from ..security.auth import get_current_user, record_audit
from ..schemas.api_schemas import (
    ScheduledTaskCreateRequest, ScheduledTaskResponse, NotificationResponse
)

router = APIRouter(prefix="/automation", tags=["Automation"])

@router.get("/tasks", response_model=list[ScheduledTaskResponse])
def list_tasks(current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    return db.query(ScheduledTask).filter(ScheduledTask.is_active == True).all()

@router.post("/tasks", response_model=ScheduledTaskResponse, status_code=status.HTTP_201_CREATED)
def create_scheduled_task(req: ScheduledTaskCreateRequest, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    task = ScheduledTask(
        name=req.name.strip(),
        task_type=req.task_type,
        target_id=req.target_id,
        cron_expression=req.cron_expression,
        params=req.params or {},
        is_active=True
    )
    db.add(task)
    db.commit()
    db.refresh(task)
    record_audit(db, current_user.id, "task.create", "scheduled_task", str(task.id), req.model_dump())
    return task

@router.delete("/tasks/{task_id}")
def delete_scheduled_task(task_id: int, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    task = db.query(ScheduledTask).filter(ScheduledTask.id == task_id).first()
    if not task:
        raise HTTPException(status_code=404, detail="Task not found")
    task.is_active = False
    db.commit()
    record_audit(db, current_user.id, "task.delete", "scheduled_task", str(task_id))
    return {"status": "deleted", "id": task_id}

@router.get("/notifications", response_model=list[NotificationResponse])
def list_notifications(unread_only: bool = False, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    query = db.query(SystemNotification).filter(SystemNotification.user_id == current_user.id)
    if unread_only:
        query = query.filter(SystemNotification.is_read == False)
    return query.order_by(SystemNotification.created_at.desc()).limit(50).all()

@router.post("/notifications/{notification_id}/read")
def mark_notification_read(notification_id: int, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    notif = db.query(SystemNotification).filter(SystemNotification.id == notification_id, SystemNotification.user_id == current_user.id).first()
    if not notif:
        raise HTTPException(status_code=404, detail="Notification not found")
    notif.is_read = True
    db.commit()
    return {"status": "marked_as_read", "id": notification_id}

@router.get("/alerts")
def get_system_alerts(current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    alerts = []
    nodes = db.query(Node).all()
    for n in nodes:
        if n.status != "online":
            alerts.append({
                "level": "error",
                "title": f"Hypervisor Node Offline: {n.name}",
                "message": f"Node {n.hostname} is currently {n.status}. Virtual machine actions may fail.",
                "target_type": "node",
                "target_id": str(n.id)
            })

    failed_ops = db.query(Operation).filter(Operation.state == "failed").order_by(Operation.updated_at.desc()).limit(5).all()
    for fo in failed_ops:
        alerts.append({
            "level": "warning",
            "title": f"Operation Failed: {fo.type}",
            "message": fo.error_message or "Operation terminated with errors",
            "target_type": "operation",
            "target_id": str(fo.id)
        })

    return alerts