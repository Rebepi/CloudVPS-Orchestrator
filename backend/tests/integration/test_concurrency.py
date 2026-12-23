import pytest
import concurrent.futures
from backend.api.models.base import SessionLocal
from backend.api.models.entities import Node, StoragePool, Instance, ResourceReservation
from backend.api.services.capacity import capacity_service

def test_concurrent_reservations_exceeding_capacity():
    try:
        db = SessionLocal()
        node = db.query(Node).first()
        pool = db.query(StoragePool).first()
    except Exception:
        pytest.skip("PostgreSQL not accessible, skipping live concurrency test")
        return

    if not node or not pool:
        db.close()
        return

    node_id = node.id
    pool_id = pool.id
    db.close()

    def attempt_reservation(inst_id: int):
        thread_db = SessionLocal()
        try:
            res = capacity_service.reserve_capacity_locked(
                db=thread_db,
                node_id=node_id,
                storage_pool_id=pool_id,
                instance_id=inst_id,
                operation_id=None,
                vcpu=28,
                memory_bytes=32 * 1024 * 1024 * 1024,
                disk_bytes=200 * 1024 * 1024 * 1024
            )
            thread_db.commit()
            return True
        except Exception:
            thread_db.rollback()
            return False
        finally:
            thread_db.close()

    with concurrent.futures.ThreadPoolExecutor(max_workers=2) as executor:
        f1 = executor.submit(attempt_reservation, 9001)
        f2 = executor.submit(attempt_reservation, 9002)
        results = [f1.result(), f2.result()]

    cleanup_db = SessionLocal()
    cleanup_db.query(ResourceReservation).filter(ResourceReservation.instance_id.in_([9001, 9002])).delete()
    cleanup_db.commit()
    cleanup_db.close()

    assert results.count(True) <= 1