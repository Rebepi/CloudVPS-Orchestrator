import React, { useState, useEffect, useMemo, useRef, useCallback } from "react"
import { api, User } from "../lib/api"
import {
  Users, UserPlus, Shield, Clock, Copy, Check, FileText, UserX, UserCheck,
  Trash2, Search, X, RefreshCw, AlertTriangle, AlertCircle,
  CheckCircle2, Bell, Plus, ChevronDown, ChevronUp, MoreHorizontal,
  ShieldCheck, ShieldAlert, Mail, ArrowUpRight, Download, Calendar,
  Activity, Zap, HardDrive, Cpu, MemoryStick, LayoutGrid, List
} from "lucide-react"
import { InfoTooltip } from "../components/InfoTooltip"

interface ToastMsg { id: string; text: string; type: "success" | "info" | "warning" | "error" }
interface Props {
  onNavigateTab?: (tab: string) => void
  currentUser?: User
}

const ROLES = [
  { value: "admin", label: "Administrador", desc: "Acceso total: usuarios, nodos, cuotas, auditoría y todas las instancias.", color: "violet", Icon: ShieldCheck },
  { value: "operator", label: "Operador", desc: "Puede ver y gestionar instancias, backups y automatización sin acceso a usuarios.", color: "blue", Icon: Shield },
  { value: "customer", label: "Cliente", desc: "Solo puede ver y gestionar sus propias instancias según su cuota asignada.", color: "slate", Icon: Users },
]

const ROLE_COLORS: Record<string, { badge: string; icon: string }> = {
  admin: { badge: "bg-violet-500/15 text-violet-300 border-violet-500/30", icon: "text-violet-400" },
  operator: { badge: "bg-blue-500/15 text-blue-300 border-blue-500/30", icon: "text-blue-400" },
  customer: { badge: "bg-slate-700/50 text-slate-300 border-slate-700", icon: "text-slate-400" },
}

function avatarColor(email: string): string {
  const colors = ["from-violet-500 to-indigo-600", "from-blue-500 to-cyan-600", "from-emerald-500 to-teal-600", "from-orange-500 to-amber-600", "from-pink-500 to-rose-600", "from-fuchsia-500 to-purple-600"]
  let h = 0
  for (let i = 0; i < email.length; i++) h = (h * 31 + email.charCodeAt(i)) % colors.length
  return colors[Math.abs(h)]
}

function initials(email: string): string {
  return email.slice(0, 2).toUpperCase()
}

function relTime(d: string | Date): string {
  const s = Math.floor((Date.now() - new Date(d).getTime()) / 1000)
  if (s < 60) return "hace unos segundos"
  if (s < 3600) return `hace ${Math.floor(s / 60)} min`
  if (s < 86400) return `hace ${Math.floor(s / 3600)} h`
  if (s < 86400 * 30) return `hace ${Math.floor(s / 86400)} d`
  return new Date(d).toLocaleDateString("es-ES")
}

function futureDiff(d: string): string {
  const s = Math.floor((new Date(d).getTime() - Date.now()) / 1000)
  if (s < 0) return "Caducada"
  if (s < 3600) return `en ${Math.floor(s / 60)} min`
  if (s < 86400) return `en ${Math.floor(s / 3600)} h`
  return `en ${Math.floor(s / 86400)} d`
}

function usePct(used: number, max: number): number {
  if (!max || max <= 0) return 0
  return Math.min((used / max) * 100, 100)
}

function pctColor(pct: number): string {
  if (pct >= 100) return "bg-red-500"
  if (pct > 85) return "bg-red-400"
  if (pct > 60) return "bg-amber-400"
  return "bg-emerald-500"
}

function pctTextColor(pct: number): string {
  if (pct >= 100) return "text-red-400"
  if (pct > 85) return "text-red-400"
  if (pct > 60) return "text-amber-400"
  return "text-emerald-400"
}

function auditIcon(action: string): { Icon: any; color: string } {
  const a = action?.toLowerCase() || ""
  if (a.includes("login") || a.includes("auth")) return { Icon: ShieldCheck, color: "text-blue-400" }
  if (a.includes("instance") || a.includes("vm")) return { Icon: Activity, color: "text-indigo-400" }
  if (a.includes("backup") || a.includes("snapshot")) return { Icon: HardDrive, color: "text-violet-400" }
  if (a.includes("user") || a.includes("role") || a.includes("status")) return { Icon: Users, color: "text-amber-400" }
  if (a.includes("quota")) return { Icon: MemoryStick, color: "text-emerald-400" }
  if (a.includes("task") || a.includes("auto")) return { Icon: Zap, color: "text-orange-400" }
  return { Icon: FileText, color: "text-slate-400" }
}

function actionLabel(action: string): string {
  const map: Record<string, string> = {
    "instance.create": "Instancia creada", "instance.start": "Instancia iniciada",
    "instance.stop": "Instancia detenida", "instance.delete": "Instancia eliminada",
    "instance.resize": "Instancia redimensionada", "user.login": "Inicio de sesión",
    "user.logout": "Cierre de sesión", "user.role_change": "Cambio de rol",
    "user.status_change": "Cambio de estado", "quota.update": "Cuota actualizada",
    "backup.create": "Backup creado", "backup.delete": "Backup eliminado",
    "snapshot.create": "Snapshot creado",
  }
  return map[action] || action
}

