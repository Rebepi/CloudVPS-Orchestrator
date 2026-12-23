export interface User {
  id: number
  email: string
  role: "admin" | "operator" | "customer"
  is_active: boolean
  mfa_enabled: boolean
  created_at?: string
  quota?: {
    max_instances: number
    max_vcpu: number
    max_memory_gib: number
    max_disk_gib: number
  }
}

export interface Instance {
  id: number
  uuid: string
  name: string
  owner_id: number
  node_id: number
  storage_pool_id?: number | null
  image_id: number
  project_id?: number | null
  vcpu: number
  memory_bytes: number
  disk_bytes: number
  is_dedicated_cpu: boolean
  status: string
  desired_status: string
  is_protected: boolean
  auto_start: boolean
  start_priority?: number
  ip_address: string
  ssh_port: number | null
  ssh_user: string
  host_fingerprint: string | null
  created_at: string
}

export interface DiskInfo {
  name: string
  path: string
  total_bytes: number
  used_bytes: number
  free_bytes: number
  usage_percent: number
}

export interface DiagnosticCheck {
  id: string
  name: string
  status: "ok" | "warning" | "error"
  message: string
  fix_hint?: string
}

export interface NodeDiagnostics {
  operational: boolean
  checks: DiagnosticCheck[]
  timestamp: number
  hypervisor: {
    kvm_present: boolean
    kvm_accessible: boolean
    nested_virtualization: boolean
    qemu_installed: boolean
    qemu_binary: string
    qemu_img_installed: boolean
    qemu_img_binary: string
    cloud_init_installed: boolean
    operational: boolean
  }
}

export interface CapacityBreakdown {
  node_id: number
  node_name: string
  status: string
  is_maintenance?: boolean
  hardware_tier?: string
  provider_mode?: string
  cpu: {
    physical_cores: number
    logical_threads: number
    host_reserved_cores?: number
    host_reserved_threads: number
    pool_total_vcpu?: number
    other_reserved_vcpu: number
    total_reserved_vcpu: number
    available_vcpu: number
    usage_percent?: number
  }
  memory: {
    total_bytes: number
    host_reserved_bytes: number
    safety_margin_bytes: number
    pool_total_bytes?: number
    vm_overhead_bytes: number
    other_reserved_bytes: number
    total_reserved_bytes: number
    available_bytes: number
    used_bytes?: number
    usage_percent?: number
  }
  disk: {
    pool_id?: number
    pool_name: string
    total_bytes: number
    host_reserved_bytes: number
    safety_margin_bytes: number
    other_reserved_bytes: number
    total_reserved_bytes: number
    available_bytes: number
    used_bytes?: number
    usage_percent?: number
    disks?: DiskInfo[]
  }
}

export interface CapacityQuote {
  fits: boolean
  reasons: string[]
  requested: {
    vcpu: number
    memory_bytes: number
    disk_bytes: number
    overhead_bytes?: number
  }
  available_after: {
    vcpu: number
    memory_bytes: number
    disk_bytes: number
  }
  breakdown: CapacityBreakdown
}

export interface SshKey {
  id: number
  name: string
  public_key: string
  fingerprint: string
  key_type: string
  created_at: string
}

export interface Image {
  id: number
  name: string
  distro: string
  version: string
  architecture: string
  min_disk_bytes: number
  is_active: boolean
}

export interface ConnectionInfo {
  instance_name: string
  ssh_user: string
  guest_ip: string
  host_ip: string
  ssh_port: number | null
  direct_ssh_command: string
  lan_ssh_command: string
  ssh_config_snippet: string
  host_fingerprint: string | null
  cloudflare_ssh_command?: string | null
}

export interface LiveMetrics {
  instance_id: string
  status: string
  cpu_percent: number
  raw_cpu_percent?: number
  memory_used_bytes: number
  memory_total_bytes: number
  disk_total_bytes: number
  is_active: boolean
  quality?: string
  timestamp?: number
}

export interface Operation {
  id: number
  idempotency_key: string
  instance_id: number | null
  type: string
  state: string
  progress: number
  current_step: string
  error_message?: string | null
  error_details?: any
  retry_count?: number
  created_at?: string
  updated_at?: string
}

export interface Snapshot {
  id: number
  instance_id: number
  name: string
  description?: string | null
  size_bytes: number
  is_active: boolean
  created_at: string
}

export interface Backup {
  id: number
  instance_id: number
  name: string
  backup_path: string
  size_bytes: number
  checksum?: string | null
  checksum_sha256?: string | null
  status: string
  is_standalone: boolean
  created_at: string
}

export interface Volume {
  id: number
  uuid: string
  name: string
  owner_id: number
  node_id: number
  storage_pool_id: number
  instance_id?: number | null
  size_bytes: number
  mount_point?: string | null
  status: string
  created_at: string
}

