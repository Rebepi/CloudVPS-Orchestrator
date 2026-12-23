import os
import platform
import shutil
from pathlib import Path
import psutil

GIB = 1024 * 1024 * 1024
MIB = 1024 * 1024

IGNORED_FSTYPES = {
    "tmpfs",
    "devtmpfs",
    "squashfs",
    "overlay",
    "proc",
    "sysfs",
    "cgroup",
    "cgroup2",
    "debugfs",
    "tracefs",
    "securityfs",
    "pstore",
    "mqueue",
    "hugetlbfs",
    "autofs",
    "fusectl",
    "configfs",
    "ramfs",
    "devpts",
    "nsfs",
    "efivarfs",
}

IGNORED_MOUNT_PREFIXES = (
    "/proc",
    "/sys",
    "/dev",
    "/run",
    "/snap",
    "/boot/efi",
    "/usr/lib/wsl",
    "/init",
)


def is_wsl() -> bool:
    if platform.system() != "Linux":
        return False
    release = platform.release().lower()
    return "microsoft" in release or "wsl" in release


def resolve_default_data_dir() -> Path:
    if platform.system() == "Linux":
        preferred = Path("/var/lib/vps")
        if preferred.exists() and os.access(preferred, os.W_OK):
            return preferred
        if os.geteuid() == 0 if hasattr(os, "geteuid") else False:
            return preferred
    project_root = Path(__file__).resolve().parents[3]
    return project_root / ".vps-data"


def classify_hardware_tier(logical_threads: int, total_memory_bytes: int) -> str:
    ram_gib = total_memory_bytes / GIB
    if logical_threads >= 24 and ram_gib >= 48:
        return "enterprise"
    if logical_threads >= 12 and ram_gib >= 24:
        return "workstation"
    if logical_threads >= 6 and ram_gib >= 12:
        return "standard"
    return "compact"


