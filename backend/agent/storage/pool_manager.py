import json
import os
import shutil
import subprocess
from ..config import settings

class StoragePoolManager:
    def __init__(self, pools_dir: str = settings.pools_dir, images_dir: str = settings.images_dir, instances_dir: str = settings.instances_dir, backups_dir: str = settings.backups_dir):
        self.pools_dir = os.path.realpath(pools_dir)
        self.images_dir = os.path.realpath(images_dir)
        self.instances_dir = os.path.realpath(instances_dir)
        self.backups_dir = os.path.realpath(backups_dir)
        os.makedirs(self.pools_dir, exist_ok=True)
        os.makedirs(self.images_dir, exist_ok=True)
        os.makedirs(self.instances_dir, exist_ok=True)
        os.makedirs(self.backups_dir, exist_ok=True)

    def validate_safe_path(self, target_path: str, allowed_dirs: list[str] | None = None) -> str:
        real_target = os.path.realpath(target_path)
        dirs = allowed_dirs or [self.instances_dir, self.pools_dir, self.images_dir]
        for ad in dirs:
            real_allowed = os.path.realpath(ad)
            if real_target == real_allowed or real_target.startswith(real_allowed + os.sep):
                return real_target
        raise PermissionError(f"Access denied: path {target_path} is outside allowed storage boundaries")

    def create_instance_disk(self, instance_id: str, base_image_path: str, size_bytes: int, pool_dir: str | None = None) -> str:
        target_base = pool_dir if (pool_dir and os.path.isdir(pool_dir) and not pool_dir.startswith("/mnt/")) else self.instances_dir
        instance_dir = os.path.join(target_base, instance_id)
        self.validate_safe_path(instance_dir, [self.instances_dir, self.pools_dir])
        os.makedirs(instance_dir, exist_ok=True)
        disk_path = os.path.join(instance_dir, "disk.qcow2")

        clean_base = self.validate_safe_path(base_image_path, [self.images_dir, self.pools_dir, "/var/lib/vps/images"])
        if not os.path.exists(clean_base):
            raise FileNotFoundError(f"Base image not found at {clean_base}")

        cmd = [
            "qemu-img", "create",
            "-f", "qcow2",
            "-F", "qcow2",
            "-b", clean_base,
            disk_path,
            str(size_bytes)
        ]
        res = subprocess.run(cmd, capture_output=True, text=True, timeout=60)
        if res.returncode != 0:
            raise RuntimeError(f"Failed to create qcow2 disk: {res.stderr}")

        return disk_path

    def resize_disk(self, disk_path: str, new_size_bytes: int) -> None:
        clean_path = self.validate_safe_path(disk_path)
        if not os.path.exists(clean_path):
            raise FileNotFoundError(f"Disk path {clean_path} does not exist")
        cmd = ["qemu-img", "resize", clean_path, str(new_size_bytes)]
        res = subprocess.run(cmd, capture_output=True, text=True, timeout=60)
        if res.returncode != 0:
            raise RuntimeError(f"Failed to resize disk: {res.stderr}")

    def inspect_disk(self, disk_path: str) -> dict:
        clean_path = self.validate_safe_path(disk_path)
        if not os.path.exists(clean_path):
            return {"exists": False}
        cmd = ["qemu-img", "info", "--output=json", clean_path]
        res = subprocess.run(cmd, capture_output=True, text=True, timeout=30)
        if res.returncode != 0:
            return {
                "exists": True,
                "file_size": os.path.getsize(clean_path)
            }
        try:
            return json.loads(res.stdout)
        except Exception:
            return {"exists": True, "file_size": os.path.getsize(clean_path)}

    def create_standalone_backup(self, source_disk_path: str, target_backup_path: str) -> str:
        clean_src = self.validate_safe_path(source_disk_path)
        clean_dst = self.validate_safe_path(target_backup_path, [self.backups_dir, self.instances_dir, self.pools_dir])
        os.makedirs(os.path.dirname(clean_dst), exist_ok=True)
        cmd = ["qemu-img", "convert", "-O", "qcow2", clean_src, clean_dst]
        res = subprocess.run(cmd, capture_output=True, text=True, timeout=300)
        if res.returncode != 0:
            raise RuntimeError(f"Failed to create standalone backup copy: {res.stderr}")
        return clean_dst

    def snapshot_create(self, disk_path: str, snapshot_name: str) -> None:
        clean_path = self.validate_safe_path(disk_path)
        cmd = ["qemu-img", "snapshot", "-c", snapshot_name, clean_path]
        res = subprocess.run(cmd, capture_output=True, text=True, timeout=60)
        if res.returncode != 0:
            raise RuntimeError(f"Failed to create snapshot {snapshot_name}: {res.stderr}")

    def snapshot_revert(self, disk_path: str, snapshot_name: str) -> None:
        clean_path = self.validate_safe_path(disk_path)
        cmd = ["qemu-img", "snapshot", "-a", snapshot_name, clean_path]
        res = subprocess.run(cmd, capture_output=True, text=True, timeout=60)
        if res.returncode != 0:
            raise RuntimeError(f"Failed to revert snapshot {snapshot_name}: {res.stderr}")

    def snapshot_delete(self, disk_path: str, snapshot_name: str) -> None:
        clean_path = self.validate_safe_path(disk_path)
        cmd = ["qemu-img", "snapshot", "-d", snapshot_name, clean_path]
        res = subprocess.run(cmd, capture_output=True, text=True, timeout=60)
        if res.returncode != 0:
            raise RuntimeError(f"Failed to delete snapshot {snapshot_name}: {res.stderr}")

    def create_volume(self, volume_uuid: str, size_bytes: int, pool_dir: str | None = None) -> str:
        target_dir = pool_dir if (pool_dir and os.path.isdir(pool_dir)) else self.pools_dir
        vol_path = os.path.join(target_dir, f"vol-{volume_uuid}.qcow2")
        self.validate_safe_path(vol_path, [self.pools_dir, self.instances_dir])
        cmd = ["qemu-img", "create", "-f", "qcow2", vol_path, str(size_bytes)]
        res = subprocess.run(cmd, capture_output=True, text=True, timeout=60)
        if res.returncode != 0:
            raise RuntimeError(f"Failed to create volume: {res.stderr}")
        return vol_path

    def delete_volume(self, volume_path: str) -> None:
        if os.path.exists(volume_path):
            clean_path = self.validate_safe_path(volume_path, [self.pools_dir, self.instances_dir])
            os.remove(clean_path)

    def delete_instance_storage(self, instance_id: str) -> None:
        instance_dir = self.validate_safe_path(os.path.join(self.instances_dir, instance_id), [self.instances_dir])
        if os.path.exists(instance_dir):
            shutil.rmtree(instance_dir, ignore_errors=True)
        pool_inst_dir = self.validate_safe_path(os.path.join(self.pools_dir, instance_id), [self.pools_dir])
        if os.path.exists(pool_inst_dir):
            shutil.rmtree(pool_inst_dir, ignore_errors=True)

storage_manager = StoragePoolManager()