export interface PortForwarding {
  id: number
  instance_id: number
  node_id: number
  protocol: "tcp" | "udp"
  host_port: number
  guest_port: number
  guest_ip: string
  is_active: boolean
  created_at: string
}

export interface FirewallRule {
  id: number
  instance_id: number
  direction: "inbound" | "outbound"
  action: "allow" | "drop"
  protocol: "tcp" | "udp" | "icmp" | "all"
  port_range: string
  source_cidr: string
  priority: number
  is_active: boolean
  created_at: string
}

const API_BASE = "/api/v1"

async function request<T>(endpoint: string, options: RequestInit = {}): Promise<T> {
  const res = await fetch(`${API_BASE}${endpoint}`, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...options.headers,
    },
    credentials: "include"
  })

  if (!res.ok) {
    let errorDetail = "API error"
    try {
      const errJson = await res.json()
      if (typeof errJson.detail === "string") {
        errorDetail = errJson.detail
      } else if (errJson.detail && typeof errJson.detail === "object") {
        if (errJson.detail.message) {
          const reasons = errJson.detail.reasons ? ` (${errJson.detail.reasons.join(", ")})` : ""
          errorDetail = `${errJson.detail.message}${reasons}`
        } else {
          errorDetail = JSON.stringify(errJson.detail)
        }
      } else {
        errorDetail = JSON.stringify(errJson)
      }
    } catch {
      errorDetail = await res.text()
    }
    throw new Error(errorDetail)
  }

  return res.json()
}

