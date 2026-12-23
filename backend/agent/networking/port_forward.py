import json
import os
import socket
import threading
from ..config import settings

class PortForwardManager:
    def __init__(self, min_port: int = settings.min_ssh_port, max_port: int = settings.max_ssh_port):
        self.min_port = min_port
        self.max_port = max_port
        self.reserved_system_ports = {22, 80, 443, 2200, 5432, 8000, 8001}
        self.lock = threading.Lock()
        self.state_file = os.path.join(settings.instances_dir, "allocated_ports.json")
        self.allocated_ports: dict[str, dict] = {}
        self._load_state()

    def _load_state(self) -> None:
        if os.path.exists(self.state_file):
            try:
                with open(self.state_file, "r", encoding="utf-8") as f:
                    disk_data = json.load(f)
                if isinstance(disk_data, dict):
                    merged = dict(disk_data)
                    merged.update(self.allocated_ports)
                    self.allocated_ports = merged
            except Exception:
                pass

    def _save_state(self) -> None:
        try:
            os.makedirs(os.path.dirname(self.state_file), exist_ok=True)
            temp_file = f"{self.state_file}.tmp"
            with open(temp_file, "w") as f:
                json.dump(self.allocated_ports, f, indent=2)
                f.flush()
                os.fsync(f.fileno())
            os.replace(temp_file, self.state_file)
        except Exception:
            pass

    def is_port_in_use(self, port: int, protocol: str = "tcp") -> bool:
        if protocol == "udp":
            try:
                with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
                    s.bind(("0.0.0.0", port))
                    return False
            except OSError:
                return True

        try:
            with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
                s.settimeout(0.2)
                s.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
                s.bind(("0.0.0.0", port))
                return False
        except OSError:
            return True

    def allocate_port(self, preferred_port: int | None = None, instance_id: str | None = None, protocol: str = "tcp") -> int:
        with self.lock:
            self._load_state()
            if preferred_port and self.min_port <= preferred_port <= self.max_port:
                key = f"{protocol}:{preferred_port}"
                existing_holder = self.allocated_ports.get(key, {}).get("instance_id")
                same_owner = instance_id is not None and existing_holder == instance_id
                if same_owner or (preferred_port not in self.reserved_system_ports and key not in self.allocated_ports):
                    self.allocated_ports[key] = {
                        "port": preferred_port,
                        "protocol": protocol,
                        "instance_id": instance_id
                    }
                    self._save_state()
                    return preferred_port

            allocated_nums = [
                v["port"] for v in self.allocated_ports.values()
                if v.get("protocol") == protocol and v.get("port")
            ]
            max_ever = max(allocated_nums) if allocated_nums else (self.min_port - 1)
            start_candidate = max_ever + 1
            if start_candidate > self.max_port or start_candidate < self.min_port:
                start_candidate = self.min_port

            candidates = list(range(start_candidate, self.max_port + 1)) + list(range(self.min_port, start_candidate))

            for port in candidates:
                if port in self.reserved_system_ports:
                    continue
                key = f"{protocol}:{port}"
                existing_holder = self.allocated_ports.get(key, {}).get("instance_id")
                if instance_id is not None and existing_holder == instance_id:
                    return port
                if key not in self.allocated_ports and not self.is_port_in_use(port, protocol):
                    self.allocated_ports[key] = {
                        "port": port,
                        "protocol": protocol,
                        "instance_id": instance_id
                    }
                    self._save_state()
                    return port

            raise RuntimeError("No available ports in hypervisor forwarding range")

    def release_port(self, port: int, protocol: str = "tcp") -> None:
        with self.lock:
            key = f"{protocol}:{port}"
            if key in self.allocated_ports:
                del self.allocated_ports[key]
                self._save_state()

    def get_allocated_for_instance(self, instance_id: str) -> list[dict]:
        with self.lock:
            return [v for v in self.allocated_ports.values() if v.get("instance_id") == instance_id]

port_manager = PortForwardManager()