export const UsersAdmin: React.FC<Props> = ({ onNavigateTab, currentUser }) => {
  const [users, setUsers] = useState<User[]>([])
  const [invitations, setInvitations] = useState<any[]>([])
  const [auditLogs, setAuditLogs] = useState<any[]>([])
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [justRefreshed, setJustRefreshed] = useState(false)
  const [secondsAgo, setSecondsAgo] = useState(0)
  const [lastUpdated, setLastUpdated] = useState<Date>(new Date())
  const [toasts, setToasts] = useState<ToastMsg[]>([])
  const [networkError, setNetworkError] = useState<string | null>(null)

  const [inviteEmail, setInviteEmail] = useState("")
  const [inviteRole, setInviteRole] = useState("customer")
  const [inviting, setInviting] = useState(false)
  const [generatedInvite, setGeneratedInvite] = useState<{ url: string; token: string } | null>(null)
  const [inviteCopied, setInviteCopied] = useState(false)

  const [editingUserId, setEditingUserId] = useState<number | null>(null)
  const [quotaFields, setQuotaFields] = useState({ max_instances: 3, max_vcpu: 8, max_memory_gib: 16, max_disk_gib: 80 })
  const [savingQuota, setSavingQuota] = useState(false)

  const [userSearch, setUserSearch] = useState("")
  const [roleFilter, setRoleFilter] = useState("all")
  const [statusFilter, setStatusFilter] = useState("all")
  const [expandedUser, setExpandedUser] = useState<number | null>(null)

  const [auditSearch, setAuditSearch] = useState("")
  const [auditView, setAuditView] = useState<"table" | "timeline">("table")
  const [auditFilter, setAuditFilter] = useState("all")

  const [confirmAction, setConfirmAction] = useState<{ type: "status" | "role" | "revoke"; userId?: number; invId?: number; label?: string; newVal?: any; email?: string } | null>(null)
  const [confirmInput, setConfirmInput] = useState("")
  const [actionLoading, setActionLoading] = useState(false)

  const [roleDropdown, setRoleDropdown] = useState<number | null>(null)
  const [copiedKey, setCopiedKey] = useState<string | null>(null)

  const [activeSection, setActiveSection] = useState<"users" | "invitations" | "audit">("users")

  const searchRef = useRef<HTMLInputElement>(null)

  const addToast = useCallback((text: string, type: ToastMsg["type"] = "info") => {
    const id = Math.random().toString(36).slice(2, 9)
    setToasts(p => [...p, { id, text, type }])
    setTimeout(() => setToasts(p => p.filter(t => t.id !== id)), 3400)
  }, [])

  const fetchData = async (manual = false) => {
    if (manual) setRefreshing(true)
    setNetworkError(null)
    try {
      const [uList, invList, aLogs] = await Promise.all([api.admin.users(), api.admin.invitations(), api.admin.audit()])
      setUsers(uList); setInvitations(invList); setAuditLogs(aLogs)
      setLastUpdated(new Date()); setSecondsAgo(0)
      if (manual) { setJustRefreshed(true); setTimeout(() => setJustRefreshed(false), 1600); addToast("Datos actualizados", "success") }
    } catch (err: any) {
      setNetworkError(err.message || "Error de conexión")
      if (manual) addToast("Error al actualizar", "error")
    } finally {
      setLoading(false); if (manual) setRefreshing(false)
    }
  }

  useEffect(() => { fetchData() }, [])

  useEffect(() => {
    const t = setInterval(() => setSecondsAgo(p => p + 1), 1000)
    return () => clearInterval(t)
  }, [lastUpdated])

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key === "/" && document.activeElement !== searchRef.current) { e.preventDefault(); searchRef.current?.focus() }
      if (e.key === "n" && document.activeElement === document.body) { e.preventDefault(); setActiveSection("invitations") }
      if (e.key === "Escape") { setConfirmAction(null); setRoleDropdown(null); setEditingUserId(null) }
    }
    window.addEventListener("keydown", handler)
    return () => window.removeEventListener("keydown", handler)
  }, [])

  const myId = currentUser?.id
  const adminCount = users.filter(u => u.role === "admin").length

  const isMe = (u: User) => u.id === myId
  const isLastAdmin = (u: User) => u.role === "admin" && adminCount <= 1

  const mfaCount = users.filter(u => u.mfa_enabled).length
  const adminNoMfa = users.filter(u => u.role === "admin" && !u.mfa_enabled)

  const filteredUsers = useMemo(() => {
    const q = userSearch.toLowerCase()
    return users.filter(u => {
      const mq = !q || u.email.toLowerCase().includes(q)
      const mr = roleFilter === "all" || u.role === roleFilter
      const ms = statusFilter === "all" || (statusFilter === "active" && u.is_active) || (statusFilter === "inactive" && !u.is_active)
      return mq && mr && ms
    })
  }, [users, userSearch, roleFilter, statusFilter])

  const filteredAudit = useMemo(() => {
    const q = auditSearch.toLowerCase()
    return auditLogs.filter(l => {
      const mq = !q || l.action?.toLowerCase().includes(q) || l.target_type?.toLowerCase().includes(q) || String(l.target_id).includes(q)
      const mf = auditFilter === "all" || l.action?.toLowerCase().includes(auditFilter.toLowerCase())
      return mq && mf
    })
  }, [auditLogs, auditSearch, auditFilter])

  const emailValid = (email: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
  const emailExists = (email: string) => users.some(u => u.email === email) || invitations.some(i => i.email === email)

  const handleCreateInvite = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!emailValid(inviteEmail) || emailExists(inviteEmail)) return
    setInviting(true)
    try {
      const res = await api.admin.createInvitation({ email: inviteEmail, role: inviteRole })
      setGeneratedInvite({ url: res.invite_url, token: res.token })
      addToast("Invitación generada correctamente", "success")
      setInviteEmail("")
      fetchData()
    } catch (err: any) { addToast(err.message || "Error al generar invitación", "error") }
    finally { setInviting(false) }
  }

  const doConfirm = async () => {
    if (!confirmAction) return
    setActionLoading(true)
    try {
      if (confirmAction.type === "status" && confirmAction.userId !== undefined) {
        await api.admin.setUserStatus(confirmAction.userId, confirmAction.newVal)
        addToast(`Usuario ${confirmAction.newVal ? "reactivado" : "suspendido"}`, confirmAction.newVal ? "success" : "warning")
      } else if (confirmAction.type === "role" && confirmAction.userId !== undefined) {
        await api.admin.setUserRole(confirmAction.userId, confirmAction.newVal)
        addToast(`Rol cambiado a ${confirmAction.label}`, "success")
      } else if (confirmAction.type === "revoke" && confirmAction.invId !== undefined) {
        await api.admin.revokeInvitation(confirmAction.invId)
        addToast("Invitación revocada", "warning")
      }
      setConfirmAction(null); setConfirmInput("")
      await fetchData()
    } catch (err: any) { addToast(err.message || "Error al ejecutar acción", "error") }
    finally { setActionLoading(false) }
  }

  const handleUpdateQuota = async () => {
    if (!editingUserId) return
    setSavingQuota(true)
    try {
      await api.admin.updateQuota(editingUserId, quotaFields)
      addToast("Cuotas actualizadas correctamente", "success")
      setEditingUserId(null)
      await fetchData()
    } catch (err: any) { addToast(err.message || "Error al actualizar cuotas", "error") }
    finally { setSavingQuota(false) }
  }

  const doCopy = (text: string, key: string, msg = "Copiado") => {
    navigator.clipboard.writeText(text); setCopiedKey(key)
    addToast(msg, "info"); setTimeout(() => setCopiedKey(null), 2000)
  }

  const exportCsvAudit = () => {
    const header = "ID,Acción,Tipo,Target ID,Fecha\n"
    const rows = filteredAudit.map(l => `${l.id},"${l.action}","${l.target_type}","${l.target_id || ""}","${l.created_at}"`).join("\n")
    const blob = new Blob([header + rows], { type: "text/csv" })
    const url = URL.createObjectURL(blob)
    const a = document.createElement("a"); a.href = url; a.download = `auditoria-${new Date().toISOString().slice(0, 10)}.csv`; a.click()
    URL.revokeObjectURL(url); addToast("CSV descargado", "success")
  }

  const editingUser = users.find(u => u.id === editingUserId)

  if (loading) {
    return (
      <div className="space-y-6 animate-in fade-in duration-300 pb-16">
        <div className="h-8 w-64 rounded-2xl bg-white/5 animate-pulse" />
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {[0,1,2,3].map(i => <div key={i} className="h-28 rounded-3xl bg-white/[0.04] animate-pulse border border-white/[0.06]" />)}
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-[1fr_340px] gap-6">
          <div className="space-y-3">{[0,1,2,3].map(i => <div key={i} className="h-16 rounded-2xl bg-white/[0.04] animate-pulse border border-white/[0.06]" />)}</div>
          <div className="h-80 rounded-3xl bg-white/[0.04] animate-pulse border border-white/[0.06]" />
        </div>
      </div>
    )
  }

  return (
    <div className="space-y-6 animate-in fade-in duration-300 pb-20 select-none">

      <div className="fixed top-20 right-6 z-50 flex flex-col gap-2 pointer-events-none">
        {toasts.map(t => (
          <div key={t.id} className="pointer-events-auto px-4 py-3 rounded-2xl glass-card border border-white/10 shadow-2xl flex items-center gap-3 animate-in slide-in-from-right duration-300 max-w-sm">
            {t.type === "success" && <CheckCircle2 size={15} className="text-emerald-400 flex-shrink-0" />}
            {t.type === "info" && <Check size={15} className="text-indigo-400 flex-shrink-0" />}
            {t.type === "warning" && <AlertTriangle size={15} className="text-amber-400 flex-shrink-0" />}
            {t.type === "error" && <AlertCircle size={15} className="text-red-400 flex-shrink-0" />}
            <span className="text-xs text-slate-200 font-medium">{t.text}</span>
          </div>
        ))}
      </div>

      <div className="glass-card p-6 sm:p-7 rounded-3xl relative overflow-hidden">
        <div className="absolute top-0 right-0 w-80 h-80 bg-gradient-to-br from-indigo-500/10 via-violet-500/5 to-transparent rounded-full blur-3xl pointer-events-none" />
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-5 relative z-10">
          <div className="flex items-start gap-4">
            <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-indigo-500/25 to-violet-500/20 border border-indigo-500/30 text-indigo-400 flex items-center justify-center flex-shrink-0 shadow-lg shadow-indigo-500/10">
              <Users size={22} />
            </div>
            <div>
              <div className="flex items-center gap-3 flex-wrap">
                <h1 className="text-2xl font-bold bg-gradient-to-r from-slate-100 to-slate-300 bg-clip-text text-transparent">Usuarios, Cuotas y Auditoría</h1>
                <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-500/10 border border-emerald-500/25 text-[11px] text-emerald-400 font-semibold">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                  EN VIVO · hace {secondsAgo}s
                </div>
              </div>
              <div className="flex items-center gap-2 mt-1.5">
                <p className="text-sm text-slate-400">Gestiona quién tiene acceso, cuántos recursos puede usar y qué ha ocurrido</p>
                <InfoTooltip
                  title="Control de Acceso (RBAC)"
                  width={340}
                  content={
                    <div className="space-y-2 text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed">
                      <p>Cada usuario tiene asignado un rol con privilegios estrictos sobre las operaciones y recursos del hipervisor:</p>
                      <div className="space-y-1.5 pt-1.5 border-t border-slate-200 dark:border-white/10">
                        {ROLES.map(r => (
                          <div key={r.value} className="text-[11px]">
                            <span className="font-bold text-slate-800 dark:text-slate-200">{r.label}: </span>
                            <span className="text-slate-600 dark:text-slate-400">{r.desc}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  }
                />
              </div>
            </div>
          </div>
          <div className="flex items-center gap-3 flex-shrink-0">
            <button onClick={() => fetchData(true)} disabled={refreshing} className="flex items-center gap-2 px-4 py-2.5 rounded-2xl glass-card border border-white/[0.10] text-slate-300 hover:text-white hover:border-white/20 text-xs font-semibold transition-all active:scale-95 disabled:opacity-50">
              {justRefreshed ? <Check size={14} className="text-emerald-400" /> : <RefreshCw size={14} className={refreshing ? "animate-spin" : ""} />}
              <span className="hidden sm:inline">{justRefreshed ? "Actualizado" : "Refrescar"}</span>
            </button>
            <button onClick={() => { setActiveSection("invitations"); setGeneratedInvite(null) }} className="btn-shine-sweep flex items-center gap-2 px-5 py-2.5 rounded-2xl bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-500 hover:to-violet-500 text-white text-xs font-bold shadow-lg shadow-indigo-600/30 hover:shadow-indigo-600/50 transition-all active:scale-95">
              <UserPlus size={15} />
              <span>Invitar usuario</span>
              <span className="text-indigo-300/60 text-[10px] font-normal ml-0.5">N</span>
            </button>
          </div>
        </div>
      </div>

      {adminNoMfa.length > 0 && (
        <div className="p-4 bg-amber-950/20 border border-amber-500/25 rounded-2xl flex items-center gap-4">
          <ShieldAlert size={18} className="text-amber-400 flex-shrink-0" />
          <div className="flex-1">
            <p className="text-sm font-bold text-amber-300">Administrador sin 2FA activo</p>
            <p className="text-xs text-slate-400 mt-0.5">{adminNoMfa.map(u => u.email).join(", ")} {adminNoMfa.length === 1 ? "no tiene" : "no tienen"} autenticación de dos factores. Actívalo para proteger el acceso administrativo.</p>
          </div>
        </div>
      )}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          { Icon: Users, label: "Usuarios registrados", val: users.length, sub: `${users.filter(u => u.role === "admin").length} admin · ${users.filter(u => u.role === "customer").length} cliente${users.filter(u => u.role === "customer").length !== 1 ? "s" : ""}`, color: "indigo", onClick: () => setActiveSection("users") },
          { Icon: CheckCircle2, label: "Activos", val: `${users.filter(u => u.is_active).length} de ${users.length}`, sub: `${users.filter(u => !u.is_active).length} suspendido${users.filter(u => !u.is_active).length !== 1 ? "s" : ""}`, color: "emerald", pulse: true, onClick: () => { setActiveSection("users"); setStatusFilter("active") } },
          { Icon: ShieldCheck, label: "Con 2FA activo", val: `${mfaCount} de ${users.length}`, sub: `${users.length > 0 ? Math.round((mfaCount / users.length) * 100) : 0}% protegidos`, color: mfaCount === users.length ? "emerald" : adminNoMfa.length > 0 ? "amber" : "blue", onClick: () => setActiveSection("users") },
          { Icon: Mail, label: "Invitaciones pendientes", val: invitations.length, sub: invitations.length === 0 ? "Sin pendientes" : `${invitations.length} activa${invitations.length !== 1 ? "s" : ""}`, color: invitations.length === 0 ? "slate" : "violet", onClick: () => setActiveSection("invitations") },
        ].map((kpi, i) => {
          const cMap: Record<string, string> = { indigo: "bg-indigo-500/15 border-indigo-500/30 text-indigo-400", emerald: "bg-emerald-500/15 border-emerald-500/30 text-emerald-400", amber: "bg-amber-500/15 border-amber-500/30 text-amber-400", blue: "bg-blue-500/15 border-blue-500/30 text-blue-400", violet: "bg-violet-500/15 border-violet-500/30 text-violet-400", slate: "bg-slate-700/30 border-slate-700/50 text-slate-400" }
          return (
            <button key={i} onClick={kpi.onClick} className="glass-card rounded-3xl p-5 text-left hover:-translate-y-0.5 transition-all duration-300 active:scale-95">
              <div className={`w-9 h-9 rounded-xl border flex items-center justify-center mb-3 ${cMap[kpi.color] || cMap.slate}`}>
                <kpi.Icon size={17} />
                {(kpi as any).pulse && <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse ml-1" />}
              </div>
              <p className="font-bold text-xl tabular-nums text-slate-100">{kpi.val}</p>
              <p className="text-[11px] text-slate-500 mt-0.5 font-medium">{kpi.label}</p>
              <p className="text-[11px] text-slate-400 mt-1 truncate">{kpi.sub}</p>
            </button>
          )
        })}
      </div>

      <div className="flex gap-1 p-1 bg-slate-900/40 border border-white/[0.06] rounded-2xl w-fit">
        {([{ key: "users", label: "Usuarios", Icon: Users }, { key: "invitations", label: "Invitaciones", Icon: Mail }, { key: "audit", label: "Auditoría", Icon: FileText }] as const).map(tab => (
          <button key={tab.key} onClick={() => setActiveSection(tab.key)} className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold transition-all ${activeSection === tab.key ? "bg-indigo-500/20 text-indigo-300 border border-indigo-500/30" : "text-slate-400 hover:text-slate-200 hover:bg-white/5"}`}>
            <tab.Icon size={13} />{tab.label}
            {tab.key === "invitations" && invitations.length > 0 && <span className="px-1.5 py-0.5 rounded-full bg-violet-500/20 text-violet-300 text-[10px] font-bold">{invitations.length}</span>}
            {tab.key === "audit" && auditLogs.length > 0 && <span className="px-1.5 py-0.5 rounded-full bg-slate-700/50 text-slate-400 text-[10px] font-bold">{auditLogs.length}</span>}
          </button>
        ))}
      </div>

      {activeSection === "users" && (
        <div className="grid grid-cols-1 lg:grid-cols-[1fr_340px] gap-6">
          <div className="glass-card rounded-3xl p-5 sm:p-6 space-y-5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-xl bg-indigo-500/15 border border-indigo-500/30 text-indigo-400 flex items-center justify-center"><Users size={17} /></div>
                <div><h2 className="text-base font-bold text-slate-100">Usuarios registrados</h2><p className="text-xs text-slate-500">{users.length} usuario{users.length !== 1 ? "s" : ""}</p></div>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row gap-3">
              <div className="relative flex-1">
                <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500 pointer-events-none" />
                <input ref={searchRef} value={userSearch} onChange={e => setUserSearch(e.target.value)} placeholder="Buscar por correo… /" className="w-full bg-slate-950/60 border border-white/[0.08] focus:border-indigo-500/60 focus:ring-2 focus:ring-indigo-500/15 rounded-2xl pl-9 pr-8 py-2.5 text-xs text-slate-200 placeholder-slate-500 outline-none transition-all" />
                {userSearch && <button onClick={() => setUserSearch("")} className="absolute right-2.5 top-1/2 -translate-y-1/2 p-0.5 text-slate-500 hover:text-slate-300 transition-colors"><X size={13} /></button>}
              </div>
              <div className="flex gap-2 flex-wrap">
                {["all","admin","operator","customer"].map(f => (
                  <button key={f} onClick={() => setRoleFilter(f)} className={`px-3 py-2 rounded-xl text-xs font-semibold border transition-all ${roleFilter === f ? "bg-indigo-500/20 text-indigo-300 border-indigo-500/40" : "bg-slate-900/40 text-slate-400 border-white/[0.06] hover:border-white/10 hover:text-slate-300"}`}>
                    {f === "all" ? "Todos" : ROLES.find(r => r.value === f)?.label || f}
                  </button>
                ))}
                {["all","active","inactive"].map(f => (
                  <button key={f} onClick={() => setStatusFilter(f)} className={`px-3 py-2 rounded-xl text-xs font-semibold border transition-all ${statusFilter === f ? "bg-slate-700 text-slate-200 border-slate-600" : "bg-slate-900/40 text-slate-400 border-white/[0.06] hover:border-white/10 hover:text-slate-300"}`}>
                    {({ all: "Todos", active: "Activos", inactive: "Suspendidos" } as any)[f]}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-2">
              {filteredUsers.length === 0 ? (
                <div className="py-12 flex flex-col items-center text-center">
                  <Search size={28} className="text-slate-600 mb-3" />
                  <p className="text-sm font-semibold text-slate-300 mb-1">Sin resultados</p>
                  <p className="text-xs text-slate-500 mb-4">No encontramos usuarios con estos filtros</p>
                  <button onClick={() => { setUserSearch(""); setRoleFilter("all"); setStatusFilter("all") }} className="text-xs text-indigo-400 hover:text-indigo-300 underline underline-offset-2">Limpiar filtros</button>
                </div>
              ) : filteredUsers.map(u => {
                const roleInfo = ROLES.find(r => r.value === u.role) || ROLES[2]
                const RIcon = roleInfo.Icon
                const rc = ROLE_COLORS[u.role] || ROLE_COLORS.customer
                const mine = isMe(u)
                const lastAdmin = isLastAdmin(u)
                const expanded = expandedUser === u.id
                const q = u.quota

                return (
                  <div key={u.id} className={`rounded-2xl border transition-all duration-200 ${expanded ? "border-white/[0.14] bg-slate-900/60" : "border-white/[0.06] bg-slate-900/30 hover:border-white/[0.10] hover:bg-slate-900/50"}`}>
                    <button className="w-full text-left px-4 py-3.5 flex items-center gap-4" onClick={() => setExpandedUser(expanded ? null : u.id)} aria-expanded={expanded}>
                      <div className={`w-9 h-9 rounded-xl bg-gradient-to-br ${avatarColor(u.email)} flex items-center justify-center text-white text-xs font-bold flex-shrink-0`}>{initials(u.email)}</div>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-sm font-bold text-slate-100 truncate select-text">{u.email}</span>
                          {mine && <span className="px-1.5 py-0.5 rounded-full bg-indigo-500/15 border border-indigo-500/30 text-[10px] font-bold text-indigo-300">Tú</span>}
                          <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold border ${u.is_active ? "bg-emerald-500/10 text-emerald-300 border-emerald-500/25" : "bg-slate-700/50 text-slate-400 border-slate-700"}`}>
                            {u.is_active ? <><span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />Activo</> : <><X size={8} />Suspendido</>}
                          </span>
                        </div>
                        <div className="flex items-center gap-3 mt-0.5">
                          <span className={`inline-flex items-center gap-1 text-[11px] font-semibold ${rc.icon}`}><RIcon size={10} />{roleInfo.label}</span>
                          <span className={`text-[11px] flex items-center gap-1 ${u.mfa_enabled ? "text-emerald-400" : u.role === "admin" ? "text-amber-400" : "text-slate-500"}`}>
                            {u.mfa_enabled ? <><ShieldCheck size={10} />2FA activo</> : <><ShieldAlert size={10} />Sin 2FA</>}
                          </span>
                        </div>
                      </div>
                      <div className="flex items-center gap-2 flex-shrink-0">
                        <div className="relative">
                          <button
                            onClick={e => { e.stopPropagation(); if (!mine && !lastAdmin) setRoleDropdown(roleDropdown === u.id ? null : u.id) }}
                            disabled={mine || lastAdmin}
                            title={mine ? "No puedes cambiar tu propio rol" : lastAdmin ? "No puedes cambiar el rol del único administrador" : "Cambiar rol"}
                            className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-xs font-semibold border transition-all ${rc.badge} ${mine || lastAdmin ? "opacity-50 cursor-not-allowed" : "hover:opacity-80 active:scale-95"}`}
                          >
                            <RIcon size={11} />{roleInfo.label}<ChevronDown size={10} />
                          </button>
                          {roleDropdown === u.id && (
                            <div className="absolute right-0 top-full mt-1 z-30 w-64 glass-card rounded-2xl border border-white/[0.12] shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-150">
                              {ROLES.map(r => (
                                <button key={r.value} onClick={e => { e.stopPropagation(); setRoleDropdown(null); if (r.value !== u.role) setConfirmAction({ type: "role", userId: u.id, newVal: r.value, label: r.label, email: u.email }) }} className={`w-full flex items-start gap-3 px-4 py-3 hover:bg-white/5 transition-colors text-left ${r.value === u.role ? "bg-white/5" : ""}`}>
                                  <div className={`w-7 h-7 rounded-lg border flex items-center justify-center flex-shrink-0 mt-0.5 ${ROLE_COLORS[r.value].badge}`}><r.Icon size={13} /></div>
                                  <div>
                                    <p className="text-xs font-bold text-slate-200">{r.label} {r.value === u.role && <span className="text-[10px] text-indigo-400">(actual)</span>}</p>
                                    <p className="text-[11px] text-slate-500 leading-relaxed mt-0.5">{r.desc}</p>
                                  </div>
                                </button>
                              ))}
                            </div>
                          )}
                        </div>
                        <button onClick={e => { e.stopPropagation(); setEditingUserId(u.id); setQuotaFields({ max_instances: u.quota?.max_instances || 3, max_vcpu: u.quota?.max_vcpu || 8, max_memory_gib: u.quota?.max_memory_gib || 16, max_disk_gib: u.quota?.max_disk_gib || 80 }) }} className="p-1.5 text-slate-500 hover:text-indigo-400 hover:bg-indigo-500/10 rounded-xl transition-colors" title="Gestionar cuotas"><MemoryStick size={14} /></button>
                        <button
                          onClick={e => { e.stopPropagation(); if (!mine) setConfirmAction({ type: "status", userId: u.id, newVal: !u.is_active, label: u.is_active ? "Suspender" : "Reactivar", email: u.email }) }}
                          disabled={mine}
                          title={mine ? "No puedes suspender tu propia cuenta" : u.is_active ? "Suspender usuario" : "Reactivar usuario"}
                          className={`p-1.5 rounded-xl transition-colors ${mine ? "opacity-30 cursor-not-allowed text-slate-600" : u.is_active ? "text-slate-500 hover:text-red-400 hover:bg-red-500/10" : "text-slate-500 hover:text-emerald-400 hover:bg-emerald-500/10"}`}
                        >
                          {u.is_active ? <UserX size={14} /> : <UserCheck size={14} />}
                        </button>
                        {expanded ? <ChevronUp size={14} className="text-slate-400" /> : <ChevronDown size={14} className="text-slate-400" />}
                      </div>
                    </button>

                    {expanded && (
                      <div className="px-4 pb-5 border-t border-white/[0.06] pt-4 animate-in slide-in-from-top-2 duration-200">
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                          <div className="space-y-3 text-xs">
                            <p className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">Información</p>
                            <div className="flex justify-between"><span className="text-slate-500">ID</span><span className="font-mono text-slate-300 select-text">#{u.id}</span></div>
                            <div className="flex justify-between items-center">
                              <span className="text-slate-500">Correo</span>
                              <button onClick={() => doCopy(u.email, `email-${u.id}`, "Correo copiado")} className="flex items-center gap-1 font-mono text-slate-300 hover:text-white group select-text">
                                <span className="truncate max-w-32">{u.email}</span>
                                <span className="opacity-0 group-hover:opacity-100 transition-opacity">{copiedKey === `email-${u.id}` ? <Check size={11} className="text-emerald-400" /> : <Copy size={11} />}</span>
                              </button>
                            </div>
                            {u.created_at && <div className="flex justify-between"><span className="text-slate-500">Registrado</span><span className="text-slate-300">{relTime(u.created_at)}</span></div>}
                            <div className="flex justify-between"><span className="text-slate-500">2FA</span><span className={u.mfa_enabled ? "text-emerald-400" : "text-slate-400"}>{u.mfa_enabled ? "Activo" : "Inactivo"}</span></div>
                          </div>
                          {q && (
                            <div>
                              <p className="text-[11px] font-bold text-slate-400 uppercase tracking-wider mb-3">Cuotas asignadas</p>
                              <div className="space-y-2">
                                {[
                                  { label: "Instancias", used: 0, max: q.max_instances, unit: "" },
                                  { label: "vCPU", used: 0, max: q.max_vcpu, unit: "" },
                                  { label: "RAM", used: 0, max: q.max_memory_gib, unit: " GiB" },
                                  { label: "Disco", used: 0, max: q.max_disk_gib, unit: " GiB" },
                                ].map(item => (
                                  <div key={item.label} className="text-xs">
                                    <div className="flex justify-between mb-1">
                                      <span className="text-slate-400">{item.label}</span>
                                      <span className="text-slate-300">Máx. {item.max}{item.unit}</span>
                                    </div>
                                    <div className="w-full h-1.5 bg-slate-800 rounded-full overflow-hidden"><div className="h-full bg-indigo-500/50 rounded-full" style={{ width: "0%" }} /></div>
                                  </div>
                                ))}
                              </div>
                              <button onClick={() => { setEditingUserId(u.id); setQuotaFields({ max_instances: q.max_instances, max_vcpu: q.max_vcpu, max_memory_gib: q.max_memory_gib, max_disk_gib: q.max_disk_gib }) }} className="mt-3 flex items-center gap-1 text-xs text-indigo-400 hover:text-indigo-300 transition-colors">
                                <ArrowUpRight size={12} />Editar cuotas
                              </button>
                            </div>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                )
              })}

              {users.length === 1 && users[0]?.id === myId && (
                <div className="mt-4 p-5 bg-indigo-950/20 border border-indigo-500/20 rounded-2xl text-center">
                  <Users size={24} className="text-indigo-400 mx-auto mb-3" />
                  <p className="text-sm font-bold text-slate-200 mb-1">Eres el único usuario</p>
                  <p className="text-xs text-slate-400 mb-4">Invita a tu equipo para empezar a colaborar</p>
                  <button onClick={() => setActiveSection("invitations")} className="px-4 py-2 rounded-xl bg-indigo-500/20 border border-indigo-500/30 text-indigo-300 text-xs font-semibold hover:bg-indigo-500/30 transition-colors flex items-center gap-2 mx-auto">
                    <UserPlus size={13} />Invitar usuario
                  </button>
                </div>
              )}
            </div>
          </div>

          <div className="space-y-5">
            <div className="glass-card rounded-3xl p-5">
              <div className="flex items-center gap-3 mb-4">
                <div className="w-9 h-9 rounded-xl bg-violet-500/15 border border-violet-500/30 text-violet-400 flex items-center justify-center"><Shield size={17} /></div>
                <h2 className="text-sm font-bold text-slate-100">Roles y permisos</h2>
              </div>
              <div className="space-y-3">
                {ROLES.map(r => (
                  <div key={r.value} className="p-3 bg-slate-900/40 rounded-xl border border-white/[0.05]">
                    <div className="flex items-center gap-2 mb-1">
                      <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold border ${ROLE_COLORS[r.value].badge}`}><r.Icon size={9} />{r.label}</span>
                      <span className="text-[10px] font-mono text-slate-600">{r.value}</span>
                    </div>
                    <p className="text-[11px] text-slate-400 leading-relaxed">{r.desc}</p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {activeSection === "invitations" && (
        <div className="grid grid-cols-1 lg:grid-cols-[1fr_340px] gap-6">
          <div className="glass-card rounded-3xl p-5 sm:p-6">
            <div className="flex items-center gap-3 mb-5">
              <div className="w-9 h-9 rounded-xl bg-violet-500/15 border border-violet-500/30 text-violet-400 flex items-center justify-center"><Clock size={17} /></div>
              <div>
                <h2 className="text-base font-bold text-slate-100">Invitaciones pendientes</h2>
                <p className="text-xs text-slate-500">{invitations.length} invitación{invitations.length !== 1 ? "es" : ""}</p>
              </div>
              {invitations.length > 0 && <span className="ml-auto px-2 py-0.5 rounded-full bg-violet-500/15 border border-violet-500/30 text-violet-300 text-xs font-bold">{invitations.length}</span>}
            </div>

            {invitations.length === 0 ? (
              <div className="py-16 flex flex-col items-center text-center">
                <div className="w-16 h-16 rounded-3xl bg-violet-500/10 border border-violet-500/20 flex items-center justify-center mx-auto mb-4"><Mail size={28} className="text-violet-400" /></div>
                <p className="text-base font-bold text-slate-200 mb-2">Sin invitaciones pendientes</p>
                <p className="text-sm text-slate-400 mb-6">Cuando invites a alguien, aparecerá aquí hasta que acepte.</p>
                <button onClick={() => {}} className="flex items-center gap-2 px-4 py-2 rounded-xl bg-violet-500/15 border border-violet-500/30 text-violet-300 text-xs font-semibold hover:bg-violet-500/25 transition-colors">
                  <UserPlus size={13} />Generar invitación
                </button>
              </div>
            ) : (
              <div className="space-y-3">
                {invitations.map((inv: any) => {
                  const roleInfo = ROLES.find(r => r.value === inv.role) || ROLES[2]
                  const rc = ROLE_COLORS[inv.role] || ROLE_COLORS.customer
                  const expired = inv.expires_at && new Date(inv.expires_at) < new Date()
                  return (
                    <div key={inv.id} className={`p-4 rounded-2xl border flex items-center gap-4 ${expired ? "border-slate-700/50 bg-slate-900/20 opacity-60" : "border-white/[0.08] bg-slate-900/30"}`}>
                      <div className={`w-9 h-9 rounded-xl bg-gradient-to-br ${avatarColor(inv.email)} flex items-center justify-center text-white text-xs font-bold flex-shrink-0`}>{initials(inv.email)}</div>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap mb-0.5">
                          <span className="text-sm font-bold text-slate-200 truncate select-text">{inv.email}</span>
                          <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold border ${rc.badge}`}><roleInfo.Icon size={9} />{roleInfo.label}</span>
                          {expired ? <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-700/50 text-slate-400 border border-slate-700">Caducada</span> : <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-blue-500/10 text-blue-300 border border-blue-500/25">Pendiente</span>}
                        </div>
                        <div className="flex items-center gap-3 text-[11px] text-slate-500">
                          {inv.created_at && <span>{relTime(inv.created_at)}</span>}
                          {inv.expires_at && <span className={expired ? "text-red-400" : "text-slate-500"}>Caduca {futureDiff(inv.expires_at)}</span>}
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 flex-shrink-0">
                        {inv.invite_url && <button onClick={() => doCopy(inv.invite_url, `inv-${inv.id}`, "Enlace copiado")} className="p-1.5 text-slate-500 hover:text-indigo-400 hover:bg-indigo-500/10 rounded-lg transition-colors" title="Copiar enlace">{copiedKey === `inv-${inv.id}` ? <Check size={13} className="text-emerald-400" /> : <Copy size={13} />}</button>}
                        <button onClick={() => setConfirmAction({ type: "revoke", invId: inv.id, email: inv.email })} className="p-1.5 text-slate-500 hover:text-red-400 hover:bg-red-500/10 rounded-lg transition-colors" title="Revocar invitación"><Trash2 size={13} /></button>
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </div>

          <div className="space-y-5">
            <div className="glass-card rounded-3xl p-5">
              <div className="flex items-center justify-between mb-4">
                <div className="flex items-center gap-3">
                  <div className="w-9 h-9 rounded-xl bg-indigo-500/15 border border-indigo-500/30 text-indigo-400 flex items-center justify-center"><UserPlus size={17} /></div>
                  <div>
                    <h2 className="text-sm font-bold text-slate-100">Invitar nuevo usuario</h2>
                    <p className="text-xs text-slate-500">Enlace de un solo uso</p>
                  </div>
                </div>
                <InfoTooltip
                  title="Invitación de Un Solo Uso"
                  width={280}
                  text="Se genera un token criptográfico único con expiración. Al ser consumido para el registro, el enlace queda invalidado automáticamente y no puede reutilizarse."
                />
              </div>

              {generatedInvite ? (
                <div className="space-y-4 animate-in fade-in duration-300">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-2xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center"><CheckCircle2 size={20} className="text-emerald-400" /></div>
                    <div><p className="text-sm font-bold text-emerald-300">Invitación generada</p><p className="text-[11px] text-slate-400">El enlace es de un solo uso</p></div>
                  </div>
                  <div className="p-3 bg-slate-950/60 rounded-2xl border border-white/[0.06]">
                    <p className="text-[10px] text-slate-500 mb-1.5 font-semibold uppercase tracking-wider">Enlace de invitación</p>
                    <code className="text-[11px] font-mono text-indigo-300 break-all select-text leading-relaxed">{generatedInvite.url}</code>
                  </div>
                  <button onClick={() => { navigator.clipboard.writeText(generatedInvite.url); setInviteCopied(true); addToast("Enlace copiado", "success"); setTimeout(() => setInviteCopied(false), 2000) }} className={`w-full py-3 rounded-2xl text-sm font-bold flex items-center justify-center gap-2 transition-all ${inviteCopied ? "bg-emerald-500/20 border border-emerald-500/30 text-emerald-300" : "bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-500 hover:to-violet-500 text-white shadow-lg shadow-indigo-600/30 btn-shine-sweep"}`}>
                    {inviteCopied ? <><Check size={15} />Enlace copiado</> : <><Copy size={15} />Copiar enlace</>}
                  </button>
                  <button onClick={() => { setGeneratedInvite(null); setInviteCopied(false) }} className="w-full py-2 rounded-2xl text-xs font-semibold text-slate-400 hover:text-slate-200 bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.08] transition-all">Invitar a otra persona</button>
                </div>
              ) : (
                <form onSubmit={handleCreateInvite} className="space-y-4">
                  <div>
                    <label className="text-xs font-bold text-slate-300 block mb-2" htmlFor="invite-email">Correo electrónico</label>
                    <div className="relative">
                      <Mail size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500 pointer-events-none" />
                      <input id="invite-email" type="email" required value={inviteEmail} onChange={e => setInviteEmail(e.target.value)} placeholder="nuevo@ejemplo.com" aria-invalid={inviteEmail.length > 0 && (!emailValid(inviteEmail) || emailExists(inviteEmail))} className={`w-full bg-slate-950/60 border focus:ring-2 rounded-2xl pl-9 pr-4 py-3 text-sm text-slate-100 placeholder-slate-500 outline-none transition-all ${inviteEmail.length > 0 && (!emailValid(inviteEmail) || emailExists(inviteEmail)) ? "border-red-500/40 focus:border-red-500/60 focus:ring-red-500/15" : inviteEmail.length > 0 && emailValid(inviteEmail) ? "border-emerald-500/40 focus:border-emerald-500/60 focus:ring-emerald-500/15" : "border-white/[0.08] focus:border-indigo-500/60 focus:ring-indigo-500/15"}`} />
                    </div>
                    {inviteEmail.length > 0 && !emailValid(inviteEmail) && <p className="text-[11px] text-red-400 mt-1 flex items-center gap-1"><AlertCircle size={10} />Correo inválido</p>}
                    {emailValid(inviteEmail) && emailExists(inviteEmail) && <p className="text-[11px] text-amber-400 mt-1 flex items-center gap-1"><AlertTriangle size={10} />Ya existe un usuario o invitación con este correo</p>}
                  </div>
                  <div>
                    <label className="text-xs font-bold text-slate-300 block mb-2">Rol a asignar</label>
                    <div className="grid gap-2">
                      {ROLES.map(r => {
                        const sel = inviteRole === r.value
                        const rc2 = ROLE_COLORS[r.value]
                        return (
                          <button key={r.value} type="button" onClick={() => setInviteRole(r.value)} className={`text-left p-3 rounded-2xl border transition-all relative bg-slate-900/40 ${sel ? `${rc2.badge}` : "border-white/[0.06] hover:border-white/[0.12]"}`}>
                            <div className="flex items-center gap-2.5">
                              <div className={`w-7 h-7 rounded-lg border flex items-center justify-center flex-shrink-0 ${rc2.badge}`}><r.Icon size={13} /></div>
                              <div><p className="text-xs font-bold text-slate-200">{r.label}</p><p className="text-[10px] text-slate-500 mt-0.5 leading-relaxed">{r.desc}</p></div>
                            </div>
                            {sel && <div className="absolute top-2.5 right-2.5 w-4 h-4 rounded-full bg-indigo-500 flex items-center justify-center"><Check size={9} className="text-white" /></div>}
                          </button>
                        )
                      })}
                    </div>
                    {inviteRole === "admin" && <p className="text-[11px] text-amber-400 mt-2 flex items-center gap-1.5"><AlertTriangle size={11} />Los administradores tienen acceso total al sistema</p>}
                  </div>
                  <button type="submit" disabled={inviting || !emailValid(inviteEmail) || emailExists(inviteEmail)} title={!emailValid(inviteEmail) ? "Introduce un correo válido" : emailExists(inviteEmail) ? "Ya existe un usuario con este correo" : ""} className="w-full py-3 rounded-2xl text-sm font-bold text-white bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-500 hover:to-violet-500 shadow-lg shadow-indigo-600/30 transition-all flex items-center justify-center gap-2 disabled:opacity-40 disabled:cursor-not-allowed btn-shine-sweep active:scale-95">
                    {inviting ? <RefreshCw size={14} className="animate-spin" /> : <UserPlus size={14} />}
                    {inviting ? "Generando enlace…" : "Generar invitación"}
                  </button>
                </form>
              )}
            </div>
          </div>
        </div>
      )}

      {activeSection === "audit" && (
        <div className="glass-card rounded-3xl p-5 sm:p-6 space-y-5">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-xl bg-slate-700/50 border border-slate-700 text-slate-400 flex items-center justify-center"><FileText size={17} /></div>
              <div>
                <div className="flex items-center gap-1.5">
                  <h2 className="text-base font-bold text-slate-100">Registro de auditoría</h2>
                  <InfoTooltip title="Auditoría Inmutable" text="Historial de seguridad con registro de eventos de creación, apagado, modificación de cuotas y accesos al sistema." position="top" />
                </div>
                <p className="text-xs text-slate-500">{auditLogs.length} evento{auditLogs.length !== 1 ? "s" : ""} registrado{auditLogs.length !== 1 ? "s" : ""}</p>
              </div>
            </div>
            <div className="flex gap-2">
              <button onClick={() => setAuditView(auditView === "table" ? "timeline" : "table")} className={`p-2 rounded-xl transition-colors ${auditView === "table" ? "bg-indigo-500/20 text-indigo-400" : "text-slate-500 hover:text-slate-300 hover:bg-white/5"}`} title="Vista tabla"><List size={15} /></button>
              <button onClick={exportCsvAudit} disabled={filteredAudit.length === 0} className="flex items-center gap-2 px-3 py-2 rounded-xl glass-card border border-white/[0.08] text-slate-400 hover:text-slate-200 text-xs font-semibold transition-all active:scale-95 disabled:opacity-40" title="Exportar CSV"><Download size={13} /><span className="hidden sm:inline">CSV</span></button>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row gap-3">
            <div className="relative flex-1">
              <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500 pointer-events-none" />
              <input value={auditSearch} onChange={e => setAuditSearch(e.target.value)} placeholder="Buscar acción, recurso, ID…" className="w-full bg-slate-950/60 border border-white/[0.08] focus:border-indigo-500/60 focus:ring-2 focus:ring-indigo-500/15 rounded-2xl pl-9 pr-8 py-2.5 text-xs text-slate-200 placeholder-slate-500 outline-none transition-all" />
              {auditSearch && <button onClick={() => setAuditSearch("")} className="absolute right-2.5 top-1/2 -translate-y-1/2 p-0.5 text-slate-500 hover:text-slate-300"><X size={13} /></button>}
            </div>
            <div className="flex gap-2 flex-wrap">
              {["all","instance","backup","user","quota"].map(f => (
                <button key={f} onClick={() => setAuditFilter(f)} className={`px-3 py-2 rounded-xl text-xs font-semibold border transition-all ${auditFilter === f ? "bg-indigo-500/20 text-indigo-300 border-indigo-500/40" : "bg-slate-900/40 text-slate-400 border-white/[0.06] hover:border-white/10 hover:text-slate-300"}`}>
                  {({ all: "Todos", instance: "Instancias", backup: "Backups", user: "Usuarios", quota: "Cuotas" } as any)[f]}
                </button>
              ))}
            </div>
          </div>

          {auditLogs.length === 0 ? (
            <div className="py-16 flex flex-col items-center text-center">
              <div className="w-16 h-16 rounded-3xl bg-slate-800/50 border border-slate-700/50 flex items-center justify-center mx-auto mb-4"><FileText size={28} className="text-slate-500" /></div>
              <p className="text-base font-bold text-slate-300 mb-2">Sin actividad registrada</p>
              <p className="text-sm text-slate-500 max-w-sm leading-relaxed">Las acciones importantes del sistema quedarán registradas aquí automáticamente.</p>
            </div>
          ) : filteredAudit.length === 0 ? (
            <div className="py-10 flex flex-col items-center text-center">
              <Search size={24} className="text-slate-600 mb-3" />
              <p className="text-sm font-semibold text-slate-300 mb-1">Sin resultados</p>
              <p className="text-xs text-slate-500 mb-4">No hay eventos con estos filtros</p>
              <button onClick={() => { setAuditSearch(""); setAuditFilter("all") }} className="text-xs text-indigo-400 hover:text-indigo-300 underline underline-offset-2">Limpiar filtros</button>
            </div>
          ) : auditView === "timeline" ? (
            <div className="space-y-4 max-h-[28rem] overflow-y-auto pr-1">
              {filteredAudit.map((log: any, idx: number) => {
                const { Icon: AIcon, color: aColor } = auditIcon(log.action)
                return (
                  <div key={log.id} className="flex gap-4 relative">
                    {idx < filteredAudit.length - 1 && <div className="absolute left-4 top-9 bottom-0 w-px bg-white/[0.06]" />}
                    <div className={`w-9 h-9 rounded-xl bg-slate-900/60 border border-white/[0.08] flex items-center justify-center flex-shrink-0 z-10 ${aColor}`}><AIcon size={16} /></div>
                    <div className="flex-1 pb-4">
                      <p className="text-xs font-bold text-slate-200">{actionLabel(log.action)}</p>
                      {log.target_type && <p className="text-[11px] text-slate-500 mt-0.5">{log.target_type} {log.target_id ? `#${log.target_id}` : ""}</p>}
                      <p className="text-[10px] font-mono text-slate-600 mt-1">{new Date(log.created_at).toLocaleString("es-ES")}</p>
                    </div>
                  </div>
                )
              })}
            </div>
          ) : (
            <div className="space-y-2 max-h-[28rem] overflow-y-auto pr-1">
              {filteredAudit.map((log: any) => {
                const { Icon: AIcon, color: aColor } = auditIcon(log.action)
                return (
                  <div key={log.id} className="flex items-center gap-4 px-4 py-3 rounded-2xl border border-white/[0.06] bg-slate-900/30 hover:border-white/[0.10] hover:bg-slate-900/50 transition-all">
                    <div className={`w-8 h-8 rounded-xl bg-slate-900/60 border border-white/[0.08] flex items-center justify-center flex-shrink-0 ${aColor}`}><AIcon size={14} /></div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-xs font-bold text-slate-200">{actionLabel(log.action)}</span>
                        {log.target_type && <span className="text-[11px] text-slate-500">{log.target_type} {log.target_id ? `#${log.target_id}` : ""}</span>}
                      </div>
                    </div>
                    <span className="text-[10px] font-mono text-slate-500 flex-shrink-0 tabular-nums">{new Date(log.created_at).toLocaleString("es-ES")}</span>
                  </div>
                )
              })}
            </div>
          )}
        </div>
      )}

      {editingUserId && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-md animate-in fade-in duration-200" onClick={e => { if (e.target === e.currentTarget) setEditingUserId(null) }}>
          <div className="w-full max-w-sm glass-card rounded-3xl p-6 border border-indigo-500/25 shadow-2xl shadow-indigo-500/10 space-y-5 animate-in zoom-in-95 duration-150 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-2xl bg-indigo-500/15 border border-indigo-500/30 text-indigo-400 flex items-center justify-center"><MemoryStick size={18} /></div>
                <div>
                  <h3 className="text-base font-bold text-slate-100">Cuotas de usuario</h3>
                  <p className="text-xs text-slate-400 truncate max-w-44 select-text">{editingUser?.email || `#${editingUserId}`}</p>
                </div>
              </div>
              <button onClick={() => setEditingUserId(null)} className="p-1.5 text-slate-500 hover:text-slate-300 rounded-lg hover:bg-white/5 transition-colors"><X size={16} /></button>
            </div>

            <div className="space-y-4">
              {[
                { key: "max_instances", label: "Máximo de instancias", max: 50, unit: "" },
                { key: "max_vcpu", label: "Máximo vCPU", max: 128, unit: " vCPU" },
                { key: "max_memory_gib", label: "Máxima RAM", max: 256, unit: " GiB" },
                { key: "max_disk_gib", label: "Máximo disco", max: 2000, unit: " GiB" },
              ].map(field => {
                const val = quotaFields[field.key as keyof typeof quotaFields]
                return (
                  <div key={field.key}>
                    <div className="flex justify-between mb-2">
                      <label className="text-xs font-bold text-slate-300">{field.label}</label>
                      <span className="text-xs font-bold text-indigo-300 tabular-nums">{val}{field.unit}</span>
                    </div>
                    <input
                      type="range"
                      min={1}
                      max={field.max}
                      value={val}
                      onChange={e => setQuotaFields(p => ({ ...p, [field.key]: Number(e.target.value) }))}
                      className="w-full h-2 bg-slate-800 rounded-full appearance-none cursor-pointer accent-indigo-500"
                      aria-label={field.label}
                      role="slider"
                      aria-valuenow={val}
                      aria-valuemin={1}
                      aria-valuemax={field.max}
                    />
                    <input
                      type="number"
                      min={1}
                      max={field.max}
                      value={val}
                      onChange={e => setQuotaFields(p => ({ ...p, [field.key]: Math.max(1, Math.min(field.max, Number(e.target.value) || 1)) }))}
                      className="mt-2 w-full bg-slate-950/60 border border-white/[0.08] focus:border-indigo-500/60 focus:ring-2 focus:ring-indigo-500/15 rounded-xl px-3 py-2 text-sm text-slate-100 outline-none transition-all tabular-nums"
                      aria-label={`Valor numérico ${field.label}`}
                    />
                  </div>
                )
              })}
            </div>

            <div className="flex gap-3 pt-2">
              <button onClick={() => setEditingUserId(null)} className="flex-1 py-2.5 rounded-2xl text-sm font-semibold text-slate-400 bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.08] transition-all">Cancelar</button>
              <button onClick={handleUpdateQuota} disabled={savingQuota} className="flex-1 py-2.5 rounded-2xl text-sm font-bold text-white bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-500 hover:to-violet-500 shadow-lg shadow-indigo-600/30 transition-all flex items-center justify-center gap-2 disabled:opacity-50 btn-shine-sweep active:scale-95">
                {savingQuota ? <RefreshCw size={14} className="animate-spin" /> : <Check size={14} />}
                {savingQuota ? "Guardando…" : "Guardar"}
              </button>
            </div>
          </div>
        </div>
      )}

      {confirmAction && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-md animate-in fade-in duration-200">
          <div className={`w-full max-w-sm glass-card rounded-3xl p-6 border shadow-2xl animate-in zoom-in-95 duration-150 space-y-4 ${confirmAction.type === "status" && confirmAction.newVal === false ? "border-red-500/25 shadow-red-500/10" : confirmAction.type === "revoke" ? "border-red-500/25 shadow-red-500/10" : "border-indigo-500/25"}`}>
            <div className="flex items-center gap-3">
              <div className={`w-10 h-10 rounded-2xl flex items-center justify-center flex-shrink-0 border ${confirmAction.type === "revoke" || (confirmAction.type === "status" && !confirmAction.newVal) ? "bg-red-500/15 border-red-500/30 text-red-400" : "bg-indigo-500/15 border-indigo-500/30 text-indigo-400"}`}>
                {confirmAction.type === "status" ? (confirmAction.newVal ? <UserCheck size={18} /> : <UserX size={18} />) : confirmAction.type === "revoke" ? <Trash2 size={18} /> : <Shield size={18} />}
              </div>
              <div>
                <h3 className="text-base font-bold text-slate-100">
                  {confirmAction.type === "status" ? (confirmAction.newVal ? "Reactivar usuario" : "Suspender usuario") : confirmAction.type === "revoke" ? "Revocar invitación" : `Cambiar rol a ${confirmAction.label}`}
                </h3>
                <p className="text-xs text-slate-400">{confirmAction.email}</p>
              </div>
            </div>
            <p className="text-sm text-slate-300 leading-relaxed">
              {confirmAction.type === "status" && !confirmAction.newVal && "El usuario no podrá iniciar sesión. Sus instancias seguirán existiendo pero no podrá acceder a ellas."}
              {confirmAction.type === "status" && confirmAction.newVal && "El usuario podrá volver a iniciar sesión y acceder a sus instancias."}
              {confirmAction.type === "revoke" && "El enlace de invitación dejará de ser válido. Deberás generar uno nuevo si quieres invitar a este correo."}
              {confirmAction.type === "role" && `El usuario obtendrá los permisos del rol ${confirmAction.label}. Los cambios son inmediatos.`}
            </p>
            <div className="flex gap-3">
              <button onClick={() => { setConfirmAction(null); setConfirmInput("") }} className="flex-1 py-2.5 rounded-2xl text-sm font-semibold text-slate-400 bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.08] transition-all">Cancelar</button>
              <button onClick={doConfirm} disabled={actionLoading} className={`flex-1 py-2.5 rounded-2xl text-sm font-bold text-white shadow-lg transition-all flex items-center justify-center gap-2 disabled:opacity-50 active:scale-95 ${confirmAction.type === "revoke" || (confirmAction.type === "status" && !confirmAction.newVal) ? "bg-red-600 hover:bg-red-500 shadow-red-600/30" : "bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-500 hover:to-violet-500 shadow-indigo-600/30 btn-shine-sweep"}`}>
                {actionLoading ? <RefreshCw size={14} className="animate-spin" /> : <Check size={14} />}
                Confirmar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}