import datetime
import math
from pydantic import BaseModel, Field, field_validator
from typing import Any

class UserLogin(BaseModel):
    email: str = Field(min_length=3, max_length=255)
    password: str = Field(min_length=8, max_length=128)
    mfa_code: str | None = Field(default=None, max_length=10)

    @field_validator("email")
    @classmethod
    def validate_email(cls, v: str) -> str:
        v = v.strip().lower()
        if "@" not in v or "." not in v:
            raise ValueError("Invalid email format")
        return v

class UserRegister(BaseModel):
    email: str = Field(min_length=3, max_length=255)
    password: str = Field(min_length=8, max_length=128)
    invitation_token: str = Field(min_length=10, max_length=255)

    @field_validator("email")
    @classmethod
    def validate_email(cls, v: str) -> str:
        v = v.strip().lower()
        if "@" not in v or "." not in v:
            raise ValueError("Invalid email format")
        return v

class PasswordChangeRequest(BaseModel):
    current_password: str = Field(min_length=8, max_length=128)
    new_password: str = Field(min_length=8, max_length=128)

class PasswordResetRequest(BaseModel):
    email: str

    @field_validator("email")
    @classmethod
    def validate_email(cls, v: str) -> str:
        return v.strip().lower()

class PasswordResetConfirm(BaseModel):
    token: str = Field(min_length=10, max_length=255)
    new_password: str = Field(min_length=8, max_length=128)

class MfaSetupResponse(BaseModel):
    secret: str
    otpauth_url: str

class MfaEnableRequest(BaseModel):
    code: str = Field(min_length=6, max_length=6)

class MfaVerifyRequest(BaseModel):
    challenge_token: str
    code: str = Field(min_length=6, max_length=16)

class MfaDisableRequest(BaseModel):
    current_password: str
    code: str = Field(min_length=6, max_length=16)

class UserResponse(BaseModel):
    id: int
    email: str
    role: str
    is_active: bool
    mfa_enabled: bool
    created_at: datetime.datetime
    model_config = {"from_attributes": True}

class InvitationCreate(BaseModel):
    email: str = Field(min_length=3, max_length=255)
    role: str = Field(default="customer", pattern="^(customer|operator|admin)$")

    @field_validator("email")
    @classmethod
    def validate_email(cls, v: str) -> str:
        v = v.strip().lower()
        if "@" not in v or "." not in v:
            raise ValueError("Invalid email format")
        return v

class InvitationResponse(BaseModel):
    id: int
    email: str
    role: str
    token: str
    invite_url: str
    expires_at: datetime.datetime

class SshKeyCreate(BaseModel):
    name: str = Field(min_length=1, max_length=100)
    public_key: str = Field(min_length=20, max_length=4096)

    @field_validator("public_key")
    @classmethod
    def validate_public_key(cls, v: str) -> str:
        v = v.strip()
        if "PRIVATE KEY" in v:
            raise ValueError("Private SSH keys are strictly rejected")
        valid_prefixes = ("ssh-ed25519", "ssh-rsa", "ecdsa-sha2-nistp256", "ecdsa-sha2-nistp384", "ecdsa-sha2-nistp521")
        if not any(v.startswith(p) for p in valid_prefixes):
            raise ValueError("Invalid SSH public key format")
        return v

class SshKeyResponse(BaseModel):
    id: int
    name: str
    public_key: str
    fingerprint: str
    key_type: str
    created_at: datetime.datetime
    model_config = {"from_attributes": True}

class SshKeyEmailBackupRequest(BaseModel):
    key_name: str = Field(min_length=1, max_length=100)
    private_key_pem: str = Field(min_length=30)
    ssh_port: int | None = None

class ImageResponse(BaseModel):
    id: int
    name: str
    distro: str
    version: str
    architecture: str
    min_disk_bytes: int
    checksum: str | None
    status: str | None = "available"
    is_active: bool
    model_config = {"from_attributes": True}