export const api = {
  auth: {
    login: (credentials: { email: string; password: string; mfa_code?: string }) =>
      request<{ status: string; token?: string; challenge_token?: string; user?: User; message?: string }>("/auth/login", {
        method: "POST",
        body: JSON.stringify(credentials)
      }),
    verifyMfa: (data: { challenge_token: string; code: string }) =>
      request<{ status: string; token: string; user: User }>("/auth/mfa/verify", {
        method: "POST",
        body: JSON.stringify(data)
      }),
    setupMfa: () =>
      request<{ secret: string; otpauth_url: string }>("/auth/mfa/setup", { method: "POST" }),
    enableMfa: (code: string) =>
      request<{ status: string; recovery_codes: string[]; message: string }>("/auth/mfa/enable", {
        method: "POST",
        body: JSON.stringify({ code })
      }),
    disableMfa: (data: { current_password: string; code: string }) =>
      request<{ status: string }>("/auth/mfa/disable", {
        method: "POST",
        body: JSON.stringify(data)
      }),
    register: (data: { email: string; password: string; invitation_token: string }) =>
      request<{ status: string; token: string; user: User }>("/auth/register", {
        method: "POST",
        body: JSON.stringify(data)
      }),
    changePassword: (data: { current_password: string; new_password: string }) =>
      request<{ status: string }>("/auth/password/change", {
        method: "POST",
        body: JSON.stringify(data)
      }),
    resetPasswordRequest: (email: string) =>
      request<{ status: string; reset_token?: string; message: string }>("/auth/password/reset-request", {
        method: "POST",
        body: JSON.stringify({ email })
      }),
    resetPasswordConfirm: (data: { token: string; new_password: string }) =>
      request<{ status: string }>("/auth/password/reset-confirm", {
        method: "POST",
        body: JSON.stringify(data)
      }),
    logout: () =>
      request<{ status: string }>("/auth/logout", { method: "POST" }),
    logoutAll: () =>
      request<{ status: string }>("/auth/logout-all", { method: "POST" }),
    me: () =>
      request<User>("/auth/me")
  },
  capacity: {
    get: (nodeId?: number, storagePoolId?: number) => {
      const q = new URLSearchParams()
      if (nodeId) q.append("node_id", String(nodeId))
      if (storagePoolId) q.append("storage_pool_id", String(storagePoolId))
      const qs = q.toString()
      return request<CapacityBreakdown>(qs ? `/capacity?${qs}` : "/capacity")
    },
    quote: (params: { node_id: number; storage_pool_id?: number; vcpu: number; memory_gib: number; disk_gib: number }) =>
      request<CapacityQuote>("/capacity/quote", {
        method: "POST",
        body: JSON.stringify(params)
      })
  },
  instances: {
    list: () =>
      request<Instance[]>("/instances"),
    get: (id: number) =>
      request<Instance>(`/instances/${id}`),
    create: (data: {
      name: string
      image_id: number
      node_id?: number
      storage_pool_id?: number
      project_id?: number
      vcpu: number
      memory_gib: number
      disk_gib: number
      ssh_key_id: number
      is_dedicated_cpu?: boolean
      idempotency_key?: string
    }) =>
      request<{ operation_id: number; instance_id: number; uuid: string; status: string }>("/instances", {
        method: "POST",
        body: JSON.stringify(data)
      }),
    action: (id: number, data: { action: string; force?: boolean }) =>
      request<{ status: string; operation_id: number; action: string }>(`/instances/${id}/actions`, {
        method: "POST",
        body: JSON.stringify(data)
      }),
    resize: (id: number, data: { new_vcpu: number; new_memory_gib: number; new_disk_gib: number }) =>
      request<{ status: string; operation_id: number }>(`/instances/${id}/resize`, {
        method: "POST",
        body: JSON.stringify(data)
      }),
    delete: (id: number) =>
      request<{ status: string; operation_id: number }>(`/instances/${id}`, {
        method: "DELETE"
      }),
    connection: (id: number) =>
      request<ConnectionInfo>(`/instances/${id}/connection`),
    metrics: (id: number) =>
      request<LiveMetrics>(`/instances/${id}/metrics`),
    operations: (id: number) =>
      request<Operation[]>(`/instances/${id}/operations`),
    backup: (id: number) =>
      request<{ status: string; operation_id: number }>(`/instances/${id}/backup`, { method: "POST" }),
    snapshots: (id: number) =>
      request<Snapshot[]>(`/instances/${id}/snapshots`),
    createSnapshot: (id: number, data: { name: string; description?: string }) =>
      request<{ status: string; snapshot_id: number; name: string }>(`/instances/${id}/snapshots`, {
        method: "POST",
        body: JSON.stringify(data)
      })
  },
  backups: {
    list: (instanceId?: number) =>
      request<Backup[]>(instanceId ? `/backups?instance_id=${instanceId}` : "/backups"),
    restore: (backupId: number) =>
      request<{ status: string; new_instance_id: number; operation_id: number }>(`/backups/${backupId}/restore`, {
        method: "POST",
        body: JSON.stringify({ restore_as_new: true })
      }),
    delete: (backupId: number) =>
      request<{ deleted: boolean }>(`/backups/${backupId}`, { method: "DELETE" }),
    createSchedule: (instanceId: number, data: { frequency: string; keep_count: number; retention_days: number }) =>
      request<{ status: string; schedule_id: number }>(`/backups/schedules?instance_id=${instanceId}`, {
        method: "POST",
        body: JSON.stringify(data)
      })
  },
  network: {
    listPorts: (instanceId: number) =>
      request<PortForwarding[]>(`/network/instances/${instanceId}/ports`),
    createPort: (instanceId: number, data: { protocol: "tcp" | "udp"; host_port: number; guest_port: number }) =>
      request<PortForwarding>(`/network/instances/${instanceId}/ports`, {
        method: "POST",
        body: JSON.stringify(data)
      }),
    deletePort: (instanceId: number, portId: number) =>
      request<{ deleted: boolean }>(`/network/instances/${instanceId}/ports/${portId}`, { method: "DELETE" }),
    listFirewall: (instanceId: number) =>
      request<FirewallRule[]>(`/network/instances/${instanceId}/firewall`),
    createFirewall: (instanceId: number, data: {
      direction: "inbound" | "outbound"
      action: "allow" | "drop"
      protocol: "tcp" | "udp" | "icmp" | "all"
      port_range: string
      source_cidr: string
      priority: number
    }) =>
      request<FirewallRule>(`/network/instances/${instanceId}/firewall`, {
        method: "POST",
        body: JSON.stringify(data)
      }),
    deleteFirewall: (instanceId: number, ruleId: number) =>
      request<{ deleted: boolean }>(`/network/instances/${instanceId}/firewall/${ruleId}`, { method: "DELETE" })
  },
  volumes: {
    list: () =>
      request<Volume[]>("/volumes"),
    create: (data: { name: string; node_id: number; storage_pool_id: number; size_gib: number }) =>
      request<Volume>("/volumes", {
        method: "POST",
        body: JSON.stringify(data)
      }),
    attach: (volumeId: number, data: { instance_id: number; mount_point?: string }) =>
      request<{ status: string; volume_id: number; instance_id: number }>(`/volumes/${volumeId}/attach`, {
        method: "POST",
        body: JSON.stringify(data)
      }),
    detach: (volumeId: number) =>
      request<{ status: string; volume_id: number }>(`/volumes/${volumeId}/detach`, { method: "POST" }),
    delete: (volumeId: number) =>
      request<{ status: string; volume_id: number }>(`/volumes/${volumeId}`, { method: "DELETE" })
  },
  sshKeys: {
    list: () =>
      request<SshKey[]>("/ssh-keys"),
    create: (data: { name: string; public_key: string }) =>
      request<SshKey>("/ssh-keys", {
        method: "POST",
        body: JSON.stringify(data)
      }),
    delete: (id: number) =>
      request<{ deleted: boolean }>(`/ssh-keys/${id}`, {
        method: "DELETE"
      }),
    emailBackup: (data: { key_name: string; private_key_pem: string; ssh_port?: number | null }) =>
      request<{ sent: boolean; recipient: string }>("/ssh-keys/email-backup", {
        method: "POST",
        body: JSON.stringify(data)
      })
  },
  images: {
    list: () =>
      request<Image[]>("/images")
  },
  nodes: {
    list: () =>
      request<any[]>("/nodes"),
    pools: (nodeId: number) =>
      request<any[]>(`/nodes/${nodeId}/pools`),
    sync: (nodeId: number) =>
      request<any>(`/nodes/${nodeId}/sync`, { method: "POST" }),
    testVm: (nodeId: number) =>
      request<any>(`/nodes/${nodeId}/test-vm`, { method: "POST" }),
    diagnostics: (nodeId: number) =>
      request<NodeDiagnostics>(`/nodes/${nodeId}/diagnostics`)
  },
  admin: {
    users: () =>
      request<User[]>("/admin/users"),
    setUserStatus: (userId: number, isActive: boolean) =>
      request<{ status: string; user_id: number; is_active: boolean }>(`/admin/users/${userId}/status?is_active=${isActive}`, { method: "POST" }),
    setUserRole: (userId: number, role: string) =>
      request<{ status: string; user_id: number; role: string }>(`/admin/users/${userId}/role?role=${role}`, { method: "POST" }),
    invitations: () =>
      request<any[]>("/admin/invitations"),
    createInvitation: (data: { email: string; role: string }) =>
      request<{ id: number; email: string; role: string; token: string; invite_url: string; expires_at: string }>("/admin/invitations", {
        method: "POST",
        body: JSON.stringify(data)
      }),
    revokeInvitation: (id: number) =>
      request<{ status: string }>(`/admin/invitations/${id}`, { method: "DELETE" }),
    resendInvitation: (id: number) =>
      request<{ status: string; email: string; invite_url: string; email_result?: any }>(`/admin/invitations/${id}/resend`, { method: "POST" }),
    getQuota: (userId: number) =>
      request<{ user_id: number; max_instances: number; max_vcpu: number; max_memory_gib: number; max_disk_gib: number }>(`/admin/quotas/${userId}`),
    updateQuota: (userId: number, data: { max_instances: number; max_vcpu: number; max_memory_gib: number; max_disk_gib: number }) =>
      request<any>(`/admin/quotas/${userId}`, {
        method: "PUT",
        body: JSON.stringify(data)
      }),
    audit: () =>
      request<any[]>("/admin/audit"),
    tunnels: () =>
      request<any>("/admin/tunnels"),
    requests: () =>
      request<any[]>("/admin/requests"),
    approveRequest: (id: number) =>
      request<any>(`/admin/requests/${id}/approve`, { method: "POST" }),
    rejectRequest: (id: number, notes?: string) =>
      request<any>(`/admin/requests/${id}/reject`, {
        method: "POST",
        body: JSON.stringify({ notes })
      }),
    setMaintenance: (nodeId: number, isMaintenance: boolean) =>
      request<any>(`/admin/nodes/${nodeId}/maintenance?is_maintenance=${isMaintenance}`, { method: "POST" })
  },
  operations: {
    get: (id: number) =>
      request<Operation>(`/operations/${id}`),
    list: (params?: { instance_id?: number; state?: string }) => {
      const q = new URLSearchParams()
      if (params?.instance_id) q.append("instance_id", String(params.instance_id))
      if (params?.state) q.append("state", params.state)
      const qs = q.toString()
      return request<Operation[]>(qs ? `/operations?${qs}` : "/operations")
    }
  },
  automation: {
    alerts: () =>
      request<any[]>("/automation/alerts"),
    tasks: () =>
      request<any[]>("/automation/tasks"),
    createTask: (data: { name: string; task_type: string; target_id: string; cron_expression: string; params?: any }) =>
      request<any>("/automation/tasks", {
        method: "POST",
        body: JSON.stringify(data)
      }),
    deleteTask: (id: number) =>
      request<{ status: string }>(`/automation/tasks/${id}`, { method: "DELETE" }),
    notifications: (unreadOnly?: boolean) =>
      request<any[]>(unreadOnly ? "/automation/notifications?unread_only=true" : "/automation/notifications"),
    markNotificationRead: (id: number) =>
      request<{ status: string }>(`/automation/notifications/${id}/read`, { method: "POST" })
  }
}