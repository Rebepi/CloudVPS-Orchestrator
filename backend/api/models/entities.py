import datetime
from sqlalchemy import (
    Column, Integer, BigInteger, String, Boolean, DateTime, ForeignKey, Text, JSON, Float,
    UniqueConstraint, CheckConstraint, Index
)
from sqlalchemy.orm import relationship
from .base import Base

def utcnow():
    return datetime.datetime.now(datetime.timezone.utc).replace(tzinfo=None)

class User(Base):
    __tablename__ = "users"

    id = Column(Integer, primary_key=True, index=True)
    email = Column(String(255), unique=True, index=True, nullable=False)
    hashed_password = Column(String(255), nullable=False)
    role = Column(String(50), nullable=False, default="customer")
    is_active = Column(Boolean, default=True)
    mfa_enabled = Column(Boolean, default=False)
    mfa_secret = Column(String(255), nullable=True)
    mfa_recovery_hashes = Column(JSON, nullable=True)
    failed_login_attempts = Column(Integer, default=0)
    locked_until = Column(DateTime, nullable=True)
    created_at = Column(DateTime, default=utcnow)
    updated_at = Column(DateTime, default=utcnow, onupdate=utcnow)

    sessions = relationship("Session", back_populates="user", cascade="all, delete-orphan")
    ssh_keys = relationship("SshKey", back_populates="user", cascade="all, delete-orphan")
    instances = relationship("Instance", back_populates="owner")
    quota = relationship("UserQuota", back_populates="user", uselist=False, cascade="all, delete-orphan")
    api_tokens = relationship("ApiToken", back_populates="user", cascade="all, delete-orphan")
    memberships = relationship("ProjectMembership", back_populates="user", cascade="all, delete-orphan")
    notifications = relationship("SystemNotification", back_populates="user", cascade="all, delete-orphan")

    __table_args__ = (
        CheckConstraint("role IN ('admin', 'operator', 'customer')", name="ck_user_role"),
    )

class Session(Base):
    __tablename__ = "sessions"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    token_hash = Column(String(64), unique=True, index=True, nullable=False)
    expires_at = Column(DateTime, nullable=False)
    revoked = Column(Boolean, default=False)
    ip_address = Column(String(50), nullable=True)
    user_agent = Column(String(255), nullable=True)
    created_at = Column(DateTime, default=utcnow)

    user = relationship("User", back_populates="sessions")

    __table_args__ = (
        Index("idx_session_lookup", "token_hash", "revoked"),
    )

class PasswordResetToken(Base):
    __tablename__ = "password_reset_tokens"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    token_hash = Column(String(64), unique=True, index=True, nullable=False)
    expires_at = Column(DateTime, nullable=False)
    used_at = Column(DateTime, nullable=True)
    created_at = Column(DateTime, default=utcnow)

class Invitation(Base):
    __tablename__ = "invitations"

    id = Column(Integer, primary_key=True, index=True)
    token_hash = Column(String(64), unique=True, index=True, nullable=False)
    email = Column(String(255), nullable=False)
    role = Column(String(50), default="customer")
    expires_at = Column(DateTime, nullable=False)
    used_at = Column(DateTime, nullable=True)
    created_by_id = Column(Integer, ForeignKey("users.id"), nullable=False)
    created_at = Column(DateTime, default=utcnow)

    __table_args__ = (
        CheckConstraint("role IN ('admin', 'operator', 'customer')", name="ck_invitation_role"),
    )

class SshKey(Base):
    __tablename__ = "ssh_keys"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    name = Column(String(100), nullable=False)
    public_key = Column(Text, nullable=False)
    fingerprint = Column(String(255), nullable=False)
    key_type = Column(String(50), default="ed25519")
    created_at = Column(DateTime, default=utcnow)

    user = relationship("User", back_populates="ssh_keys")