def compute_adaptive_budgets(
    physical_cores: int,
    logical_threads: int,
    total_memory_bytes: int,
    total_disk_bytes: int,
) -> dict:
    safe_threads = max(1, int(logical_threads or physical_cores or 2))
    safe_cores = max(1, int(physical_cores or max(1, safe_threads // 2)))
    safe_ram = max(1 * GIB, int(total_memory_bytes or 4 * GIB))
    safe_disk = max(10 * GIB, int(total_disk_bytes or 50 * GIB))

    if safe_threads <= 2:
        host_reserved_cpu = 1 if safe_threads == 2 else 0
    else:
        host_reserved_cpu = max(1, min(safe_threads - 2, round(safe_threads * 0.25)))

    pool_total_vcpu = max(1, safe_threads - host_reserved_cpu)
    host_reserved_cores = max(1, round(safe_cores * (host_reserved_cpu / safe_threads)))

    ram_gib = safe_ram / GIB
    if ram_gib <= 6:
        host_reserved_ram = int(safe_ram * 0.30)
        safety_margin_ram = 256 * MIB
        vm_overhead = 128 * MIB
    elif ram_gib <= 16:
        host_reserved_ram = max(2 * GIB, int(safe_ram * 0.25))
        safety_margin_ram = 512 * MIB
        vm_overhead = 192 * MIB
    elif ram_gib <= 32:
        host_reserved_ram = max(4 * GIB, int(safe_ram * 0.22))
        safety_margin_ram = 1 * GIB
        vm_overhead = 256 * MIB
    else:
        host_reserved_ram = min(16 * GIB, max(6 * GIB, int(safe_ram * 0.20)))
        safety_margin_ram = min(4 * GIB, max(2 * GIB, int(safe_ram * 0.06)))
        vm_overhead = 256 * MIB

    if host_reserved_ram + safety_margin_ram >= safe_ram:
        host_reserved_ram = int(safe_ram * 0.35)
        safety_margin_ram = int(safe_ram * 0.10)

    pool_total_ram = max(0, safe_ram - host_reserved_ram - safety_margin_ram)

    disk_safety_margin = max(2 * GIB, min(50 * GIB, int(safe_disk * 0.10)))
    disk_host_reserved = max(2 * GIB, min(40 * GIB, int(safe_disk * 0.08)))
    if disk_safety_margin + disk_host_reserved >= safe_disk:
        disk_safety_margin = int(safe_disk * 0.10)
        disk_host_reserved = int(safe_disk * 0.10)

    return {
        "hardware_tier": classify_hardware_tier(safe_threads, safe_ram),
        "physical_cores": safe_cores,
        "logical_threads": safe_threads,
        "host_reserved_cpu": host_reserved_cpu,
        "host_reserved_cores": host_reserved_cores,
        "pool_total_vcpu": pool_total_vcpu,
        "total_memory_bytes": safe_ram,
        "host_reserved_memory_bytes": host_reserved_ram,
        "safety_margin_memory_bytes": safety_margin_ram,
        "vm_overhead_memory_bytes": vm_overhead,
        "pool_total_memory_bytes": pool_total_ram,
        "disk_host_reserved_bytes": disk_host_reserved,
        "disk_safety_margin_bytes": disk_safety_margin,
    }


def _format_disk_label(mountpoint: str, device: str, fstype: str) -> str:
    sys_name = platform.system()
    if sys_name == "Windows":
        drive = mountpoint.rstrip("\\")
        return f"Unidad {drive} ({fstype or 'NTFS'})"
    if mountpoint.startswith("/mnt/") and len(mountpoint) == 6:
        letter = mountpoint[-1].upper()
        return f"Disco {letter}: ({fstype or 'drvfs'})"
    if mountpoint == "/":
        return f"Raiz del Sistema ({device or '/'})"
    clean = os.path.basename(mountpoint.rstrip("/")) or mountpoint
    return f"Volumen {clean} ({mountpoint})"


def detect_disks(extra_paths: list[str] | None = None) -> list[dict]:
    disks = []
    seen_devices = set()
    seen_paths = set()

    candidates: list[tuple[str, str, str]] = []
    try:
        for part in psutil.disk_partitions(all=False):
            fstype = (part.fstype or "").lower()
            mp = part.mountpoint
            if not mp or fstype in IGNORED_FSTYPES:
                continue
            if any(mp.startswith(prefix) for prefix in IGNORED_MOUNT_PREFIXES):
                continue
            if "cdrom" in (part.opts or "").lower():
                continue
            candidates.append((mp, part.device or "", part.fstype or ""))
    except Exception:
        pass

    if extra_paths:
        for p in extra_paths:
            if p and os.path.exists(p):
                candidates.append((p, "", ""))

    if not candidates:
        fallback = "C:\\" if platform.system() == "Windows" else "/"
        candidates.append((fallback, "", ""))

    for path, device, fstype in candidates:
        if path in seen_paths or not os.path.exists(path):
            continue
        try:
            stat = os.stat(path)
            dev_key = stat.st_dev
            if dev_key in seen_devices:
                continue
            usage = shutil.disk_usage(path)
            if usage.total < 512 * MIB:
                continue
            seen_devices.add(dev_key)
            seen_paths.add(path)
            disks.append(
                {
                    "name": _format_disk_label(path, device, fstype),
                    "path": path,
                    "device": device,
                    "fstype": fstype,
                    "device_id": str(stat.st_dev),
                    "total_bytes": usage.total,
                    "used_bytes": usage.used,
                    "free_bytes": usage.free,
                    "usage_percent": round((usage.used / usage.total) * 100, 2) if usage.total > 0 else 0.0,
                }
            )
        except Exception:
            continue

    disks.sort(key=lambda d: d["total_bytes"], reverse=True)
    return disks


def recommend_wslconfig(
    logical_threads: int,
    host_memory_bytes: int,
    mode: str = "auto",
    processors: int | None = None,
    memory_gib: int | None = None,
    swap_gib: int | None = None,
    nested_virtualization: bool = True,
) -> dict:
    safe_threads = max(2, int(logical_threads or 4))
    ram_gib = max(4, int(round((host_memory_bytes or 8 * GIB) / GIB)))

    auto_processors = (
        max(2, min(safe_threads - 2, round(safe_threads * 0.65))) if safe_threads > 2 else 2
    )
    auto_memory_gib = (
        max(2, min(ram_gib - 4, round(ram_gib * 0.62))) if ram_gib > 6 else max(2, ram_gib // 2)
    )
    auto_swap_gib = max(2, min(8, round(auto_memory_gib * 0.15)))

    max_safe_processors = max(1, safe_threads - 1) if safe_threads > 2 else safe_threads
    max_safe_memory_gib = max(2, ram_gib - 2)

    normalized_mode = (mode or "auto").strip().lower()
    use_manual = normalized_mode == "manual" or any(
        v is not None for v in (processors, memory_gib, swap_gib)
    )

    warnings: list[str] = []
    if use_manual:
        chosen_processors = auto_processors if processors is None else int(processors)
        if chosen_processors < 1:
            raise ValueError("processors must be at least 1")
        if chosen_processors > safe_threads:
            raise ValueError(
                f"Requested processors ({chosen_processors}) exceeds host logical threads ({safe_threads})"
            )
        if chosen_processors > max_safe_processors:
            warnings.append(
                f"Asignar {chosen_processors} de {safe_threads} hilos deja poco margen al sistema operativo anfitrion."
            )

        chosen_memory_gib = auto_memory_gib if memory_gib is None else int(memory_gib)
        if chosen_memory_gib < 1:
            raise ValueError("memory_gib must be at least 1")
        if chosen_memory_gib >= ram_gib:
            raise ValueError(
                f"Requested memory ({chosen_memory_gib} GB) must be lower than total host RAM ({ram_gib} GB)"
            )
        if chosen_memory_gib > max_safe_memory_gib:
            warnings.append(
                f"Asignar {chosen_memory_gib} GB de {ram_gib} GB deja menos de 2 GB libres para el sistema anfitrion."
            )

        chosen_swap_gib = (
            max(1, min(8, round(chosen_memory_gib * 0.15))) if swap_gib is None else int(swap_gib)
        )
        if chosen_swap_gib < 0 or chosen_swap_gib > 64:
            raise ValueError("swap_gib must be between 0 and 64")
        effective_mode = "manual"
    else:
        chosen_processors = auto_processors
        chosen_memory_gib = auto_memory_gib
        chosen_swap_gib = auto_swap_gib
        effective_mode = "auto"

    nested_str = "true" if nested_virtualization else "false"
    content = (
        "[wsl2]\n"
        f"processors={chosen_processors}\n"
        f"memory={chosen_memory_gib}GB\n"
        f"nestedVirtualization={nested_str}\n"
        f"swap={chosen_swap_gib}GB\n"
    )
    return {
        "mode": effective_mode,
        "processors": chosen_processors,
        "memory_gib": chosen_memory_gib,
        "swap_gib": chosen_swap_gib,
        "nested_virtualization": bool(nested_virtualization),
        "host_limits": {
            "total_threads": safe_threads,
            "recommended_max_processors": max_safe_processors,
            "total_memory_gib": ram_gib,
            "recommended_max_memory_gib": max_safe_memory_gib,
        },
        "warnings": warnings,
        "content": content,
    }