class InstanceCreateRequest(BaseModel):
    name: str = Field(min_length=2, max_length=63, pattern=r"^[a-z0-9]([-a-z0-9]*[a-z0-9])?$")
    image_id: int = Field(gt=0)
    node_id: int | None = Field(default=None, gt=0)
    storage_pool_id: int | None = Field(default=None, gt=0)
    project_id: int | None = Field(default=None, gt=0)
    vcpu: int = Field(ge=1, le=64)
    memory_gib: float = Field(ge=0.5, le=256.0)
    disk_gib: float = Field(ge=5.0, le=2000.0)
    ssh_key_id: int = Field(gt=0)
    is_dedicated_cpu: bool = False
    idempotency_key: str | None = Field(default=None, max_length=128)

    @field_validator("memory_gib", "disk_gib")
    @classmethod
    def check_non_nan(cls, v: float) -> float:
        if math.isnan(v) or math.isinf(v):
            raise ValueError("Value must be a finite number")
        return v

class InstanceResizeRequest(BaseModel):
    new_vcpu: int = Field(ge=1, le=64)
    new_memory_gib: float = Field(ge=0.5, le=256.0)
    new_disk_gib: float = Field(ge=5.0, le=2000.0)

    @field_validator("new_memory_gib", "new_disk_gib")
    @classmethod
    def check_non_nan(cls, v: float) -> float:
        if math.isnan(v) or math.isinf(v):
            raise ValueError("Value must be a finite number")
        return v

class InstanceResponse(BaseModel):
    id: int
    uuid: str
    name: str
    owner_id: int
    node_id: int
    storage_pool_id: int | None
    image_id: int
    project_id: int | None
    vcpu: int
    memory_bytes: int
    disk_bytes: int
    is_dedicated_cpu: bool
    status: str
    desired_status: str
    is_protected: bool
    auto_start: bool
    start_priority: int
    ip_address: str
    ssh_port: int | None
    ssh_user: str
    host_fingerprint: str | None
    created_at: datetime.datetime
    model_config = {"from_attributes": True}

class InstanceActionRequest(BaseModel):
    action: str = Field(pattern="^(start|stop|shutdown|reboot|force_stop|restart)$")
    force: bool = False

class InstanceConnectionResponse(BaseModel):
    instance_name: str
    ssh_user: str
    guest_ip: str
    host_ip: str
    ssh_port: int | None
    direct_ssh_command: str
    lan_ssh_command: str
    ssh_config_snippet: str
    host_fingerprint: str | None

class CapacityQuoteRequest(BaseModel):
    node_id: int = Field(gt=0)
    storage_pool_id: int | None = Field(default=None, gt=0)
    vcpu: int = Field(ge=1, le=128)
    memory_gib: float = Field(ge=0.5, le=512.0)
    disk_gib: float = Field(ge=5.0, le=4000.0)

class CapacityQuoteResponse(BaseModel):
    fits: bool
    reasons: list[str]
    requested: dict[str, Any]
    available_after: dict[str, Any]
    breakdown: dict[str, Any]

class OperationResponse(BaseModel):
    id: int
    idempotency_key: str
    instance_id: int | None
    type: str
    state: str
    progress: int
    current_step: str
    error_message: str | None
    error_details: dict[str, Any] | None
    retry_count: int
    created_at: datetime.datetime
    updated_at: datetime.datetime
    model_config = {"from_attributes": True}

class UserQuotaUpdate(BaseModel):
    max_instances: int = Field(ge=0, le=100)
    max_vcpu: int = Field(ge=0, le=256)
    max_memory_gib: float = Field(ge=0, le=1024.0)
    max_disk_gib: float = Field(ge=0, le=10000.0)

class BackupResponse(BaseModel):
    id: int
    instance_id: int
    name: str
    size_bytes: int
    checksum: str | None
    status: str
    is_standalone: bool
    created_at: datetime.datetime
    model_config = {"from_attributes": True}

class BackupCreateRequest(BaseModel):
    name: str = Field(min_length=2, max_length=100)

class BackupScheduleCreate(BaseModel):
    frequency: str = Field(pattern="^(daily|weekly|hourly)$")
    keep_count: int = Field(ge=1, le=60)
    retention_days: int = Field(ge=1, le=365)

class SnapshotCreateRequest(BaseModel):
    name: str = Field(min_length=2, max_length=100)
    description: str | None = Field(default=None, max_length=255)

