import datetime
import os
import signal
import sys
import time
import uuid
from sqlalchemy.orm import Session
from ..api.models.base import SessionLocal
from ..api.models.entities import Operation, utcnow
from .jobs.pipeline import pipeline
from .reconciliation.scanner import scanner

running = True

def handle_exit(signum, frame):
    global running
    running = False

signal.signal(signal.SIGINT, handle_exit)
signal.signal(signal.SIGTERM, handle_exit)

def run_worker_loop():
    worker_id = f"worker-{os.getpid()}-{uuid.uuid4().hex[:6]}"
    last_reconciliation = 0.0

    while running:
        db: Session = SessionLocal()
        try:
            now = utcnow()
            stale_threshold = now - datetime.timedelta(minutes=2)
            stale_ops = db.query(Operation).filter(
                Operation.state == "running",
                Operation.worker_heartbeat < stale_threshold
            ).all()

            for op in stale_ops:
                op.retry_count = (op.retry_count or 0) + 1
                if op.retry_count > 3:
                    op.state = "failed"
                    op.error_message = "Exceeded maximum retry count after worker lease timeouts"
                else:
                    op.state = "queued"
                    op.worker_lease = None
                    op.current_step = f"Re-queued (retry {op.retry_count}/3)"
            if stale_ops:
                db.commit()

            operation = db.query(Operation).filter(
                Operation.state == "queued"
            ).order_by(Operation.id.asc()).with_for_update(skip_locked=True).first()

            if operation:
                operation.worker_lease = worker_id
                operation.worker_heartbeat = now
                operation.state = "running"
                db.commit()

                op_type = operation.type
                if op_type == "create_instance":
                    pipeline.execute_create(db, operation)
                elif op_type == "delete_instance":
                    pipeline.execute_delete(db, operation)
                elif op_type in ("start_instance", "stop_instance", "shutdown_instance", "reboot_instance", "force_stop_instance"):
                    pipeline.execute_lifecycle_action(db, operation)
                elif op_type == "resize_instance":
                    pipeline.execute_resize(db, operation)
                elif op_type == "backup_instance":
                    pipeline.execute_backup(db, operation)
                else:
                    operation.state = "failed"
                    operation.error_message = f"Unsupported operation type {op_type}"
                    db.commit()

            if time.time() - last_reconciliation > 30.0:
                scanner.reconcile(db)
                last_reconciliation = time.time()

        except Exception:
            try:
                db.rollback()
            except Exception:
                pass
        finally:
            db.close()

        time.sleep(1.0)

if __name__ == "__main__":
    run_worker_loop()