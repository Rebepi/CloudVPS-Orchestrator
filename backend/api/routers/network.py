from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session
from ..models.base import get_db
from ..models.entities import Instance, PortForwarding, FirewallRule, Network, User
from ..security.auth import get_current_user, record_audit
from ..schemas.api_schemas import (
    PortForwardingCreateRequest, PortForwardingResponse,
    FirewallRuleCreateRequest, FirewallRuleResponse
)

router = APIRouter(prefix="/network", tags=["Network"])

def check_instance_access(instance_id: int, current_user: User, db: Session) -> Instance:
    inst = db.query(Instance).filter(Instance.id == instance_id).first()
    if not inst:
        raise HTTPException(status_code=404, detail="Instance not found")
    if current_user.role not in ("admin", "operator") and inst.owner_id != current_user.id:
        raise HTTPException(status_code=403, detail="Access denied to instance network settings")
    return inst

@router.get("/instances/{instance_id}/ports", response_model=list[PortForwardingResponse])
def list_instance_ports(instance_id: int, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    check_instance_access(instance_id, current_user, db)
    return db.query(PortForwarding).filter(PortForwarding.instance_id == instance_id, PortForwarding.is_active == True).all()

@router.post("/instances/{instance_id}/ports", response_model=PortForwardingResponse, status_code=status.HTTP_201_CREATED)
def create_port_forward(
    instance_id: int,
    req: PortForwardingCreateRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    inst = check_instance_access(instance_id, current_user, db)

    conflict = db.query(PortForwarding).filter(
        PortForwarding.node_id == inst.node_id,
        PortForwarding.protocol == req.protocol,
        PortForwarding.host_port == req.host_port,
        PortForwarding.is_active == True
    ).first()
    if conflict:
        raise HTTPException(status_code=409, detail=f"Port {req.host_port}/{req.protocol} is already allocated on this node")

    pf = PortForwarding(
        instance_id=inst.id,
        node_id=inst.node_id,
        protocol=req.protocol,
        host_port=req.host_port,
        guest_port=req.guest_port,
        guest_ip="10.0.2.15",
        is_active=True
    )
    db.add(pf)
    db.commit()
    db.refresh(pf)

    record_audit(db, current_user.id, "network.port_forward_create", "port_forwarding", str(pf.id), req.model_dump())
    return pf

@router.delete("/instances/{instance_id}/ports/{port_id}")
def delete_port_forward(instance_id: int, port_id: int, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    check_instance_access(instance_id, current_user, db)
    pf = db.query(PortForwarding).filter(PortForwarding.id == port_id, PortForwarding.instance_id == instance_id).first()
    if not pf:
        raise HTTPException(status_code=404, detail="Port forwarding rule not found")

    db.delete(pf)
    db.commit()
    record_audit(db, current_user.id, "network.port_forward_delete", "port_forwarding", str(port_id))
    return {"deleted": True, "id": port_id}

@router.get("/instances/{instance_id}/firewall", response_model=list[FirewallRuleResponse])
def list_firewall_rules(instance_id: int, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    check_instance_access(instance_id, current_user, db)
    return db.query(FirewallRule).filter(FirewallRule.instance_id == instance_id, FirewallRule.is_active == True).order_by(FirewallRule.priority.asc()).all()

@router.post("/instances/{instance_id}/firewall", response_model=FirewallRuleResponse, status_code=status.HTTP_201_CREATED)
def create_firewall_rule(
    instance_id: int,
    req: FirewallRuleCreateRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    inst = check_instance_access(instance_id, current_user, db)

    rule = FirewallRule(
        instance_id=inst.id,
        direction=req.direction,
        action=req.action,
        protocol=req.protocol,
        port_range=req.port_range,
        source_cidr=req.source_cidr,
        priority=req.priority,
        is_active=True
    )
    db.add(rule)
    db.commit()
    db.refresh(rule)

    record_audit(db, current_user.id, "network.firewall_rule_create", "firewall_rule", str(rule.id), req.model_dump())
    return rule

@router.delete("/instances/{instance_id}/firewall/{rule_id}")
def delete_firewall_rule(instance_id: int, rule_id: int, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    check_instance_access(instance_id, current_user, db)
    rule = db.query(FirewallRule).filter(FirewallRule.id == rule_id, FirewallRule.instance_id == instance_id).first()
    if not rule:
        raise HTTPException(status_code=404, detail="Firewall rule not found")

    db.delete(rule)
    db.commit()
    record_audit(db, current_user.id, "network.firewall_rule_delete", "firewall_rule", str(rule_id))
    return {"deleted": True, "id": rule_id}