class SnapshotResponse(BaseModel):
    id: int
    instance_id: int
    name: str
    description: str | None
    size_bytes: int
    is_active: bool
    created_at: datetime.datetime
    model_config = {"from_attributes": True}

class VolumeCreateRequest(BaseModel):
    name: str = Field(min_length=2, max_length=100)
    node_id: int = Field(gt=0)
    storage_pool_id: int = Field(gt=0)
    size_gib: float = Field(ge=1.0, le=2000.0)

class VolumeResponse(BaseModel):
    id: int
    uuid: str
    name: str
    owner_id: int
    node_id: int
    storage_pool_id: int
    instance_id: int | None
    size_bytes: int
    mount_point: str | None
    status: str
    created_at: datetime.datetime
    model_config = {"from_attributes": True}

class VolumeAttachRequest(BaseModel):
    instance_id: int = Field(gt=0)
    mount_point: str | None = Field(default=None, max_length=100)

class PortForwardingCreateRequest(BaseModel):
    protocol: str = Field(pattern="^(tcp|udp)$")
    host_port: int = Field(ge=1024, le=65535)
    guest_port: int = Field(ge=1, le=65535)

class PortForwardingResponse(BaseModel):
    id: int
    instance_id: int
    node_id: int
    protocol: str
    host_port: int
    guest_port: int
    guest_ip: str
    is_active: bool
    created_at: datetime.datetime
    model_config = {"from_attributes": True}

class FirewallRuleCreateRequest(BaseModel):
    direction: str = Field(pattern="^(inbound|outbound)$")
    action: str = Field(pattern="^(allow|drop)$")
    protocol: str = Field(pattern="^(tcp|udp|icmp|all)$")
    port_range: str = Field(max_length=50)
    source_cidr: str = Field(default="0.0.0.0/0", max_length=50)
    priority: int = Field(ge=1, le=1000)

class FirewallRuleResponse(BaseModel):
    id: int
    instance_id: int
    direction: str
    action: str
    protocol: str
    port_range: str
    source_cidr: str
    priority: int
    is_active: bool
    created_at: datetime.datetime
    model_config = {"from_attributes": True}

class ProjectCreateRequest(BaseModel):
    name: str = Field(min_length=2, max_length=100)
    description: str | None = Field(default=None, max_length=255)

class ProjectMemberAddRequest(BaseModel):
    email: str
    role: str = Field(pattern="^(admin|operator|member|viewer)$")

class ProjectResponse(BaseModel):
    id: int
    name: str
    description: str | None
    owner_id: int
    max_instances: int
    max_vcpu: int
    max_memory_bytes: int
    max_disk_bytes: int
    created_at: datetime.datetime
    model_config = {"from_attributes": True}

class ApiTokenCreateRequest(BaseModel):
    name: str = Field(min_length=2, max_length=100)
    scopes: list[str] = Field(default_factory=list)
    expires_in_days: int | None = Field(default=30, ge=1, le=365)

class ApiTokenResponse(BaseModel):
    id: int
    name: str
    scopes: list[str]
    expires_at: datetime.datetime | None
    last_used_at: datetime.datetime | None
    revoked: bool
    created_at: datetime.datetime
    model_config = {"from_attributes": True}

class ApiTokenCreatedResponse(ApiTokenResponse):
    token: str

class ScheduledTaskCreateRequest(BaseModel):
    name: str = Field(min_length=2, max_length=100)
    task_type: str = Field(pattern="^(start|stop|backup|snapshot)$")
    target_id: str
    cron_expression: str = Field(min_length=5, max_length=50)
    params: dict[str, Any] | None = None

class ScheduledTaskResponse(BaseModel):
    id: int
    name: str
    task_type: str
    target_id: str
    cron_expression: str
    is_active: bool
    next_run_at: datetime.datetime | None
    last_run_at: datetime.datetime | None
    created_at: datetime.datetime
    model_config = {"from_attributes": True}

class NotificationResponse(BaseModel):
    id: int
    title: str
    message: str
    level: str
    is_read: bool
    created_at: datetime.datetime
    model_config = {"from_attributes": True}