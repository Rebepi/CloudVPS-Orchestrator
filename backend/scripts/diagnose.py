import json
import os
import platform
import shutil
import subprocess
import sys

from pathlib import Path

PROJECT_ROOT = Path(__file__).resolve().parents[2]
if str(PROJECT_ROOT) not in sys.path:
    sys.path.insert(0, str(PROJECT_ROOT))

from backend.agent.config import settings as agent_settings

def main():
    sys.stdout.write("=== Host Hypervisor & System Diagnostics ===\n")
    sys.stdout.write(f"OS: {platform.system()} {platform.release()}\n")
    sys.stdout.write(f"Architecture: {platform.machine()}\n")

    kvm_exists = os.path.exists("/dev/kvm")
    kvm_rw = os.access("/dev/kvm", os.R_OK | os.W_OK) if kvm_exists else False

    qemu_bin = shutil.which("qemu-system-x86_64")
    qemu_img_bin = shutil.which("qemu-img")
    cloud_init_bin = shutil.which("cloud-localds") or shutil.which("genisoimage") or shutil.which("mkisofs")

    storage_paths = [agent_settings.images_dir, agent_settings.pools_dir, agent_settings.instances_dir, agent_settings.backups_dir]
    storage_writable = True
    for p in storage_paths:
        if os.path.exists(p) and not os.access(p, os.W_OK):
            storage_writable = False

    checks = [
        {"name": "KVM Device Exists (/dev/kvm)", "ok": kvm_exists},
        {"name": "KVM Read/Write Permissions", "ok": kvm_rw},
        {"name": "QEMU System Binary (qemu-system-x86_64)", "ok": bool(qemu_bin)},
        {"name": "QEMU Disk Utility (qemu-img)", "ok": bool(qemu_img_bin)},
        {"name": "Cloud-Init Generator (cloud-localds/genisoimage)", "ok": bool(cloud_init_bin)},
        {"name": "Storage Directories Writable", "ok": storage_writable}
    ]

    all_passed = True
    for c in checks:
        status_text = "[ PASS ]" if c["ok"] else "[ FAIL ]"
        if not c["ok"]:
            all_passed = False
        sys.stdout.write(f"{status_text} {c['name']}\n")

    sys.stdout.write("--------------------------------------------\n")
    if all_passed:
        sys.stdout.write("System status: READY for VM provisioning.\n")
        sys.exit(0)
    else:
        sys.stdout.write("System status: NOT READY. Some virtualization requirements are missing.\n")
        sys.exit(1)

if __name__ == "__main__":
    main()