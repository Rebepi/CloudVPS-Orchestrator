from sqlalchemy.orm import Session
from ..models.entities import Node, StoragePool, Instance, ResourceReservation, Operation
from ...agent.inventory.profile import compute_adaptive_budgets, classify_hardware_tier

GIB = 1024 * 1024 * 1024
MIB = 1024 * 1024


class CapacityService:
    def get_node_capacity(
        self,
        db: Session,
        node_id: int,
        storage_pool_id: int | None = None,
        exclude_instance_id: int | None = None,
    ) -> dict:
        node = db.query(Node).filter(Node.id == node_id).first()
        if not node:
            raise ValueError(f"Node {node_id} not found")

        q = db.query(Instance).filter(
            Instance.node_id == node_id,
            Instance.status.notin_(["deleted", "error", "host_reserved"]),
            Instance.is_protected == False,
        )
        if exclude_instance_id:
            q = q.filter(Instance.id != exclude_instance_id)
        active_instances = q.all()
        active_instance_ids = {i.id for i in active_instances}

        running_instances = [
            i
            for i in active_instances
            if i.status in ("running", "starting", "stopping", "rebooting", "migrating")
        ]

        res_q = (
            db.query(ResourceReservation)
            .join(Instance, Instance.id == ResourceReservation.instance_id)
            .filter(
                ResourceReservation.node_id == node_id,
                ResourceReservation.state == "pending",
                Instance.is_protected == False,
            )
        )
        if exclude_instance_id:
            res_q = res_q.filter(ResourceReservation.instance_id != exclude_instance_id)

        pending_reservations = []
        for r in res_q.all():
            if r.instance_id not in active_instance_ids:
                pending_reservations.append(r)
            else:
                op = (
                    db.query(Operation).filter(Operation.id == r.operation_id).first()
                    if r.operation_id
                    else None
                )
                if op and op.type == "resize_instance":
                    pending_reservations.append(r)

        pools = db.query(StoragePool).filter(StoragePool.node_id == node_id).all()
        target_pool = None
        if storage_pool_id:
            target_pool = next((p for p in pools if p.id == storage_pool_id), None)
        if not target_pool and pools:
            target_pool = pools[0]

        cpu_usage_pct = 0.0
        ram_used_bytes = 0
        ram_usage_pct = 0.0
        disks_info = []
        disk_used_bytes = 0
        disk_usage_pct = 0.0
        live_pool_free = None
        live_pool_used = None
        provider_mode = "kvm"

        if getattr(node, "agent_url", None):
            try:
                import httpx
                from ..config import settings

                with httpx.Client(timeout=2.5) as client:
                    resp = client.get(
                        f"{node.agent_url}/inventory",
                        headers={"X-Agent-Token": settings.agent_token},
                    )
                    if resp.status_code == 200:
                        inv = resp.json()
                        cpu_data = inv.get("cpu", {})
                        mem_data = inv.get("memory", {})
                        virt_data = inv.get("virtualization", {})
                        provider_mode = virt_data.get("provider_mode", "kvm")

                        live_cores = cpu_data.get("physical_cores")
                        live_threads = cpu_data.get("logical_threads")
                        live_total_ram = mem_data.get("total_bytes")

                        hardware_changed = False
                        if live_cores and live_cores != node.total_cpu_cores:
                            node.total_cpu_cores = live_cores
                            hardware_changed = True
                        if live_threads and live_threads != node.total_cpu_threads:
                            node.total_cpu_threads = live_threads
                            hardware_changed = True
                        if live_total_ram and live_total_ram != node.total_memory_bytes:
                            node.total_memory_bytes = live_total_ram
                            hardware_changed = True

                        disks_info = inv.get("disks", [])
                        primary_disk_total = (
                            disks_info[0].get("total_bytes", 100 * GIB)
                            if disks_info
                            else (target_pool.total_bytes if target_pool else 100 * GIB)
                        )

                        if hardware_changed:
                            budgets = compute_adaptive_budgets(
                                physical_cores=node.total_cpu_cores or 2,
                                logical_threads=node.total_cpu_threads or 4,
                                total_memory_bytes=node.total_memory_bytes or 8 * GIB,
                                total_disk_bytes=primary_disk_total,
                            )
                            node.host_reserved_cpu = budgets["host_reserved_cpu"]
                            node.host_reserved_memory_bytes = budgets["host_reserved_memory_bytes"]
                            node.safety_margin_memory_bytes = budgets["safety_margin_memory_bytes"]
                            node.vm_overhead_memory_bytes = budgets["vm_overhead_memory_bytes"]

                        cpu_usage_pct = cpu_data.get("usage_percent", 0.0)
                        ram_used_bytes = mem_data.get("used_bytes", 0)
                        ram_usage_pct = mem_data.get("usage_percent", 0.0)

                        if target_pool and disks_info:
                            matching_disk = next(
                                (d for d in disks_info if d.get("path") == target_pool.path),
                                disks_info[0],
                            )
                            live_pool_total = matching_disk.get("total_bytes", 0)
                            live_pool_free = matching_disk.get("free_bytes", 0)
                            live_pool_used = matching_disk.get("used_bytes", 0)
                            if live_pool_total and live_pool_total != target_pool.total_bytes:
                                target_pool.total_bytes = live_pool_total
                                budgets_d = compute_adaptive_budgets(
                                    physical_cores=node.total_cpu_cores or 2,
                                    logical_threads=node.total_cpu_threads or 4,
                                    total_memory_bytes=node.total_memory_bytes or 8 * GIB,
                                    total_disk_bytes=live_pool_total,
                                )
                                target_pool.safety_margin_bytes = budgets_d["disk_safety_margin_bytes"]
                                target_pool.host_reserved_bytes = budgets_d["disk_host_reserved_bytes"]
                            disk_used_bytes = live_pool_used
                            disk_usage_pct = matching_disk.get("usage_percent", 0.0)

                        db.flush()
            except Exception:
                pass

        total_reserved_vcpu = sum(i.vcpu for i in active_instances) + sum(
            r.vcpu for r in pending_reservations
        )
        total_reserved_ram = sum(i.memory_bytes for i in active_instances) + sum(
            r.memory_bytes for r in pending_reservations
        )

        total_cores = max(1, int(node.total_cpu_cores or 2))
        total_threads = max(total_cores, int(node.total_cpu_threads or total_cores))
        host_reserved_cpu = max(0, min(total_threads - 1, int(node.host_reserved_cpu or 0)))
        pool_total_vcpu = max(0, total_threads - host_reserved_cpu)
        available_vcpu = max(0, pool_total_vcpu - total_reserved_vcpu)
        host_reserved_cores = (
            max(1, round(total_cores * (host_reserved_cpu / total_threads)))
            if host_reserved_cpu > 0
            else 0
        )

        total_ram = max(1 * GIB, int(node.total_memory_bytes or 8 * GIB))
        host_reserved_ram = max(0, int(node.host_reserved_memory_bytes or 0))
        safety_margin_ram = max(0, int(node.safety_margin_memory_bytes or 0))
        vm_overhead = int(node.vm_overhead_memory_bytes or 256 * MIB)
        host_overhead_vms = len(active_instances) * vm_overhead
        pool_real_ram_bytes = max(0, total_ram - host_reserved_ram - safety_margin_ram)
        available_ram = max(0, pool_real_ram_bytes - host_overhead_vms - total_reserved_ram)

        total_pool_bytes = 0
        pool_name = "None"
        pool_reserved_disk = 0
        available_disk = 0
        safety_margin_disk = 0
        host_disk_consumption = 0

        if target_pool:
            total_pool_bytes = int(target_pool.total_bytes or 0)
            pool_name = target_pool.name
            pool_instances = [i for i in active_instances if i.storage_pool_id == target_pool.id]
            pool_pending_disk = sum(
                r.disk_bytes for r in pending_reservations if r.storage_pool_id == target_pool.id
            )
            pool_reserved_disk = sum(i.disk_bytes for i in pool_instances) + pool_pending_disk

            default_disk_margin = max(2 * GIB, min(50 * GIB, int(total_pool_bytes * 0.10)))
            safety_margin_disk = (
                int(target_pool.safety_margin_bytes)
                if target_pool.safety_margin_bytes is not None
                else default_disk_margin
            )
            host_reserved_disk = int(target_pool.host_reserved_bytes or 0)

            if live_pool_free is not None and live_pool_used is not None:
                host_disk_consumption = live_pool_used + safety_margin_disk
                available_disk = max(0, live_pool_free - safety_margin_disk - pool_reserved_disk)
            else:
                host_disk_consumption = host_reserved_disk + safety_margin_disk
                available_disk = max(0, total_pool_bytes - host_disk_consumption - pool_reserved_disk)

        return {
            "node_id": node.id,
            "node_name": node.name,
            "status": node.status,
            "is_maintenance": node.is_maintenance,
            "hardware_tier": classify_hardware_tier(total_threads, total_ram),
            "provider_mode": provider_mode,
            "cpu": {
                "physical_cores": total_cores,
                "logical_threads": total_threads,
                "host_reserved_cores": host_reserved_cores,
                "host_reserved_threads": host_reserved_cpu,
                "pool_total_vcpu": pool_total_vcpu,
                "other_reserved_vcpu": total_reserved_vcpu,
                "vm_count": len(running_instances),
                "total_reserved_vcpu": total_reserved_vcpu + host_reserved_cpu,
                "available_vcpu": available_vcpu,
                "usage_percent": cpu_usage_pct,
            },
            "memory": {
                "total_bytes": total_ram,
                "host_reserved_bytes": host_reserved_ram,
                "safety_margin_bytes": safety_margin_ram,
                "pool_total_bytes": pool_real_ram_bytes,
                "vm_overhead_bytes": host_overhead_vms,
                "other_reserved_bytes": total_reserved_ram,
                "total_reserved_bytes": total_reserved_ram + host_reserved_ram + safety_margin_ram + host_overhead_vms,
                "available_bytes": available_ram,
                "used_bytes": ram_used_bytes,
                "usage_percent": ram_usage_pct,
            },
            "disk": {
                "pool_id": target_pool.id if target_pool else None,
                "pool_name": pool_name,
                "total_bytes": total_pool_bytes,
                "host_reserved_bytes": host_disk_consumption,
                "safety_margin_bytes": safety_margin_disk,
                "other_reserved_bytes": pool_reserved_disk,
                "total_reserved_bytes": host_disk_consumption + pool_reserved_disk,
                "available_bytes": available_disk,
                "used_bytes": disk_used_bytes,
                "usage_percent": disk_usage_pct,
                "disks": disks_info,
            },
        }

    def quote(
        self,
        db: Session,
        node_id: int,
        vcpu: int,
        memory_bytes: int,
        disk_bytes: int,
        storage_pool_id: int | None = None,
        exclude_instance_id: int | None = None,
    ) -> dict:
        cap = self.get_node_capacity(
            db, node_id, storage_pool_id, exclude_instance_id=exclude_instance_id
        )
        reasons = []

        if cap.get("is_maintenance"):
            reasons.append("Hypervisor node is currently in maintenance mode")

        fits_cpu = cap["cpu"]["available_vcpu"] >= vcpu
        if not fits_cpu:
            reasons.append(
                f"Requested {vcpu} vCPU exceeds available {cap['cpu']['available_vcpu']} vCPU"
            )

        node = db.query(Node).filter(Node.id == node_id).first()
        vm_overhead = (
            int(node.vm_overhead_memory_bytes)
            if (node and node.vm_overhead_memory_bytes)
            else (256 * MIB)
        )
        required_ram = memory_bytes + vm_overhead
        fits_ram = cap["memory"]["available_bytes"] >= required_ram
        if not fits_ram:
            req_gib = round(required_ram / GIB, 2)
            avail_gib = round(cap["memory"]["available_bytes"] / GIB, 2)
            reasons.append(
                f"Requested {req_gib} GiB RAM (including VM overhead) exceeds available {avail_gib} GiB"
            )

        fits_disk = cap["disk"]["available_bytes"] >= disk_bytes
        if not fits_disk:
            req_gib = round(disk_bytes / GIB, 2)
            avail_gib = round(cap["disk"]["available_bytes"] / GIB, 2)
            reasons.append(f"Requested {req_gib} GiB disk exceeds available {avail_gib} GiB")

        return {
            "fits": (not reasons) and fits_cpu and fits_ram and fits_disk,
            "reasons": reasons,
            "requested": {
                "vcpu": vcpu,
                "memory_bytes": memory_bytes,
                "disk_bytes": disk_bytes,
                "overhead_bytes": vm_overhead,
            },
            "available_after": {
                "vcpu": max(0, cap["cpu"]["available_vcpu"] - vcpu),
                "memory_bytes": max(0, cap["memory"]["available_bytes"] - required_ram),
                "disk_bytes": max(0, cap["disk"]["available_bytes"] - disk_bytes),
            },
            "breakdown": cap,
        }

    def reserve_capacity_locked(
        self,
        db: Session,
        node_id: int,
        storage_pool_id: int,
        instance_id: int,
        operation_id: int | None,
        vcpu: int,
        memory_bytes: int,
        disk_bytes: int,
    ) -> ResourceReservation:
        node = db.query(Node).filter(Node.id == node_id).with_for_update().first()
        pool = db.query(StoragePool).filter(StoragePool.id == storage_pool_id).with_for_update().first()

        if not node or not pool:
            raise ValueError("Node or storage pool not found")

        quote_res = self.quote(
            db,
            node_id,
            vcpu,
            memory_bytes,
            disk_bytes,
            storage_pool_id,
            exclude_instance_id=instance_id,
        )
        if not quote_res["fits"]:
            raise ValueError(f"Capacity exceeded: {', '.join(quote_res['reasons'])}")

        reservation = ResourceReservation(
            instance_id=instance_id,
            operation_id=operation_id,
            node_id=node_id,
            storage_pool_id=storage_pool_id,
            vcpu=vcpu,
            memory_bytes=memory_bytes,
            disk_bytes=disk_bytes,
            state="pending",
        )
        db.add(reservation)
        db.flush()
        return reservation


capacity_service = CapacityService()