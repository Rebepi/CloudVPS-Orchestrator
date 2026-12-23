import pytest
from unittest.mock import MagicMock
from backend.api.services.capacity import CapacityService
from backend.api.models.entities import Node, StoragePool, Instance, ResourceReservation


def _make_mock_db(mock_node, mock_pool):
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
            q.filter.return_value.first.return_value = None
            q.filter.return_value.all.return_value = []
        return q

    db = MagicMock()
    db.query.side_effect = query_mock
    return db


def test_capacity_service_calculations():
    service = CapacityService()

    mock_node = Node(
        id=1,
        name="test-node",
        hostname="testhost",
        status="online",
        total_cpu_cores=16,
        total_cpu_threads=32,
        total_memory_bytes=64 * 1024 * 1024 * 1024,
        host_reserved_cpu=4,
        host_reserved_memory_bytes=16 * 1024 * 1024 * 1024,
        safety_margin_memory_bytes=4 * 1024 * 1024 * 1024,
        vm_overhead_memory_bytes=256 * 1024 * 1024
    )
    mock_pool = StoragePool(
        id=1,
        node_id=1,
        name="pool-1",
        path="/var/lib/vps/pools",
        total_bytes=500 * 1024 * 1024 * 1024,
        host_reserved_bytes=50 * 1024 * 1024 * 1024,
        safety_margin_bytes=20 * 1024 * 1024 * 1024
    )

    db = _make_mock_db(mock_node, mock_pool)
    cap = service.get_node_capacity(db, 1)

    assert cap["cpu"]["available_vcpu"] == 28
    expected_ram = (64 - 16 - 4) * 1024 * 1024 * 1024
    assert cap["memory"]["available_bytes"] == expected_ram
    expected_disk = (500 - 50 - 20) * 1024 * 1024 * 1024
    assert cap["disk"]["available_bytes"] == expected_disk


def test_capacity_service_quote_exceeded():
    service = CapacityService()

    mock_node = Node(
        id=1,
        name="test-node",
        hostname="testhost",
        status="online",
        total_cpu_cores=4,
        total_cpu_threads=4,
        total_memory_bytes=8 * 1024 * 1024 * 1024,
        host_reserved_cpu=2,
        host_reserved_memory_bytes=4 * 1024 * 1024 * 1024,
        safety_margin_memory_bytes=2 * 1024 * 1024 * 1024,
        vm_overhead_memory_bytes=256 * 1024 * 1024
    )
    mock_pool = StoragePool(
        id=1,
        node_id=1,
        name="pool-1",
        path="/var/lib/vps/pools",
        total_bytes=100 * 1024 * 1024 * 1024,
        host_reserved_bytes=20 * 1024 * 1024 * 1024,
        safety_margin_bytes=10 * 1024 * 1024 * 1024
    )

    db = _make_mock_db(mock_node, mock_pool)

    quote = service.quote(
        db,
        node_id=1,
        vcpu=8,
        memory_bytes=16 * 1024 * 1024 * 1024,
        disk_bytes=200 * 1024 * 1024 * 1024
    )
    assert quote["fits"] is False
    assert len(quote["reasons"]) == 3