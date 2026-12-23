import os
import platform
import shutil
import time
import psutil

from ..config import settings
from .profile import compute_adaptive_budgets, detect_disks, is_wsl, recommend_wslconfig


class SystemInventoryCollector:
    _wsl_mem_cache: tuple[int, int] | None = None
    _wsl_mem_cache_time: float = 0.0

    def get_cpu_info(self) -> dict:
        cpu_name = ""
        if os.path.exists("/proc/cpuinfo"):
            try:
                with open("/proc/cpuinfo", "r", encoding="utf-8") as fh:
                    for line in fh:
                        if "model name" in line:
                            cpu_name = line.split(":", 1)[1].strip()
                            break
            except Exception:
                pass

        if not cpu_name:
            cpu_name = platform.processor() or platform.machine() or "Generic CPU"

        physical_cores = psutil.cpu_count(logical=False) or 2
        logical_threads = psutil.cpu_count(logical=True) or physical_cores

        return {
            "model": cpu_name,
            "physical_cores": physical_cores,
            "logical_threads": logical_threads,
            "architecture": platform.machine() or "x86_64",
            "usage_percent": psutil.cpu_percent(interval=None),
        }

    def _get_wsl_host_memory(self) -> tuple[int, int] | None:
        if not is_wsl():
            return None

        now = time.time()
        if self._wsl_mem_cache and (now - self._wsl_mem_cache_time < 15.0):
            return self._wsl_mem_cache

        ps_path = "/mnt/c/Windows/System32/WindowsPowerShell/v1.0/powershell.exe"
        if not os.path.exists(ps_path):
            return None

        try:
            import json
            import subprocess

            cmd = [
                ps_path,
                "-NoProfile",
                "-NonInteractive",
                "-Command",
                "[ordered]@{ Total = (Get-CimInstance Win32_ComputerSystem).TotalPhysicalMemory; Free = (Get-CimInstance Win32_OperatingSystem).FreePhysicalMemory * 1024 } | ConvertTo-Json",
            ]
            out = subprocess.check_output(cmd, timeout=3.5).decode("utf-8")
            data = json.loads(out)
            total = int(data.get("Total", 0))
            free = int(data.get("Free", 0))
            if total > 0:
                self._wsl_mem_cache = (total, free)
                self._wsl_mem_cache_time = now
                return self._wsl_mem_cache
        except Exception:
            pass
        return self._wsl_mem_cache

    def get_memory_info(self) -> dict:
        vm = psutil.virtual_memory()
        total_bytes = vm.total
        available_bytes = vm.available
        used_bytes = vm.used
        free_bytes = vm.free

        cgroup_limit_file = "/sys/fs/cgroup/memory.max"
        if os.path.exists(cgroup_limit_file):
            try:
                with open(cgroup_limit_file, "r", encoding="utf-8") as fh:
                    content = fh.read().strip()
                    if content != "max":
                        limit_val = int(content)
                        if limit_val < total_bytes:
                            total_bytes = limit_val
                            used_bytes = min(used_bytes, total_bytes)
                            available_bytes = max(0, total_bytes - used_bytes)
                            free_bytes = available_bytes
            except Exception:
                pass

        host_mem = self._get_wsl_host_memory()
        host_total_bytes = host_mem[0] if host_mem else total_bytes

        swap = psutil.swap_memory()
        usage_pct = round((used_bytes / total_bytes) * 100, 2) if total_bytes > 0 else 0.0
        return {
            "total_bytes": total_bytes,
            "host_total_bytes": host_total_bytes,
            "available_bytes": available_bytes,
            "used_bytes": used_bytes,
            "free_bytes": free_bytes,
            "usage_percent": usage_pct,
            "swap_total_bytes": swap.total,
            "swap_used_bytes": swap.used,
            "measured_at": time.time(),
        }

    def get_disks_info(self, paths: list[str] | None = None) -> list[dict]:
        extra = list(paths) if paths else []
        for candidate in (settings.pools_dir, settings.instances_dir):
            if candidate and os.path.exists(candidate):
                extra.append(candidate)
        return detect_disks(extra_paths=extra)

    def check_virtualization(self) -> dict:
        kvm_exists = os.path.exists(settings.kvm_device)
        kvm_accessible = bool(kvm_exists and os.access(settings.kvm_device, os.R_OK | os.W_OK))

        nested_supported = False
        for p in (
            "/sys/module/kvm_amd/parameters/nested",
            "/sys/module/kvm_intel/parameters/nested",
        ):
            if os.path.exists(p):
                try:
                    with open(p, "r", encoding="utf-8") as fh:
                        nested_supported = fh.read().strip() in ("1", "Y", "y")
                        break
                except Exception:
                    pass

        qemu_path = shutil.which("qemu-system-x86_64")
        qemu_img_path = shutil.which("qemu-img")
        cloud_init_tool = (
            shutil.which("cloud-localds")
            or shutil.which("genisoimage")
            or shutil.which("mkisofs")
        )

        kvm_operational = bool(
            kvm_exists and kvm_accessible and qemu_path and qemu_img_path and cloud_init_tool
        )
        sim_mode = settings.simulation_mode.lower()
        simulation_active = (sim_mode == "true") or (sim_mode == "auto" and not kvm_operational)

        return {
            "hypervisor": "KVM/QEMU" if kvm_operational else "Simulated-Local",
            "provider_mode": "kvm" if (kvm_operational and sim_mode != "true") else "simulation",
            "kvm_present": kvm_exists,
            "kvm_accessible": kvm_accessible,
            "nested_virtualization": nested_supported,
            "qemu_installed": qemu_path is not None,
            "qemu_binary": qemu_path or "",
            "qemu_img_installed": qemu_img_path is not None,
            "qemu_img_binary": qemu_img_path or "",
            "cloud_init_installed": cloud_init_tool is not None,
            "cloud_init_binary": cloud_init_tool or "",
            "operational": kvm_operational or simulation_active,
            "kvm_operational": kvm_operational,
            "simulation_active": simulation_active,
        }

    def get_diagnostics(self) -> dict:
        virt = self.check_virtualization()
        checks = []

        if virt["kvm_present"] and virt["kvm_accessible"]:
            checks.append(
                {
                    "id": "kvm",
                    "name": f"Hipervisor {settings.kvm_device}",
                    "status": "ok",
                    "message": "Dispositivo KVM presente y accesible con permisos de lectura y escritura.",
                }
            )
        elif virt["simulation_active"]:
            checks.append(
                {
                    "id": "kvm",
                    "name": f"Hipervisor {settings.kvm_device}",
                    "status": "warning",
                    "message": "KVM nativo no detectado en este equipo; operando en modo simulacion portable.",
                    "fix_hint": "En Linux o WSL2 con virtualizacion anidada activa, KVM se habilita automaticamente.",
                }
            )
        elif virt["kvm_present"]:
            checks.append(
                {
                    "id": "kvm",
                    "name": f"Hipervisor {settings.kvm_device}",
                    "status": "error",
                    "message": "KVM existe pero sin permisos de lectura/escritura.",
                    "fix_hint": "Ejecuta: sudo chmod 666 /dev/kvm o agrega el usuario al grupo kvm.",
                }
            )
        else:
            checks.append(
                {
                    "id": "kvm",
                    "name": f"Hipervisor {settings.kvm_device}",
                    "status": "error",
                    "message": "KVM no disponible en este entorno.",
                    "fix_hint": "Habilita virtualizacion en BIOS/WSL2 o usa AGENT_SIMULATION_MODE=auto.",
                }
            )

        for check_id, label, present, binary, hint in [
            ("qemu", "Binario QEMU System", virt["qemu_installed"], virt["qemu_binary"], "sudo apt-get install -y qemu-system-x86"),
            ("qemu_img", "Binario QEMU-IMG", virt["qemu_img_installed"], virt["qemu_img_binary"], "sudo apt-get install -y qemu-utils"),
            ("cloud_init", "Generador Cloud-Init", virt["cloud_init_installed"], virt["cloud_init_binary"], "sudo apt-get install -y cloud-image-utils genisoimage"),
        ]:
            if present:
                checks.append(
                    {
                        "id": check_id,
                        "name": label,
                        "status": "ok",
                        "message": f"Instalado en {binary}",
                    }
                )
            else:
                checks.append(
                    {
                        "id": check_id,
                        "name": label,
                        "status": "warning" if virt["simulation_active"] else "error",
                        "message": f"{label} no encontrado en el PATH.",
                        "fix_hint": hint,
                    }
                )

        storage_dirs = [settings.images_dir, settings.pools_dir, settings.instances_dir]
        storage_ok = True
        for directory in storage_dirs:
            try:
                os.makedirs(directory, exist_ok=True)
                if not os.access(directory, os.W_OK):
                    storage_ok = False
            except Exception:
                storage_ok = False

        checks.append(
            {
                "id": "storage_dirs",
                "name": "Directorios de Almacenamiento",
                "status": "ok" if storage_ok else "error",
                "message": (
                    f"Rutas listas con permisos de escritura ({settings.pools_dir})."
                    if storage_ok
                    else f"Sin permisos de escritura en {settings.pools_dir}."
                ),
            }
        )

        operational = storage_ok and (virt["kvm_operational"] or virt["simulation_active"])
        return {
            "operational": operational,
            "provider_mode": virt["provider_mode"],
            "hypervisor": virt,
            "checks": checks,
            "timestamp": time.time(),
        }

    def collect(self) -> dict:
        cpu = self.get_cpu_info()
        memory = self.get_memory_info()
        disks = self.get_disks_info()
        primary_disk_bytes = disks[0]["total_bytes"] if disks else 50 * 1024 * 1024 * 1024
        adaptive = compute_adaptive_budgets(
            physical_cores=cpu["physical_cores"],
            logical_threads=cpu["logical_threads"],
            total_memory_bytes=memory["total_bytes"],
            total_disk_bytes=primary_disk_bytes,
        )
        return {
            "os": platform.system(),
            "os_release": platform.release(),
            "hostname": platform.node(),
            "is_wsl": is_wsl(),
            "cpu": cpu,
            "memory": memory,
            "disks": disks,
            "adaptive_profile": adaptive,
            "recommended_wslconfig": recommend_wslconfig(
                cpu["logical_threads"], memory["host_total_bytes"]
            ),
            "virtualization": self.check_virtualization(),
            "diagnostics": self.get_diagnostics(),
        }


collector = SystemInventoryCollector()