import httpx
from sqlalchemy.orm import Session
from ...api.config import settings
from ...api.models.entities import Instance, Node, Operation, utcnow

class ReconciliationScanner:
    def __init__(self, agent_url: str = settings.agent_url, agent_token: str = settings.agent_token):
        self.agent_url = agent_url
        self.agent_token = agent_token

    def reconcile(self, db: Session) -> dict:
        nodes = db.query(Node).all()
        reconciled = 0
        discrepancies = 0

        for node in nodes:
            node_url = node.agent_url or self.agent_url
            try:
                with httpx.Client(timeout=5.0) as client:
                    resp = client.get(
                        f"{node_url}/capabilities",
                        headers={"X-Agent-Token": self.agent_token}
                    )
                    if resp.status_code != 200:
                        node.status = "degraded"
                        continue
                    node.status = "online"
            except Exception:
                node.status = "unreachable"
                continue

            instances = db.query(Instance).filter(
                Instance.node_id == node.id,
                Instance.status.in_(["running", "stopped", "provisioning"])
            ).order_by(Instance.start_priority.asc()).all()

            for inst in instances:
                try:
                    with httpx.Client(timeout=4.0) as client:
                        insp = client.get(
                            f"{node_url}/instances/{inst.uuid}",
                            headers={"X-Agent-Token": self.agent_token}
                        )
                        if insp.status_code == 200:
                            data = insp.json()
                            observed_status = data.get("status")
                            if observed_status and observed_status != inst.status:
                                inst.status = observed_status
                                discrepancies += 1
                            if data.get("ssh_port") and data["ssh_port"] != inst.ssh_port:
                                inst.ssh_port = data["ssh_port"]
                            reconciled += 1
                        elif insp.status_code == 404:
                            if inst.status == "running":
                                inst.status = "stopped"
                                discrepancies += 1

                            if inst.auto_start and inst.desired_status == "running" and not node.is_maintenance:
                                existing_op = db.query(Operation).filter(
                                    Operation.instance_id == inst.id,
                                    Operation.state.in_(["queued", "running"])
                                ).first()
                                if not existing_op:
                                    auto_op = Operation(
                                        idempotency_key=f"autostart-{inst.uuid}-{int(utcnow().timestamp())}",
                                        instance_id=inst.id,
                                        user_id=inst.owner_id,
                                        type="start_instance",
                                        state="queued",
                                        progress=0,
                                        current_step="Triggered by node reconciliation autostart"
                                    )
                                    db.add(auto_op)
                except Exception:
                    pass

        db.commit()
        return {"reconciled_instances": reconciled, "discrepancies_corrected": discrepancies}

scanner = ReconciliationScanner()