class Node(Base):
    __tablename__ = "nodes"

    id = Column(Integer, primary_key=True, index=True)
    name = Column(String(100), unique=True, nullable=False)
    hostname = Column(String(255), nullable=False)
    status = Column(String(50), default="online")
    total_cpu_cores = Column(Integer, nullable=False)
    total_cpu_threads = Column(Integer, nullable=False)
    total_memory_bytes = Column(BigInteger, nullable=False)
    host_reserved_cpu = Column(Integer, default=16)
    host_reserved_memory_bytes = Column(BigInteger, default=24 * 1024 * 1024 * 1024)
    safety_margin_memory_bytes = Column(BigInteger, default=2 * 1024 * 1024 * 1024)
    vm_overhead_memory_bytes = Column(BigInteger, default=256 * 1024 * 1024)
    hypervisor_type = Column(String(50), default="kvm")
    agent_url = Column(String(255), default="http://127.0.0.1:8001")
    is_maintenance = Column(Boolean, default=False)
    updated_at = Column(DateTime, default=utcnow, onupdate=utcnow)

    storage_pools = relationship("StoragePool", back_populates="node", cascade="all, delete-orphan")
    instances = relationship("Instance", back_populates="node")

    __table_args__ = (
        CheckConstraint("total_cpu_cores > 0", name="ck_node_cpu_cores_pos"),
        CheckConstraint("total_cpu_threads > 0", name="ck_node_cpu_threads_pos"),
        CheckConstraint("total_memory_bytes > 0", name="ck_node_memory_pos"),
    )

class StoragePool(Base):
    __tablename__ = "storage_pools"

    id = Column(Integer, primary_key=True, index=True)
    node_id = Column(Integer, ForeignKey("nodes.id", ondelete="CASCADE"), nullable=False)
    name = Column(String(100), nullable=False)
    path = Column(String(255), nullable=False)
    total_bytes = Column(BigInteger, nullable=False)
    host_reserved_bytes = Column(BigInteger, default=50 * 1024 * 1024 * 1024)
    safety_margin_bytes = Column(BigInteger, default=20 * 1024 * 1024 * 1024)
    updated_at = Column(DateTime, default=utcnow, onupdate=utcnow)

    node = relationship("Node", back_populates="storage_pools")

    __table_args__ = (
        CheckConstraint("total_bytes > 0", name="ck_pool_total_bytes_pos"),
        UniqueConstraint("node_id", "name", name="uq_node_pool_name"),
    )

class Image(Base):
    __tablename__ = "images"

    id = Column(Integer, primary_key=True, index=True)
    name = Column(String(100), nullable=False)
    distro = Column(String(50), nullable=False)
    version = Column(String(50), nullable=False)
    architecture = Column(String(50), default="x86_64")
    file_path = Column(String(255), nullable=False)
    min_disk_bytes = Column(BigInteger, default=5 * 1024 * 1024 * 1024)
    checksum = Column(String(255), nullable=True)
    status = Column(String(50), default="available")
    is_active = Column(Boolean, default=True)
    created_at = Column(DateTime, default=utcnow)

    __table_args__ = (
        CheckConstraint("min_disk_bytes > 0", name="ck_image_min_disk_pos"),
    )

class Project(Base):
    __tablename__ = "projects"

    id = Column(Integer, primary_key=True, index=True)
    name = Column(String(100), unique=True, nullable=False)
    description = Column(String(255), nullable=True)
    owner_id = Column(Integer, ForeignKey("users.id"), nullable=False)
    max_instances = Column(Integer, default=5)
    max_vcpu = Column(Integer, default=16)
    max_memory_bytes = Column(BigInteger, default=32 * 1024 * 1024 * 1024)
    max_disk_bytes = Column(BigInteger, default=200 * 1024 * 1024 * 1024)
    created_at = Column(DateTime, default=utcnow)

    memberships = relationship("ProjectMembership", back_populates="project", cascade="all, delete-orphan")
    instances = relationship("Instance", back_populates="project")

