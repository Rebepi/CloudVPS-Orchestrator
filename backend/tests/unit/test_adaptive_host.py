import pytest
from backend.agent.inventory.profile import (
    GIB,
    compute_adaptive_budgets,
    detect_disks,
    recommend_wslconfig,
)
from backend.agent.providers.simulated_provider import SimulatedHypervisorProvider


@pytest.mark.parametrize(
    "cores,threads,ram_gib,disk_gib,expected_tier",
    [
        (2, 4, 4, 120, "compact"),
        (4, 8, 16, 256, "standard"),
        (8, 16, 32, 512, "workstation"),
        (16, 32, 64, 1000, "enterprise"),
        (32, 64, 256, 4000, "enterprise"),
    ],
)
def test_adaptive_budgets_scale_across_any_pc(cores, threads, ram_gib, disk_gib, expected_tier):
    budgets = compute_adaptive_budgets(
        physical_cores=cores,
        logical_threads=threads,
        total_memory_bytes=ram_gib * GIB,
        total_disk_bytes=disk_gib * GIB,
    )
    assert budgets["hardware_tier"] == expected_tier
    assert 1 <= budgets["pool_total_vcpu"] < threads
    assert budgets["host_reserved_cpu"] + budgets["pool_total_vcpu"] == threads
    assert budgets["pool_total_memory_bytes"] > 0
    assert (
        budgets["host_reserved_memory_bytes"]
        + budgets["safety_margin_memory_bytes"]
        + budgets["pool_total_memory_bytes"]
        == ram_gib * GIB
    )
    assert budgets["disk_safety_margin_bytes"] < disk_gib * GIB
    assert budgets["disk_safety_margin_bytes"] >= 2 * GIB


def test_wslconfig_recommendations_never_exceed_host():
    for threads, ram_gib in [(4, 8), (8, 16), (16, 32), (32, 64)]:
        rec = recommend_wslconfig(threads, ram_gib * GIB)
        assert rec["mode"] == "auto"
        assert 2 <= rec["processors"] <= threads
        assert 2 <= rec["memory_gib"] < ram_gib
        assert "nestedVirtualization=true" in rec["content"]


def test_wslconfig_manual_overrides_and_validation():
    manual = recommend_wslconfig(
        logical_threads=16,
        host_memory_bytes=32 * GIB,
        mode="manual",
        processors=10,
        memory_gib=20,
        swap_gib=4,
        nested_virtualization=True,
    )
    assert manual["mode"] == "manual"
    assert manual["processors"] == 10
    assert manual["memory_gib"] == 20
    assert manual["swap_gib"] == 4
    assert "processors=10" in manual["content"]
    assert "memory=20GB" in manual["content"]

    with pytest.raises(ValueError):
        recommend_wslconfig(16, 32 * GIB, mode="manual", processors=32)

    with pytest.raises(ValueError):
        recommend_wslconfig(16, 16 * GIB, mode="manual", memory_gib=16)


def test_detect_disks_discovers_real_local_storage():
    disks = detect_disks()
    assert len(disks) >= 1
    assert disks[0]["total_bytes"] > 0
    assert disks[0]["free_bytes"] >= 0
    assert disks[0]["path"] != ""


def test_simulated_provider_full_lifecycle(tmp_path):
    provider = SimulatedHypervisorProvider()
    provider._state_file = tmp_path / "sim_state.json"

    created = provider.create(
        {
            "id": "vm-test-001",
            "name": "portable-vm",
            "vcpu": 2,
            "memory_bytes": 2 * GIB,
            "disk_bytes": 20 * GIB,
            "ssh_port": 2255,
        }
    )
    assert created["status"] == "running"

    inspected = provider.inspect("vm-test-001")
    assert inspected["exists"] is True
    assert inspected["running"] is True

    provider.stop("vm-test-001")
    assert provider.inspect("vm-test-001")["status"] == "stopped"

    provider.resize("vm-test-001", 4, 4 * GIB, 40 * GIB)
    resized = provider.inspect("vm-test-001")
    assert resized["vcpu"] == 4
    assert resized["memory_bytes"] == 4 * GIB

    provider.start("vm-test-001")
    metrics = provider.metrics("vm-test-001")
    assert metrics["cpu_percent"] > 0

    provider.snapshot_create("vm-test-001", "snap-1")
    assert len(provider.inspect("vm-test-001")["snapshots"]) == 1
    provider.snapshot_delete("vm-test-001", "snap-1")
    assert len(provider.inspect("vm-test-001")["snapshots"]) == 0

    deleted = provider.delete("vm-test-001")
    assert deleted["deleted"] is True
    assert provider.inspect("vm-test-001")["exists"] is False