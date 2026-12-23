import json
import os
import time
from pathlib import Path
from typing import Any

from ..config import settings
from ..inventory.collector import collector
from ..networking.port_forward import port_manager
from .base import HypervisorProvider


class SimulatedHypervisorProvider(HypervisorProvider):
    def __init__(self):
        self._state_file = Path(settings.instances_dir) / "_simulated_state.json"

    def _load_state(self) -> dict[str, dict[str, Any]]:
        if not self._state_file.exists():
            return {}
        try:
            return json.loads(self._state_file.read_text(encoding="utf-8"))
        except Exception:
            return {}

    def _save_state(self, state: dict[str, dict[str, Any]]) -> None:
        self._state_file.parent.mkdir(parents=True, exist_ok=True)
        self._state_file.write_text(json.dumps(state, indent=2), encoding="utf-8")

    def capabilities(self) -> dict[str, Any]:
        return {
            "hypervisor": "Simulated-Local",
            "provider_mode": "simulation",
            "supports_live_resize": True,
            "supports_snapshots": True,
            "supports_backups": True,
            "supports_rescue": True,
            "supports_dedicated_cpu": False,
        }

    def inventory(self) -> dict[str, Any]:
        return collector.collect()

    def create(self, instance_spec: dict[str, Any]) -> dict[str, Any]:
        state = self._load_state()
        inst_id = instance_spec["id"]
        ssh_port = instance_spec.get("ssh_port") or port_manager.allocate_port()
        now = time.time()
        record = {
            "id": inst_id,
            "name": instance_spec.get("name", inst_id),
            "exists": True,
            "status": "running",
            "vcpu": int(instance_spec.get("vcpu", 1)),
            "memory_bytes": int(instance_spec.get("memory_bytes", 1024 * 1024 * 1024)),
            "disk_bytes": int(instance_spec.get("disk_bytes", 10 * 1024 * 1024 * 1024)),
            "ssh_port": ssh_port,
            "ssh_user": instance_spec.get("ssh_user", "vpsuser"),
            "created_at": now,
            "started_at": now,
            "snapshots": [],
            "provider_mode": "simulation",
        }
        state[inst_id] = record
        self._save_state(state)
        return record

    def inspect(self, instance_id: str) -> dict[str, Any]:
        state = self._load_state()
        record = state.get(instance_id)
        if not record:
            return {"id": instance_id, "exists": False, "status": "not_found", "running": False}
        return {**record, "exists": True, "running": record.get("status") == "running"}

    def start(self, instance_id: str, rescue_iso_path: str | None = None) -> dict[str, Any]:
        state = self._load_state()
        record = state.get(instance_id)
        if not record:
            raise KeyError(f"Simulated instance {instance_id} not found")
        record["status"] = "running"
        record["started_at"] = time.time()
        if rescue_iso_path:
            record["rescue_iso_path"] = rescue_iso_path
        self._save_state(state)
        return record

    def stop(self, instance_id: str, force: bool = False) -> dict[str, Any]:
        state = self._load_state()
        record = state.get(instance_id)
        if not record:
            raise KeyError(f"Simulated instance {instance_id} not found")
        record["status"] = "stopped"
        self._save_state(state)
        return record

    def resize(
        self,
        instance_id: str,
        new_vcpu: int,
        new_memory_bytes: int,
        new_disk_bytes: int,
    ) -> dict[str, Any]:
        state = self._load_state()
        record = state.get(instance_id)
        if not record:
            raise KeyError(f"Simulated instance {instance_id} not found")
        record["vcpu"] = int(new_vcpu)
        record["memory_bytes"] = int(new_memory_bytes)
        record["disk_bytes"] = int(new_disk_bytes)
        self._save_state(state)
        return record

    def delete(self, instance_id: str) -> dict[str, Any]:
        state = self._load_state()
        existed = instance_id in state
        state.pop(instance_id, None)
        self._save_state(state)
        return {"id": instance_id, "deleted": existed}

    def metrics(self, instance_id: str) -> dict[str, Any]:
        state = self._load_state()
        record = state.get(instance_id)
        if not record or record.get("status") != "running":
            return {
                "id": instance_id,
                "cpu_percent": 0.0,
                "memory_used_bytes": 0,
                "disk_read_bytes": 0,
                "disk_write_bytes": 0,
                "uptime_seconds": 0,
                "provider_mode": "simulation",
            }
        uptime = max(1, int(time.time() - record.get("started_at", time.time())))
        return {
            "id": instance_id,
            "cpu_percent": 4.2,
            "memory_used_bytes": int(record["memory_bytes"] * 0.28),
            "disk_read_bytes": 1024 * 1024 * 12,
            "disk_write_bytes": 1024 * 1024 * 6,
            "uptime_seconds": uptime,
            "provider_mode": "simulation",
        }

    def get_ssh_fingerprint(self, instance_id: str) -> str:
        return f"SHA256:sim-{instance_id[:16]}"

    def snapshot_create(self, instance_id: str, snapshot_name: str) -> dict[str, Any]:
        state = self._load_state()
        record = state.get(instance_id)
        if not record:
            raise KeyError(f"Simulated instance {instance_id} not found")
        snaps = record.setdefault("snapshots", [])
        snap = {"name": snapshot_name, "created_at": time.time()}
        snaps.append(snap)
        self._save_state(state)
        return snap

    def snapshot_revert(self, instance_id: str, snapshot_name: str) -> dict[str, Any]:
        return {"instance_id": instance_id, "reverted": snapshot_name}

    def snapshot_delete(self, instance_id: str, snapshot_name: str) -> dict[str, Any]:
        state = self._load_state()
        record = state.get(instance_id)
        if record:
            record["snapshots"] = [
                s for s in record.get("snapshots", []) if s.get("name") != snapshot_name
            ]
            self._save_state(state)
        return {"instance_id": instance_id, "deleted": snapshot_name}

    def backup_export(self, instance_id: str, target_backup_path: str) -> str:
        target = Path(target_backup_path)
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(
            json.dumps({"instance_id": instance_id, "exported_at": time.time()}),
            encoding="utf-8",
        )
        return str(target)


simulated_provider = SimulatedHypervisorProvider()