class ProjectMembership(Base):
    __tablename__ = "project_memberships"

    id = Column(Integer, primary_key=True, index=True)
    project_id = Column(Integer, ForeignKey("projects.id", ondelete="CASCADE"), nullable=False)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    role = Column(String(50), default="member")
    created_at = Column(DateTime, default=utcnow)

    project = relationship("Project", back_populates="memberships")
    user = relationship("User", back_populates="memberships")

    __table_args__ = (
        UniqueConstraint("project_id", "user_id", name="uq_project_user"),
        CheckConstraint("role IN ('owner', 'admin', 'operator', 'member', 'viewer')", name="ck_project_role"),
    )

class Instance(Base):
    __tablename__ = "instances"

    id = Column(Integer, primary_key=True, index=True)
    uuid = Column(String(36), unique=True, index=True, nullable=False)
    name = Column(String(100), nullable=False)
    owner_id = Column(Integer, ForeignKey("users.id"), nullable=False)
    node_id = Column(Integer, ForeignKey("nodes.id"), nullable=False)
    storage_pool_id = Column(Integer, ForeignKey("storage_pools.id"), nullable=True)
    image_id = Column(Integer, ForeignKey("images.id"), nullable=False)
    project_id = Column(Integer, ForeignKey("projects.id"), nullable=True)
    vcpu = Column(Integer, nullable=False)
    memory_bytes = Column(BigInteger, nullable=False)
    disk_bytes = Column(BigInteger, nullable=False)
    is_dedicated_cpu = Column(Boolean, default=False)
    status = Column(String(50), default="provisioning")
    desired_status = Column(String(50), default="running")
    is_protected = Column(Boolean, default=False)
    auto_start = Column(Boolean, default=True)
    start_priority = Column(Integer, default=10)
    ip_address = Column(String(50), default="127.0.0.1")
    ssh_port = Column(Integer, nullable=True)
    ssh_user = Column(String(50), default="vpsuser")
    ssh_key_id = Column(Integer, ForeignKey("ssh_keys.id", ondelete="SET NULL"), nullable=True)
    ssh_public_key = Column(Text, nullable=True)
    host_fingerprint = Column(String(255), nullable=True)
    created_at = Column(DateTime, default=utcnow)
    updated_at = Column(DateTime, default=utcnow, onupdate=utcnow)

    owner = relationship("User", back_populates="instances")
    node = relationship("Node", back_populates="instances")
    image = relationship("Image")
    project = relationship("Project", back_populates="instances")
    reservations = relationship("ResourceReservation", back_populates="instance", cascade="all, delete-orphan")
    operations = relationship("Operation", back_populates="instance")
    backups = relationship("Backup", back_populates="instance", cascade="all, delete-orphan")
    snapshots = relationship("Snapshot", back_populates="instance", cascade="all, delete-orphan")
    volumes = relationship("Volume", back_populates="instance")
    port_forwardings = relationship("PortForwarding", back_populates="instance", cascade="all, delete-orphan")
    network_interfaces = relationship("NetworkInterface", back_populates="instance", cascade="all, delete-orphan")
    firewall_rules = relationship("FirewallRule", back_populates="instance", cascade="all, delete-orphan")

    __table_args__ = (
        CheckConstraint("vcpu > 0", name="ck_instance_vcpu_pos"),
        CheckConstraint("memory_bytes > 0", name="ck_instance_memory_pos"),
        CheckConstraint("disk_bytes > 0", name="ck_instance_disk_pos"),
        Index("idx_instance_owner_status", "owner_id", "status"),
        Index("idx_instance_node_status", "node_id", "status"),
    )

