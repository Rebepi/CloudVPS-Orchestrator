import os
import pytest
import time
from backend.agent.providers.kvm_provider import kvm_provider

def test_kvm_hypervisor_lifecycle():
    caps = kvm_provider.capabilities()
    assert "hypervisor" in caps
    assert "max_vcpu" in caps

    if not os.path.exists("/var/lib/vps/images/debian-12-genericcloud-amd64.qcow2"):
        pytest.skip("Base image not found, skipping live KVM creation test")

    test_id = "e2e-test-vm-1"
    spec = {
        "id": test_id,
        "name": "e2e-test-vm",
        "vcpu": 1,
        "memory_bytes": 512 * 1024 * 1024,
        "disk_bytes": 2 * 1024 * 1024 * 1024,
        "ssh_user": "testuser",
        "ssh_public_key": "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIGo4Z1k7Yq5n2W0p3z4x8v7u test@local"
    }

    try:
        created = kvm_provider.create(spec)
        assert created["id"] == test_id
        assert created["status"] == "running"
        assert created["ssh_port"] is not None

        time.sleep(2.0)
        inspected = kvm_provider.inspect(test_id)
        assert inspected["exists"] is True
        assert inspected["status"] == "running"

        stopped = kvm_provider.stop(test_id, force=True)
        assert stopped["status"] == "stopped"

    finally:
        del_res = kvm_provider.delete(test_id)
        assert del_res["deleted"] is True