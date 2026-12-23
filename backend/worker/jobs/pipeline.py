import datetime
import time
import httpx
from sqlalchemy.orm import Session
from ...agent.config import settings as agent_settings
from ...api.config import settings
from ...api.models.entities import (
    Operation, Instance, SshKey, Image, Node, StoragePool, ResourceReservation, Backup, Snapshot, utcnow
)

class ProvisioningPipeline:
    def __init__(self, agent_url: str = settings.agent_url, agent_token: str = settings.agent_token):
        self.agent_url = agent_url
        self.agent_token = agent_token

    def _heartbeat(self, db: Session, operation: Operation, progress: int, step: str) -> None:
        operation.progress = progress
        operation.current_step = step
        operation.worker_heartbeat = utcnow()
        db.commit()

    def execute_create(self, db: Session, operation: Operation) -> None:
        instance = db.query(Instance).filter(Instance.id == operation.instance_id).first()
        if not instance:
            operation.state = "failed"
            operation.error_message = "Instance record not found"
            db.commit()
            return

        operation.state = "running"
        self._heartbeat(db, operation, 10, "Preparing hypervisor resources and cloud-init")

        public_key_str = instance.ssh_public_key
        if not public_key_str and instance.ssh_key_id:
            key_rec = db.query(SshKey).filter(SshKey.id == instance.ssh_key_id).first()
            if key_rec:
                public_key_str = key_rec.public_key

        if not public_key_str:
            operation.state = "failed"
            operation.error_message = "No valid SSH public key provided for provisioning"
            instance.status = "error"
            db.commit()
            return

        image = db.query(Image).filter(Image.id == instance.image_id).first()
        base_image_path = image.file_path if image else f"{agent_settings.images_dir}/debian-12-genericcloud-amd64.qcow2"

        node = db.query(Node).filter(Node.id == instance.node_id).first()
        agent_url = node.agent_url if node else self.agent_url

        pool_dir = None
        if instance.storage_pool_id:
            sp = db.query(StoragePool).filter(StoragePool.id == instance.storage_pool_id).first()
            if sp:
                pool_dir = sp.path

        agent_payload = {
            "id": instance.uuid,
            "name": instance.name,
            "vcpu": instance.vcpu,
            "memory_bytes": instance.memory_bytes,
            "disk_bytes": instance.disk_bytes,
            "ssh_user": instance.ssh_user or "vpsuser",
            "ssh_public_key": public_key_str,
            "base_image_path": base_image_path,
            "pool_dir": pool_dir,
            "ssh_port": instance.ssh_port,
            "is_dedicated_cpu": instance.is_dedicated_cpu
        }

        created_vm = False
        try:
            self._heartbeat(db, operation, 30, "Creating virtual disk and launching QEMU process")

            with httpx.Client(timeout=45.0) as client:
                resp = client.post(
                    f"{agent_url}/instances",
                    headers={"X-Agent-Token": self.agent_token},
                    json=agent_payload
                )
                if resp.status_code != 200:
                    raise RuntimeError(f"Agent failed to create instance: {resp.text}")
                vm_data = resp.json()
                created_vm = True

            instance.ssh_port = vm_data.get("ssh_port")
            instance.ip_address = "127.0.0.1"

            self._heartbeat(db, operation, 60, "Awaiting guest initialization and hypervisor running status")

            ready = False
            for _ in range(30):
                time.sleep(1.5)
                self._heartbeat(db, operation, operation.progress, "Awaiting hypervisor running status")
                try:
                    with httpx.Client(timeout=5.0) as client:
                        insp_resp = client.get(
                            f"{agent_url}/instances/{instance.uuid}",
                            headers={"X-Agent-Token": self.agent_token}
                        )
                        if insp_resp.status_code == 200:
                            insp_data = insp_resp.json()
                            if insp_data.get("status") == "running":
                                ready = True
                                break
                except Exception:
                    pass

            if not ready:
                raise TimeoutError("VM hypervisor process failed to reach running status within timeout")

            self._heartbeat(db, operation, 85, "Capturing authentic SSH host fingerprint")

            try:
                with httpx.Client(timeout=10.0) as client:
                    fp_resp = client.get(
                        f"{agent_url}/instances/{instance.uuid}/ssh-fingerprint",
                        headers={"X-Agent-Token": self.agent_token}
                    )
                    if fp_resp.status_code == 200:
                        instance.host_fingerprint = fp_resp.json().get("fingerprint")
            except Exception:
                instance.host_fingerprint = "unknown"

            instance.status = "running"
            instance.desired_status = "running"

            db.query(ResourceReservation).filter(
                ResourceReservation.instance_id == instance.id,
                ResourceReservation.state == "pending"
            ).update({"state": "committed"})

            self._heartbeat(db, operation, 100, "Completed successfully")
            operation.state = "succeeded"
            db.commit()

        except Exception as e:
            operation.state = "compensating"
            operation.current_step = f"Triggering reverse compensation: {str(e)}"
            operation.error_message = str(e)
            db.commit()

            if created_vm:
                try:
                    with httpx.Client(timeout=15.0) as client:
                        client.delete(
                            f"{agent_url}/instances/{instance.uuid}",
                            headers={"X-Agent-Token": self.agent_token}
                        )
                except Exception:
                    pass

            db.query(ResourceReservation).filter(
                ResourceReservation.instance_id == instance.id
            ).update({"state": "released"})

            instance.status = "error"
            operation.state = "failed"
            operation.current_step = f"Failed: {str(e)}"
            db.commit()

    def execute_delete(self, db: Session, operation: Operation) -> None:
        instance = db.query(Instance).filter(Instance.id == operation.instance_id).first()
        if not instance:
            operation.state = "succeeded"
            operation.current_step = "Instance already deleted"
            db.commit()
            return

        operation.state = "running"
        self._heartbeat(db, operation, 20, "Stopping VM and releasing physical storage")

        node = db.query(Node).filter(Node.id == instance.node_id).first()
        agent_url = node.agent_url if node else self.agent_url

        try:
            with httpx.Client(timeout=30.0) as client:
                resp = client.delete(
                    f"{agent_url}/instances/{instance.uuid}",
                    headers={"X-Agent-Token": self.agent_token}
                )
                if resp.status_code not in (200, 404):
                    raise RuntimeError(f"Agent failed to delete instance: {resp.text}")

            instance.status = "deleted"
            instance.desired_status = "stopped"

            db.query(ResourceReservation).filter(
                ResourceReservation.instance_id == instance.id
            ).update({"state": "released"})

            self._heartbeat(db, operation, 100, "Instance deleted and resources released")
            operation.state = "succeeded"
            db.commit()
        except Exception as e:
            operation.state = "failed"
            operation.error_message = str(e)
            operation.current_step = f"Delete failed: {str(e)}"
            db.commit()

    def execute_lifecycle_action(self, db: Session, operation: Operation) -> None:
        instance = db.query(Instance).filter(Instance.id == operation.instance_id).first()
        if not instance:
            operation.state = "failed"
            operation.error_message = "Instance not found"
            db.commit()
            return

        node = db.query(Node).filter(Node.id == instance.node_id).first()
        agent_url = node.agent_url if node else self.agent_url

        action_map = {
            "start_instance": "start",
            "stop_instance": "stop",
            "shutdown_instance": "shutdown",
            "reboot_instance": "reboot",
            "force_stop_instance": "force_stop"
        }
        agent_action = action_map.get(operation.type, "start")

        operation.state = "running"
        self._heartbeat(db, operation, 30, f"Dispatching {agent_action} to hypervisor")

        try:
            with httpx.Client(timeout=35.0) as client:
                resp = client.post(
                    f"{agent_url}/instances/{instance.uuid}/actions",
                    headers={"X-Agent-Token": self.agent_token},
                    json={"action": agent_action, "force": (agent_action == "force_stop")}
                )
                if resp.status_code != 200:
                    raise RuntimeError(f"Agent action failed: {resp.text}")

            if agent_action == "start":
                instance.status = "running"
                instance.desired_status = "running"
            elif agent_action in ("stop", "shutdown", "force_stop"):
                instance.status = "stopped"
                instance.desired_status = "stopped"
            elif agent_action == "reboot":
                instance.status = "running"
                instance.desired_status = "running"

            self._heartbeat(db, operation, 100, "Action completed")
            operation.state = "succeeded"
            db.commit()
        except Exception as e:
            operation.state = "failed"
            operation.error_message = str(e)
            operation.current_step = f"Failed: {str(e)}"
            db.commit()

    def execute_resize(self, db: Session, operation: Operation) -> None:
        instance = db.query(Instance).filter(Instance.id == operation.instance_id).first()
        if not instance:
            operation.state = "failed"
            operation.error_message = "Instance not found"
            db.commit()
            return

        node = db.query(Node).filter(Node.id == instance.node_id).first()
        agent_url = node.agent_url if node else self.agent_url
        details = operation.error_details or {}
        new_vcpu = details.get("new_vcpu", instance.vcpu)
        new_mem = details.get("new_memory_bytes", instance.memory_bytes)
        new_disk = details.get("new_disk_bytes", instance.disk_bytes)

        operation.state = "running"
        self._heartbeat(db, operation, 30, "Applying physical resource resize on hypervisor")

        try:
            with httpx.Client(timeout=45.0) as client:
                resp = client.post(
                    f"{agent_url}/instances/{instance.uuid}/actions",
                    headers={"X-Agent-Token": self.agent_token},
                    json={
                        "action": "resize",
                        "new_vcpu": new_vcpu,
                        "new_memory_bytes": new_mem,
                        "new_disk_bytes": new_disk
                    }
                )
                if resp.status_code != 200:
                    raise RuntimeError(f"Resize failed on agent: {resp.text}")

            instance.vcpu = new_vcpu
            instance.memory_bytes = new_mem
            instance.disk_bytes = new_disk

            db.query(ResourceReservation).filter(
                ResourceReservation.instance_id == instance.id,
                ResourceReservation.state == "pending"
            ).update({"state": "committed"})

            self._heartbeat(db, operation, 100, "Resize completed successfully")
            operation.state = "succeeded"
            db.commit()
        except Exception as e:
            db.query(ResourceReservation).filter(
                ResourceReservation.instance_id == instance.id,
                ResourceReservation.state == "pending"
            ).update({"state": "released"})

            operation.state = "failed"
            operation.error_message = str(e)
            operation.current_step = f"Resize failed: {str(e)}"
            db.commit()

    def execute_backup(self, db: Session, operation: Operation) -> None:
        instance = db.query(Instance).filter(Instance.id == operation.instance_id).first()
        if not instance:
            operation.state = "failed"
            operation.error_message = "Instance not found"
            db.commit()
            return

        node = db.query(Node).filter(Node.id == instance.node_id).first()
        agent_url = node.agent_url if node else self.agent_url

        operation.state = "running"
        self._heartbeat(db, operation, 20, "Exporting standalone disk backup copy")

        backup_dir = agent_settings.backups_dir
        backup_filename = f"{instance.uuid}-{int(time.time())}.qcow2"
        target_path = f"{backup_dir}/{backup_filename}"

        try:
            with httpx.Client(timeout=120.0) as client:
                resp = client.post(
                    f"{agent_url}/instances/{instance.uuid}/backup-export",
                    headers={"X-Agent-Token": self.agent_token},
                    json={"target_backup_path": target_path}
                )
                if resp.status_code != 200:
                    raise RuntimeError(f"Backup export failed: {resp.text}")

            backup_rec = Backup(
                instance_id=instance.id,
                name=f"backup-{instance.name}-{int(time.time())}",
                backup_path=target_path,
                size_bytes=instance.disk_bytes,
                status="completed",
                is_standalone=True
            )
            db.add(backup_rec)
            self._heartbeat(db, operation, 100, "Backup completed")
            operation.state = "succeeded"
            db.commit()
        except Exception as e:
            operation.state = "failed"
            operation.error_message = str(e)
            operation.current_step = f"Backup failed: {str(e)}"
            db.commit()

pipeline = ProvisioningPipeline()