class ResourceReservation(Base):
    __tablename__ = "resource_reservations"

    id = Column(Integer, primary_key=True, index=True)
    instance_id = Column(Integer, ForeignKey("instances.id", ondelete="CASCADE"), nullable=False)
    operation_id = Column(Integer, ForeignKey("operations.id", ondelete="SET NULL"), nullable=True)
    node_id = Column(Integer, ForeignKey("nodes.id"), nullable=False)
    storage_pool_id = Column(Integer, ForeignKey("storage_pools.id"), nullable=False)
    vcpu = Column(Integer, nullable=False)
    memory_bytes = Column(BigInteger, nullable=False)
    disk_bytes = Column(BigInteger, nullable=False)
    state = Column(String(50), default="pending")
    created_at = Column(DateTime, default=utcnow)
    updated_at = Column(DateTime, default=utcnow, onupdate=utcnow)

    instance = relationship("Instance", back_populates="reservations")

    __table_args__ = (
        CheckConstraint("vcpu >= 0", name="ck_res_vcpu_pos"),
        CheckConstraint("memory_bytes >= 0", name="ck_res_mem_pos"),
        CheckConstraint("disk_bytes >= 0", name="ck_res_disk_pos"),
        CheckConstraint("state IN ('pending', 'committed', 'released')", name="ck_res_state"),
        Index("idx_reservation_node_state", "node_id", "state"),
        Index("idx_reservation_pool_state", "storage_pool_id", "state"),
    )

class Operation(Base):
    __tablename__ = "operations"

    id = Column(Integer, primary_key=True, index=True)
    idempotency_key = Column(String(255), index=True, nullable=False)
    instance_id = Column(Integer, ForeignKey("instances.id", ondelete="CASCADE"), nullable=True)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=False)
    type = Column(String(50), nullable=False)
    state = Column(String(50), default="queued")
    progress = Column(Integer, default=0)
    current_step = Column(String(100), default="initialization")
    error_message = Column(Text, nullable=True)
    error_details = Column(JSON, nullable=True)
    worker_lease = Column(String(100), nullable=True)
    worker_heartbeat = Column(DateTime, nullable=True)
    retry_count = Column(Integer, default=0)
    created_at = Column(DateTime, default=utcnow)
    updated_at = Column(DateTime, default=utcnow, onupdate=utcnow)

    instance = relationship("Instance", back_populates="operations")

    __table_args__ = (
        UniqueConstraint("user_id", "idempotency_key", name="uq_user_op_idempotency"),
        Index("idx_operation_state_worker", "state", "worker_lease"),
        Index("idx_operation_instance_state", "instance_id", "state"),
    )

class UserQuota(Base):
    __tablename__ = "user_quotas"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), unique=True, nullable=False)
    max_instances = Column(Integer, default=3)
    max_vcpu = Column(Integer, default=8)
    max_memory_bytes = Column(BigInteger, default=16 * 1024 * 1024 * 1024)
    max_disk_bytes = Column(BigInteger, default=80 * 1024 * 1024 * 1024)
    created_at = Column(DateTime, default=utcnow)
    updated_at = Column(DateTime, default=utcnow, onupdate=utcnow)

    user = relationship("User", back_populates="quota")

    __table_args__ = (
        CheckConstraint("max_instances >= 0", name="ck_quota_instances_pos"),
        CheckConstraint("max_vcpu >= 0", name="ck_quota_vcpu_pos"),
        CheckConstraint("max_memory_bytes >= 0", name="ck_quota_mem_pos"),
        CheckConstraint("max_disk_bytes >= 0", name="ck_quota_disk_pos"),
    )

class ProvisionRequest(Base):
    __tablename__ = "provision_requests"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=False)
    project_id = Column(Integer, ForeignKey("projects.id"), nullable=True)
    instance_data = Column(JSON, nullable=False)
    status = Column(String(50), default="pending")
    review_notes = Column(Text, nullable=True)
    reviewed_by_id = Column(Integer, ForeignKey("users.id"), nullable=True)
    reviewed_at = Column(DateTime, nullable=True)
    created_at = Column(DateTime, default=utcnow)

    __table_args__ = (
        CheckConstraint("status IN ('pending', 'approved', 'rejected')", name="ck_prov_status"),
    )

