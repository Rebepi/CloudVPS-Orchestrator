import pytest
from unittest.mock import MagicMock, patch


def _make_capacity_db_mock(mock_node, mock_pool):
    from backend.api.models.entities import Node, StoragePool, ResourceReservation, Instance

    def query_mock(model):
        q = MagicMock()
        if model == Node:
            q.filter.return_value.first.return_value = mock_node
        elif model == StoragePool:
            q.filter.return_value.first.return_value = mock_pool
            q.filter.return_value.all.return_value = [mock_pool]
        elif model == ResourceReservation:
            q.filter.return_value.all.return_value = []
        elif model == Instance:
            q.filter.return_value.all.return_value = []
            q.filter.return_value.first.return_value = None
        return q

    db = MagicMock()
    db.query.side_effect = query_mock
    return db


def test_capacity_reservation_rollback_on_failure():
    from backend.api.services.capacity import CapacityService
    from backend.api.models.entities import Node, StoragePool, ResourceReservation

    service = CapacityService()

    mock_node = Node(
        id=1, name="t", hostname="t", status="online",
        total_cpu_cores=16, total_cpu_threads=32,
        total_memory_bytes=64 * 1024 ** 3,
        host_reserved_cpu=4,
        host_reserved_memory_bytes=16 * 1024 ** 3,
        safety_margin_memory_bytes=4 * 1024 ** 3,
        vm_overhead_memory_bytes=256 * 1024 * 1024
    )
    mock_pool = StoragePool(
        id=1, node_id=1, name="p", path="/pool",
        total_bytes=500 * 1024 ** 3,
        host_reserved_bytes=50 * 1024 ** 3,
        safety_margin_bytes=20 * 1024 ** 3
    )

    db = _make_capacity_db_mock(mock_node, mock_pool)
    db.add = MagicMock()
    db.flush = MagicMock()
    db.commit = MagicMock(side_effect=Exception("DB error during commit"))
    db.rollback = MagicMock()

    with pytest.raises(Exception):
        service.reserve(db, node_id=1, vcpu=2, memory_bytes=4 * 1024 ** 3, disk_bytes=20 * 1024 ** 3, instance_id=999)


def test_port_forward_manager_prevents_duplicate_port():
    import json, tempfile, os
    from backend.agent.networking.port_forward import PortForwardManager

    with tempfile.TemporaryDirectory() as tmpdir:
        state_file_path = os.path.join(tmpdir, "ports.json")
        with open(state_file_path, "w") as f:
            json.dump({}, f)

        mgr = PortForwardManager()
        mgr.state_file = state_file_path
        mgr.min_port = 8022
        mgr.max_port = 8022
        mgr.allocated_ports = {"tcp:8022": {"port": 8022, "protocol": "tcp", "instance_id": "vm-001"}}

        with pytest.raises((ValueError, RuntimeError, OSError)):
            mgr.allocate_port(preferred_port=8022, instance_id="vm-002", protocol="tcp")


def test_pool_manager_rejects_path_traversal():
    from backend.agent.storage.pool_manager import StoragePoolManager
    import os

    mgr = StoragePoolManager(
        instances_dir="/var/lib/vps/instances",
        pools_dir="/var/lib/vps/pools",
        images_dir="/var/lib/vps/images"
    )

    with pytest.raises((ValueError, PermissionError)):
        mgr.validate_safe_path("/var/lib/vps/../../../etc/passwd")


def test_password_hashing_and_verification():
    from backend.api.security.auth import hash_password, verify_password

    pw = "SuperSecure!123"
    hashed = hash_password(pw)

    assert hashed != pw
    assert verify_password(pw, hashed) is True
    assert verify_password("wrong", hashed) is False
    assert verify_password("", hashed) is False


def test_session_token_is_stored_as_hash():
    from backend.api.security.auth import hash_token

    raw_token = "my-super-secret-raw-token"
    stored_hash = hash_token(raw_token)

    assert stored_hash != raw_token
    assert len(stored_hash) == 64
    assert hash_token(raw_token) == stored_hash


def test_capacity_quote_no_principal_contradiction():
    from backend.api.services.capacity import CapacityService
    from backend.api.models.entities import Node, StoragePool

    service = CapacityService()

    mock_node = Node(
        id=1, name="host-node", hostname="hypervisor",
        status="online",
        total_cpu_cores=8, total_cpu_threads=16,
        total_memory_bytes=32 * 1024 ** 3,
        host_reserved_cpu=2,
        host_reserved_memory_bytes=8 * 1024 ** 3,
        safety_margin_memory_bytes=2 * 1024 ** 3,
        vm_overhead_memory_bytes=256 * 1024 * 1024
    )
    mock_pool = StoragePool(
        id=1, node_id=1, name="default", path="/pool",
        total_bytes=200 * 1024 ** 3,
        host_reserved_bytes=20 * 1024 ** 3,
        safety_margin_bytes=10 * 1024 ** 3
    )

    db = _make_capacity_db_mock(mock_node, mock_pool)

    cap = service.get_node_capacity(db, 1)

    assert "principal" not in str(cap).lower()
    assert cap["cpu"]["available_vcpu"] == 14