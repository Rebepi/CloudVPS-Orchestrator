import base64
import hashlib
import json
import os
import psutil
import shutil
import socket
import subprocess
import threading
import time
from typing import Any
import yaml
from .base import HypervisorProvider
from ..config import settings
from ..inventory.collector import collector
from ..storage.pool_manager import storage_manager
from ..networking.port_forward import port_manager

class KvmProvider(HypervisorProvider):
    def __init__(self):
        self.lock = threading.Lock()
        self.state_file = os.path.join(settings.instances_dir, "instances_state.json")
        self.instances: dict[str, dict] = {}
        self._load_state()

    def _load_state(self) -> None:
        if os.path.exists(self.state_file):
            try:
                with open(self.state_file, "r") as f:
                    self.instances = json.load(f)
            except Exception:
                self.instances = {}
        else:
            self.instances = {}

    def _save_state(self) -> None:
        try:
            os.makedirs(os.path.dirname(self.state_file), exist_ok=True)
            temp_file = f"{self.state_file}.tmp"
            with open(temp_file, "w") as f:
                json.dump(self.instances, f, indent=2)
                f.flush()
                os.fsync(f.fileno())
            os.replace(temp_file, self.state_file)
        except Exception:
            pass

    def capabilities(self) -> dict[str, Any]:
        inv = collector.collect()
        return {
            "provider": "kvm",
            "hypervisor": "KVM/QEMU",
            "kvm_present": inv["virtualization"]["kvm_present"],
            "kvm_accessible": inv["virtualization"]["kvm_accessible"],
            "nested_virtualization": inv["virtualization"]["nested_virtualization"],
            "supported_architectures": ["x86_64"],
            "max_vcpu": inv["cpu"]["logical_threads"],
            "max_memory_bytes": inv["memory"]["total_bytes"],
            "storage_formats": ["qcow2"],
            "network_modes": ["user_nat"]
        }

    def inventory(self) -> dict[str, Any]:
        return collector.collect()

    def _generate_cloud_init(self, instance_dir: str, hostname: str, ssh_user: str, ssh_public_key: str) -> str:
        user_data_path = os.path.join(instance_dir, "user-data")
        meta_data_path = os.path.join(instance_dir, "meta-data")
        iso_path = os.path.join(instance_dir, "seed.iso")

        meta_dict = {
            "instance-id": hostname,
            "local-hostname": hostname
        }
        with open(meta_data_path, "w") as f:
            yaml.safe_dump(meta_dict, f)

        auth_keys = []
        if ssh_public_key and ssh_public_key.strip():
            auth_keys.append(ssh_public_key.strip())
        platform_pub_path = "/var/lib/vps/platform_id_ed25519.pub"
        if os.path.exists(platform_pub_path):
            try:
                with open(platform_pub_path, "r") as pf:
                    p_key = pf.read().strip()
                    if p_key and p_key not in auth_keys:
                        auth_keys.append(p_key)
            except Exception:
                pass

        user_dict = {
            "users": [{
                "name": ssh_user,
                "gecos": "VPS User",
                "sudo": "ALL=(ALL) NOPASSWD:ALL",
                "shell": "/bin/bash",
                "lock_passwd": True,
                "ssh_authorized_keys": auth_keys
            }],
            "ssh_pwauth": False,
            "package_update": False,
            "growpart": {
                "mode": "auto",
                "devices": ["/"]
            },
            "resize_rootfs": True
        }

        with open(user_data_path, "w") as f:
            f.write(chr(35) + "cloud-config\n")
            yaml.safe_dump(user_dict, f)

        cloud_localds = shutil.which("cloud-localds")
        if cloud_localds:
            cmd = [cloud_localds, iso_path, user_data_path, meta_data_path]
        else:
            geniso = shutil.which("genisoimage") or shutil.which("mkisofs")
            if not geniso:
                raise RuntimeError("Neither cloud-localds nor genisoimage/mkisofs found")
            cmd = [geniso, "-output", iso_path, "-volid", "cidata", "-joliet", "-rock", user_data_path, meta_data_path]

        res = subprocess.run(cmd, capture_output=True, text=True, timeout=30)
        if res.returncode != 0:
            raise RuntimeError(f"Failed to generate cloud-init ISO: {res.stderr}")

        return iso_path

    def _is_qemu_process(self, pid: int, instance_id: str) -> bool:
        if not psutil.pid_exists(pid):
            return False
        try:
            proc = psutil.Process(pid)
            if not proc.is_running() or proc.status() == psutil.STATUS_ZOMBIE:
                return False
            cmdline = " ".join(proc.cmdline())
            return instance_id in cmdline or "qemu" in proc.name().lower()
        except Exception:
            return False

    def create(self, instance_spec: dict[str, Any]) -> dict[str, Any]:
        with self.lock:
            instance_id = instance_spec["id"]
            if instance_id in self.instances:
                existing = self.inspect(instance_id)
                if existing.get("exists") and existing.get("status") == "running":
                    return existing

            raw_pool = instance_spec.get("pool_dir")
            pool_dir = raw_pool if (raw_pool and not raw_pool.startswith("/mnt/")) else settings.instances_dir
            instance_dir = os.path.join(pool_dir, instance_id)
            os.makedirs(instance_dir, exist_ok=True)

            base_image = instance_spec.get("base_image_path", "/var/lib/vps/images/debian-12-genericcloud-amd64.qcow2")
            disk_bytes = instance_spec.get("disk_bytes", 10 * 1024 * 1024 * 1024)
            vcpu = instance_spec.get("vcpu", 2)
            memory_bytes = instance_spec.get("memory_bytes", 2 * 1024 * 1024 * 1024)
            memory_mb = max(512, memory_bytes // (1024 * 1024))

            hostname = instance_spec.get("name", f"vps-{instance_id[:8]}")
            ssh_user = instance_spec.get("ssh_user", "vpsuser")
            ssh_public_key = instance_spec.get("ssh_public_key", "")
            is_dedicated = instance_spec.get("is_dedicated_cpu", False)

            disk_path = storage_manager.create_instance_disk(instance_id, base_image, disk_bytes, pool_dir)
            iso_path = self._generate_cloud_init(instance_dir, hostname, ssh_user, ssh_public_key)

            preferred_port = instance_spec.get("ssh_port")
            ssh_port = port_manager.allocate_port(preferred_port, instance_id=instance_id)

            pid_path = os.path.join(instance_dir, "qemu.pid")
            qmp_path = os.path.join(instance_dir, "qmp.sock")
            serial_path = os.path.join(instance_dir, "serial.sock")

            qemu_bin = shutil.which("qemu-system-x86_64") or "qemu-system-x86_64"
            cmd = [
                qemu_bin,
                "-name", instance_id,
                "-smp", str(vcpu),
                "-m", str(memory_mb),
                "-drive", f"file={disk_path},format=qcow2,if=virtio",
                "-drive", f"file={iso_path},format=raw,if=virtio",
                "-netdev", f"user,id=net0,hostfwd=tcp:0.0.0.0:{ssh_port}-:22",
                "-device", "virtio-net-pci,netdev=net0",
                "-display", "none",
                "-pidfile", pid_path,
                "-chardev", f"socket,id=charserial0,path={serial_path},server=on,wait=off",
                "-serial", "chardev:charserial0",
                "-qmp", f"unix:{qmp_path},server,nowait",
                "-daemonize"
            ]

            if os.path.exists("/dev/kvm") and os.access("/dev/kvm", os.R_OK | os.W_OK):
                cmd.extend(["-enable-kvm", "-cpu", "host"])
            else:
                cmd.extend(["-cpu", "max"])

            res = subprocess.run(cmd, capture_output=True, text=True, timeout=45)
            if res.returncode != 0:
                port_manager.release_port(ssh_port)
                raise RuntimeError(f"Failed to launch QEMU: {res.stderr}")

            time.sleep(1.0)
            pid = None
            if os.path.exists(pid_path):
                try:
                    with open(pid_path, "r") as f:
                        pid = int(f.read().strip())
                except Exception:
                    pid = None

            record = {
                "id": instance_id,
                "name": hostname,
                "status": "running",
                "vcpu": vcpu,
                "memory_bytes": memory_bytes,
                "disk_bytes": disk_bytes,
                "disk_path": disk_path,
                "iso_path": iso_path,
                "pool_dir": pool_dir,
                "ssh_port": ssh_port,
                "ssh_user": ssh_user,
                "is_dedicated_cpu": is_dedicated,
                "pid": pid,
                "pid_path": pid_path,
                "qmp_path": qmp_path,
                "serial_path": serial_path,
                "base_image_path": base_image,
                "created_at": time.time()
            }

            self.instances[instance_id] = record
            self._save_state()
            return record

    def inspect(self, instance_id: str) -> dict[str, Any]:
        with self.lock:
            self._load_state()
            if instance_id not in self.instances:
                return {"exists": False, "status": "not_found"}

            record = self.instances[instance_id]
            pid = record.get("pid")
            is_running = False

            if pid and self._is_qemu_process(pid, instance_id):
                is_running = True

            record["status"] = "running" if is_running else "stopped"
            record["exists"] = True

            port = record.get("ssh_port")
            record["ssh_ready"] = bool(is_running and port and port_manager.is_port_in_use(port, "tcp"))
            return record

    def start(self, instance_id: str, rescue_iso_path: str | None = None) -> dict[str, Any]:
        with self.lock:
            self._load_state()
            if instance_id not in self.instances:
                raise KeyError(f"Instance {instance_id} not found")

            record = self.instances[instance_id]
            pid = record.get("pid")
            if pid and self._is_qemu_process(pid, instance_id):
                record["status"] = "running"
                return record

            instance_dir = os.path.dirname(record["disk_path"])
            disk_path = record["disk_path"]
            iso_path = record["iso_path"]
            vcpu = record["vcpu"]
            memory_mb = max(512, record["memory_bytes"] // (1024 * 1024))
            ssh_port = record.get("ssh_port")
            pid_path = record["pid_path"]
            qmp_path = record["qmp_path"]
            serial_path = record.get("serial_path", os.path.join(instance_dir, "serial.sock"))

            if not ssh_port or port_manager.is_port_in_use(ssh_port, "tcp"):
                ssh_port = port_manager.allocate_port(instance_id=instance_id)
                record["ssh_port"] = ssh_port

            qemu_bin = shutil.which("qemu-system-x86_64") or "qemu-system-x86_64"
            cmd = [
                qemu_bin,
                "-name", instance_id,
                "-smp", str(vcpu),
                "-m", str(memory_mb),
                "-drive", f"file={disk_path},format=qcow2,if=virtio",
                "-drive", f"file={iso_path},format=raw,if=virtio",
                "-netdev", f"user,id=net0,hostfwd=tcp:0.0.0.0:{ssh_port}-:22",
                "-device", "virtio-net-pci,netdev=net0",
                "-display", "none",
                "-pidfile", pid_path,
                "-chardev", f"socket,id=charserial0,path={serial_path},server=on,wait=off",
                "-serial", "chardev:charserial0",
                "-qmp", f"unix:{qmp_path},server,nowait",
                "-daemonize"
            ]

            if rescue_iso_path and os.path.exists(rescue_iso_path):
                cmd.extend(["-cdrom", rescue_iso_path, "-boot", "d"])

            if os.path.exists("/dev/kvm") and os.access("/dev/kvm", os.R_OK | os.W_OK):
                cmd.extend(["-enable-kvm", "-cpu", "host"])
            else:
                cmd.extend(["-cpu", "max"])

            res = subprocess.run(cmd, capture_output=True, text=True, timeout=45)
            if res.returncode != 0:
                raise RuntimeError(f"Failed to start VM: {res.stderr}")

            time.sleep(1.0)
            pid = None
            if os.path.exists(pid_path):
                try:
                    with open(pid_path, "r") as f:
                        pid = int(f.read().strip())
                except Exception:
                    pid = None

            record["pid"] = pid
            record["status"] = "running"
            self.instances[instance_id] = record
            self._save_state()
            return record

    def stop(self, instance_id: str, force: bool = False, timeout_seconds: int = 20) -> dict[str, Any]:
        with self.lock:
            self._load_state()
            if instance_id not in self.instances:
                raise KeyError(f"Instance {instance_id} not found")

            record = self.instances[instance_id]
            pid = record.get("pid")

            if pid and self._is_qemu_process(pid, instance_id):
                proc = psutil.Process(pid)
                if force:
                    proc.kill()
                    time.sleep(0.5)
                else:
                    qmp_path = record.get("qmp_path")
                    sent_acpi = False
                    if qmp_path and os.path.exists(qmp_path):
                        try:
                            with socket.socket(socket.AF_UNIX, socket.SOCK_STREAM) as s:
                                s.settimeout(2.0)
                                s.connect(qmp_path)
                                s.recv(1024)
                                s.sendall(b'{"execute": "qmp_capabilities"}\n')
                                s.recv(1024)
                                s.sendall(b'{"execute": "system_powerdown"}\n')
                                s.recv(1024)
                                sent_acpi = True
                        except Exception:
                            sent_acpi = False

                    if not sent_acpi:
                        proc.terminate()

                    try:
                        proc.wait(timeout=timeout_seconds)
                    except psutil.TimeoutExpired:
                        raise TimeoutError(f"Graceful shutdown timed out after {timeout_seconds}s. Force stop required.")

            record["status"] = "stopped"
            record["pid"] = None
            self.instances[instance_id] = record
            self._save_state()
            return record

    def resize(self, instance_id: str, new_vcpu: int, new_memory_bytes: int, new_disk_bytes: int) -> dict[str, Any]:
        insp = self.inspect(instance_id)
        if insp["status"] == "running":
            raise RuntimeError("Instance must be stopped before resizing resources")

        with self.lock:
            record = self.instances[instance_id]
            if new_disk_bytes < record["disk_bytes"]:
                raise ValueError("Disk shrinking is not supported")

            if new_disk_bytes > record["disk_bytes"]:
                storage_manager.resize_disk(record["disk_path"], new_disk_bytes)
                record["disk_bytes"] = new_disk_bytes

            record["vcpu"] = new_vcpu
            record["memory_bytes"] = new_memory_bytes
            self.instances[instance_id] = record
            self._save_state()
            return record

    def delete(self, instance_id: str) -> dict[str, Any]:
        with self.lock:
            self._load_state()
            if instance_id not in self.instances:
                return {"deleted": True, "instance_id": instance_id}

            record = self.instances[instance_id]
            pid = record.get("pid")
            if pid and self._is_qemu_process(pid, instance_id):
                try:
                    proc = psutil.Process(pid)
                    proc.kill()
                    proc.wait(timeout=5)
                except Exception:
                    pass

            if record.get("ssh_port"):
                port_manager.release_port(record["ssh_port"])

            storage_manager.delete_instance_storage(instance_id)
            del self.instances[instance_id]
            self._save_state()
            return {"deleted": True, "instance_id": instance_id}

    def metrics(self, instance_id: str) -> dict[str, Any]:
        insp = self.inspect(instance_id)
        if insp.get("status") != "running" or not insp.get("pid"):
            return {
                "instance_id": instance_id,
                "status": insp.get("status", "stopped"),
                "is_active": False,
                "cpu_percent": 0.0,
                "memory_used_bytes": 0,
                "memory_total_bytes": insp.get("memory_bytes", 0),
                "disk_total_bytes": insp.get("disk_bytes", 0),
                "quality": "offline"
            }

        try:
            proc = psutil.Process(insp["pid"])
            raw_cpu = proc.cpu_percent(interval=0.1)
            vcpu = insp.get("vcpu", 1) or 1
            normalized_cpu = round(raw_cpu / vcpu, 2)
            mem_info = proc.memory_info()
            return {
                "instance_id": instance_id,
                "status": "running",
                "is_active": True,
                "cpu_percent": normalized_cpu,
                "raw_cpu_percent": raw_cpu,
                "memory_used_bytes": mem_info.rss,
                "memory_total_bytes": insp.get("memory_bytes", 0),
                "disk_total_bytes": insp.get("disk_bytes", 0),
                "quality": "live",
                "timestamp": time.time()
            }
        except Exception:
            return {
                "instance_id": instance_id,
                "status": "unknown",
                "is_active": False,
                "cpu_percent": 0.0,
                "memory_used_bytes": 0,
                "memory_total_bytes": insp.get("memory_bytes", 0),
                "disk_total_bytes": insp.get("disk_bytes", 0),
                "quality": "error"
            }

    def get_ssh_fingerprint(self, instance_id: str) -> str:
        insp = self.inspect(instance_id)
        port = insp.get("ssh_port")
        if not port or insp.get("status") != "running":
            return "unknown"
        try:
            keyscan_bin = shutil.which("ssh-keyscan")
            if not keyscan_bin:
                return "unknown"
            res = subprocess.run([keyscan_bin, "-p", str(port), "-t", "ed25519,rsa", "127.0.0.1"], capture_output=True, text=True, timeout=5)
            lines = res.stdout.strip().splitlines()
            for line in lines:
                clean_l = line.strip()
                if clean_l and not clean_l.startswith(chr(35)):
                    parts = clean_l.split()
                    if len(parts) >= 3:
                        key_bytes = base64.b64decode(parts[2])
                        fp = hashlib.sha256(key_bytes).digest()
                        encoded_fp = base64.b64encode(fp).decode("utf-8").rstrip("=")
                        return f"SHA256:{encoded_fp}"
        except Exception:
            pass
        return "unknown"

    def snapshot_create(self, instance_id: str, name: str) -> None:
        insp = self.inspect(instance_id)
        if not insp.get("exists"):
            raise KeyError(f"Instance {instance_id} not found")
        disk_path = self.instances[instance_id]["disk_path"]
        storage_manager.snapshot_create(disk_path, name)

    def snapshot_revert(self, instance_id: str, name: str) -> None:
        insp = self.inspect(instance_id)
        if insp.get("status") == "running":
            raise RuntimeError("Instance must be stopped to revert snapshot")
        disk_path = self.instances[instance_id]["disk_path"]
        storage_manager.snapshot_revert(disk_path, name)

    def snapshot_delete(self, instance_id: str, name: str) -> None:
        insp = self.inspect(instance_id)
        if not insp.get("exists"):
            raise KeyError(f"Instance {instance_id} not found")
        disk_path = self.instances[instance_id]["disk_path"]
        storage_manager.snapshot_delete(disk_path, name)

    def backup_export(self, instance_id: str, target_backup_path: str) -> str:
        insp = self.inspect(instance_id)
        if insp.get("status") == "running":
            raise RuntimeError("Instance must be stopped for consistent backup export")
        disk_path = self.instances[instance_id]["disk_path"]
        return storage_manager.create_standalone_backup(disk_path, target_backup_path)

kvm_provider = KvmProvider()