class AuditEvent(Base):
    __tablename__ = "audit_events"

    id = Column(Integer, primary_key=True, index=True)
    actor_id = Column(Integer, ForeignKey("users.id"), nullable=True)
    action = Column(String(100), nullable=False)
    target_type = Column(String(50), nullable=False)
    target_id = Column(String(100), nullable=True)
    details = Column(JSON, nullable=True)
    ip_address = Column(String(50), nullable=True)
    created_at = Column(DateTime, default=utcnow)

    __table_args__ = (
        Index("idx_audit_actor_action", "actor_id", "action"),
        Index("idx_audit_target", "target_type", "target_id"),
        Index("idx_audit_created_at", "created_at"),
    )

class Backup(Base):
    __tablename__ = "backups"

    id = Column(Integer, primary_key=True, index=True)
    instance_id = Column(Integer, ForeignKey("instances.id", ondelete="CASCADE"), nullable=False)
    name = Column(String(100), nullable=False)
    backup_path = Column(String(255), nullable=False)
    size_bytes = Column(BigInteger, nullable=False)
    checksum = Column(String(255), nullable=True)
    status = Column(String(50), default="completed")
    is_standalone = Column(Boolean, default=True)
    created_at = Column(DateTime, default=utcnow)

    instance = relationship("Instance", back_populates="backups")

class BackupSchedule(Base):
    __tablename__ = "backup_schedules"

    id = Column(Integer, primary_key=True, index=True)
    instance_id = Column(Integer, ForeignKey("instances.id", ondelete="CASCADE"), nullable=False)
    frequency = Column(String(50), default="daily")
    keep_count = Column(Integer, default=7)
    retention_days = Column(Integer, default=30)
    is_active = Column(Boolean, default=True)
    last_run_at = Column(DateTime, nullable=True)
    next_run_at = Column(DateTime, nullable=True)
    created_at = Column(DateTime, default=utcnow)

class Snapshot(Base):
    __tablename__ = "snapshots"

    id = Column(Integer, primary_key=True, index=True)
    instance_id = Column(Integer, ForeignKey("instances.id", ondelete="CASCADE"), nullable=False)
    name = Column(String(100), nullable=False)
    description = Column(String(255), nullable=True)
    size_bytes = Column(BigInteger, default=0)
    is_active = Column(Boolean, default=True)
    created_at = Column(DateTime, default=utcnow)

    instance = relationship("Instance", back_populates="snapshots")

class Volume(Base):
    __tablename__ = "volumes"

    id = Column(Integer, primary_key=True, index=True)
    uuid = Column(String(36), unique=True, index=True, nullable=False)
    name = Column(String(100), nullable=False)
    owner_id = Column(Integer, ForeignKey("users.id"), nullable=False)
    node_id = Column(Integer, ForeignKey("nodes.id"), nullable=False)
    storage_pool_id = Column(Integer, ForeignKey("storage_pools.id"), nullable=False)
    instance_id = Column(Integer, ForeignKey("instances.id", ondelete="SET NULL"), nullable=True)
    size_bytes = Column(BigInteger, nullable=False)
    mount_point = Column(String(100), nullable=True)
    status = Column(String(50), default="available")
    created_at = Column(DateTime, default=utcnow)
    updated_at = Column(DateTime, default=utcnow, onupdate=utcnow)

    instance = relationship("Instance", back_populates="volumes")

    __table_args__ = (
        CheckConstraint("size_bytes > 0", name="ck_volume_size_pos"),
    )

class PortForwarding(Base):
    __tablename__ = "port_forwardings"

    id = Column(Integer, primary_key=True, index=True)
    instance_id = Column(Integer, ForeignKey("instances.id", ondelete="CASCADE"), nullable=False)
    node_id = Column(Integer, ForeignKey("nodes.id"), nullable=False)
    protocol = Column(String(10), default="tcp")
    host_port = Column(Integer, nullable=False)
    guest_port = Column(Integer, nullable=False)
    guest_ip = Column(String(50), default="10.0.2.15")
    is_active = Column(Boolean, default=True)
    created_at = Column(DateTime, default=utcnow)

    instance = relationship("Instance", back_populates="port_forwardings")

    __table_args__ = (
        UniqueConstraint("node_id", "protocol", "host_port", name="uq_node_port_protocol"),
        CheckConstraint("protocol IN ('tcp', 'udp')", name="ck_pf_protocol"),
        CheckConstraint("host_port > 0 AND host_port < 65536", name="ck_pf_host_port"),
        CheckConstraint("guest_port > 0 AND guest_port < 65536", name="ck_pf_guest_port"),
    )

class Network(Base):
    __tablename__ = "networks"

    id = Column(Integer, primary_key=True, index=True)
    name = Column(String(100), unique=True, nullable=False)
    subnet_cidr = Column(String(50), nullable=False)
    gateway_ip = Column(String(50), nullable=False)
    is_isolated = Column(Boolean, default=True)
    created_at = Column(DateTime, default=utcnow)

class NetworkInterface(Base):
    __tablename__ = "network_interfaces"

    id = Column(Integer, primary_key=True, index=True)
    instance_id = Column(Integer, ForeignKey("instances.id", ondelete="CASCADE"), nullable=False)
    network_id = Column(Integer, ForeignKey("networks.id"), nullable=False)
    mac_address = Column(String(17), unique=True, nullable=False)
    ip_address = Column(String(50), nullable=False)
    is_primary = Column(Boolean, default=True)
    created_at = Column(DateTime, default=utcnow)

    instance = relationship("Instance", back_populates="network_interfaces")

class FirewallRule(Base):
    __tablename__ = "firewall_rules"

    id = Column(Integer, primary_key=True, index=True)
    instance_id = Column(Integer, ForeignKey("instances.id", ondelete="CASCADE"), nullable=False)
    direction = Column(String(10), default="inbound")
    action = Column(String(10), default="allow")
    protocol = Column(String(10), default="tcp")
    port_range = Column(String(50), nullable=False)
    source_cidr = Column(String(50), default="0.0.0.0/0")
    priority = Column(Integer, default=100)
    is_active = Column(Boolean, default=True)
    created_at = Column(DateTime, default=utcnow)

    instance = relationship("Instance", back_populates="firewall_rules")

    __table_args__ = (
        CheckConstraint("direction IN ('inbound', 'outbound')", name="ck_fw_direction"),
        CheckConstraint("action IN ('allow', 'drop')", name="ck_fw_action"),
        CheckConstraint("protocol IN ('tcp', 'udp', 'icmp', 'all')", name="ck_fw_protocol"),
    )

class ApiToken(Base):
    __tablename__ = "api_tokens"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    name = Column(String(100), nullable=False)
    token_hash = Column(String(64), unique=True, index=True, nullable=False)
    scopes = Column(JSON, default=list)
    expires_at = Column(DateTime, nullable=True)
    last_used_at = Column(DateTime, nullable=True)
    revoked = Column(Boolean, default=False)
    created_at = Column(DateTime, default=utcnow)

    user = relationship("User", back_populates="api_tokens")

class ScheduledTask(Base):
    __tablename__ = "scheduled_tasks"

    id = Column(Integer, primary_key=True, index=True)
    name = Column(String(100), nullable=False)
    task_type = Column(String(50), nullable=False)
    target_id = Column(String(100), nullable=True)
    cron_expression = Column(String(50), nullable=False)
    params = Column(JSON, nullable=True)
    is_active = Column(Boolean, default=True)
    next_run_at = Column(DateTime, nullable=True)
    last_run_at = Column(DateTime, nullable=True)
    created_at = Column(DateTime, default=utcnow)

class SystemNotification(Base):
    __tablename__ = "system_notifications"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    title = Column(String(150), nullable=False)
    message = Column(Text, nullable=False)
    level = Column(String(20), default="info")
    is_read = Column(Boolean, default=False)
    created_at = Column(DateTime, default=utcnow)

    user = relationship("User", back_populates="notifications")