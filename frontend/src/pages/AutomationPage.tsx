import React, { useState, useEffect, useMemo, useRef, useCallback } from "react"
import { api, Instance } from "../lib/api"
import {
  Zap, RefreshCw, Plus, Trash2, CheckCircle2, Bell, AlertTriangle,
  Clock, Search, X, Check, Copy, ChevronDown, ChevronUp,
  Shield, Info, Server, HardDrive, Activity, Calendar, ArrowUpRight,
  List, LayoutGrid, Sparkles, AlertCircle, RotateCcw, Archive
} from "lucide-react"
import { InfoTooltip } from "../components/InfoTooltip"

interface ToastMsg { id: string; text: string; type: "success" | "info" | "warning" | "error" }

interface Props {
  onNavigateTab?: (tab: string) => void
  onSelectInstance?: (id: number) => void
}

const TASK_TYPES = [
  { value: "backup", label: "Backup de instancia", icon: Archive, color: "indigo", desc: "Copia completa qcow2 con verificación SHA-256" },
  { value: "snapshot", label: "Snapshot de instancia", icon: HardDrive, color: "violet", desc: "Captura el estado actual del disco" },
  { value: "reconcile", label: "Reconciliación de nodo", icon: RotateCcw, color: "blue", desc: "Sincroniza el estado del nodo con la base de datos" },
  { value: "health_check", label: "Verificación de salud", icon: Activity, color: "emerald", desc: "Revisa el estado general del nodo y sus instancias" },
]

const CRON_PRESETS = [
  { label: "Cada 15 min", cron: "*/15 * * * *" },
  { label: "Cada hora", cron: "0 * * * *" },
  { label: "Cada día (03:00)", cron: "0 3 * * *" },
  { label: "Lunes 08:00", cron: "0 8 * * 1" },
  { label: "Mes (día 1)", cron: "0 3 1 * *" },
]

function parseCronHuman(expr: string): string {
  if (!expr || expr.trim() === "") return "Expresión vacía"
  const parts = expr.trim().split(/\s+/)
  if (parts.length !== 5) return "Expresión inválida (se esperan 5 campos)"
  const [min, hour, dom, month, dow] = parts
  try {
    if (min.startsWith("*/") && hour === "*" && dom === "*" && month === "*" && dow === "*") {
      return `Cada ${min.replace("*/", "")} minutos`
    }
    if (min === "0" && hour.startsWith("*/") && dom === "*" && month === "*" && dow === "*") {
      return `Cada ${hour.replace("*/", "")} horas`
    }
    if (min === "*" && hour === "*" && dom === "*" && month === "*" && dow === "*") return "Cada minuto"
    const isDaily = dom === "*" && month === "*" && dow === "*"
    const isWeekly = dom === "*" && month === "*" && dow !== "*" && !dow.includes(",")
    const isMonthly = dom !== "*" && !dom.startsWith("*/") && month === "*" && dow === "*"
    if (isDaily && min !== "*" && hour !== "*") {
      return `Todos los días a las ${hour.padStart(2, "0")}:${min.padStart(2, "0")}`
    }
    if (isWeekly && min !== "*" && hour !== "*") {
      const days = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"]
      const idx = parseInt(dow)
      return `Cada ${isNaN(idx) ? dow : days[idx] || dow} a las ${hour.padStart(2, "0")}:${min.padStart(2, "0")}`
    }
    if (isMonthly && min !== "*" && hour !== "*") {
      return `El día ${dom} de cada mes a las ${hour.padStart(2, "0")}:${min.padStart(2, "0")}`
    }
    return `Cron: ${expr}`
  } catch {
    return "Expresión inválida"
  }
}

function validateCron(expr: string): { valid: boolean; msg: string } {
  if (!expr.trim()) return { valid: false, msg: "La expresión no puede estar vacía" }
  const parts = expr.trim().split(/\s+/)
  if (parts.length !== 5) return { valid: false, msg: "Se esperan exactamente 5 campos separados por espacio" }
  const ranges = [[0, 59], [0, 23], [1, 31], [1, 12], [0, 7]]
  for (let i = 0; i < 5; i++) {
    const p = parts[i]
    if (p === "*") continue
    if (p.startsWith("*/")) {
      const n = parseInt(p.slice(2))
      if (isNaN(n) || n < 1) return { valid: false, msg: `Campo ${i + 1}: el intervalo debe ser positivo` }
      continue
    }
    if (p.includes(",")) {
      const ok = p.split(",").every(v => { const n = parseInt(v); return !isNaN(n) && n >= ranges[i][0] && n <= ranges[i][1] })
      if (!ok) return { valid: false, msg: `Campo ${i + 1}: valor fuera de rango (${ranges[i][0]}-${ranges[i][1]})` }
      continue
    }
    if (p.includes("-")) {
      const [a, b] = p.split("-").map(Number)
      if (isNaN(a) || isNaN(b) || a > b || a < ranges[i][0] || b > ranges[i][1]) {
        return { valid: false, msg: `Campo ${i + 1}: rango inválido (${ranges[i][0]}-${ranges[i][1]})` }
      }
      continue
    }
    const n = parseInt(p)
    if (isNaN(n) || n < ranges[i][0] || n > ranges[i][1]) {
      return { valid: false, msg: `Campo ${i + 1}: ${p} fuera de rango (${ranges[i][0]}-${ranges[i][1]})` }
    }
  }
  return { valid: true, msg: "Expresión válida" }
}

function matchField(field: string, val: number, minV: number): boolean {
  if (field === "*") return true
  if (field.startsWith("*/")) return (val - minV) % parseInt(field.slice(2)) === 0
  if (field.includes(",")) return field.split(",").map(Number).includes(val)
  if (field.includes("-")) { const [a, b] = field.split("-").map(Number); return val >= a && val <= b }
  const n = parseInt(field)
  if (field === "7" && val === 0) return true
  return !isNaN(n) && n === val
}

function getNextExecutions(expr: string, count = 5): Date[] {
  if (!validateCron(expr).valid) return []
  const [minP, hourP, , , dowP] = expr.trim().split(/\s+/)
  const results: Date[] = []
  const cur = new Date()
  cur.setSeconds(0, 0)
  cur.setMinutes(cur.getMinutes() + 1)
  let iters = 0
  while (results.length < count && iters < 60 * 24 * 400) {
    iters++
    if (matchField(minP, cur.getMinutes(), 0) && matchField(hourP, cur.getHours(), 0) && matchField(dowP, cur.getDay(), 0)) {
      results.push(new Date(cur))
    }
    cur.setMinutes(cur.getMinutes() + 1)
  }
  return results
}

function relTime(d: Date): string {
  const s = Math.floor((Date.now() - d.getTime()) / 1000)
  if (s < 60) return "hace unos segundos"
  if (s < 3600) return `hace ${Math.floor(s / 60)} min`
  if (s < 86400) return `hace ${Math.floor(s / 3600)} h`
  return `hace ${Math.floor(s / 86400)} d`
}

function futureRelTime(d: Date): string {
  const s = Math.floor((d.getTime() - Date.now()) / 1000)
  if (s < 60) return "en menos de 1 min"
  if (s < 3600) return `en ${Math.floor(s / 60)} min`
  if (s < 86400) return `en ${Math.floor(s / 3600)} h ${Math.floor((s % 3600) / 60)} min`
  return `en ${Math.floor(s / 86400)} d`
}

export const AutomationPage: React.FC<Props> = ({ onNavigateTab }) => {
  const [alerts, setAlerts] = useState<any[]>([])
  const [tasks, setTasks] = useState<any[]>([])
  const [notifications, setNotifications] = useState<any[]>([])
  const [instances, setInstances] = useState<Instance[]>([])
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [justRefreshed, setJustRefreshed] = useState(false)
  const [secondsAgo, setSecondsAgo] = useState(0)
  const [lastUpdated, setLastUpdated] = useState<Date>(new Date())
  const [toasts, setToasts] = useState<ToastMsg[]>([])

  const [search, setSearch] = useState("")
  const [statusFilter, setStatusFilter] = useState("all")
  const [viewMode, setViewMode] = useState<"list" | "grid">("list")
  const [expandedId, setExpandedId] = useState<number | null>(null)
  const [copiedId, setCopiedId] = useState<string | null>(null)

  const [panelOpen, setPanelOpen] = useState(false)
  const [taskName, setTaskName] = useState("")
  const [taskType, setTaskType] = useState("backup")
  const [targetId, setTargetId] = useState("")
  const [targetSearch, setTargetSearch] = useState("")
  const [dropOpen, setDropOpen] = useState(false)
  const [cronMode, setCronMode] = useState<"simple" | "advanced">("simple")
  const [cronExpr, setCronExpr] = useState("0 3 * * *")
  const [selPreset, setSelPreset] = useState("0 3 * * *")
  const [creating, setCreating] = useState(false)

  const [delConfirm, setDelConfirm] = useState<{ id: number; name: string } | null>(null)
  const [delInput, setDelInput] = useState("")
  const [deleting, setDeleting] = useState(false)
  const [notifFilter, setNotifFilter] = useState<"all" | "unread">("all")

  const searchRef = useRef<HTMLInputElement>(null)

  const addToast = useCallback((text: string, type: ToastMsg["type"] = "info") => {
    const id = Math.random().toString(36).slice(2, 9)
    setToasts(p => [...p, { id, text, type }])
    setTimeout(() => setToasts(p => p.filter(t => t.id !== id)), 3400)
  }, [])

  const fetchData = async (manual = false) => {
    if (manual) setRefreshing(true)
    try {
      const [aList, tList, nList, iList] = await Promise.all([
        api.automation.alerts().catch(() => []),
        api.automation.tasks().catch(() => []),
        api.automation.notifications().catch(() => []),
        api.instances.list().catch(() => [])
      ])
      setAlerts(aList); setTasks(tList); setNotifications(nList); setInstances(iList)
      setLastUpdated(new Date()); setSecondsAgo(0)
      if (manual) {
        setJustRefreshed(true)
        setTimeout(() => setJustRefreshed(false), 1500)
        addToast("Datos sincronizados correctamente", "success")
      }
    } catch { addToast("Error al conectar con la API", "error") }
    finally { setLoading(false); if (manual) setRefreshing(false) }
  }

  useEffect(() => { fetchData() }, [])

  useEffect(() => {
    const t = setInterval(() => setSecondsAgo(p => p + 1), 1000)
    return () => clearInterval(t)
  }, [lastUpdated])

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key === "/" && document.activeElement !== searchRef.current && !panelOpen) {
        e.preventDefault(); searchRef.current?.focus()
      }
      if (e.key === "n" && !panelOpen && document.activeElement === document.body) {
        e.preventDefault(); setPanelOpen(true)
      }
      if (e.key === "Escape" && panelOpen) setPanelOpen(false)
    }
    window.addEventListener("keydown", handler)
    return () => window.removeEventListener("keydown", handler)
  }, [panelOpen])

  const instMap = useMemo(() => {
    const m = new Map<number, Instance>()
    instances.forEach(i => m.set(i.id, i))
    return m
  }, [instances])

  const filtInst = useMemo(() => {
    const q = targetSearch.toLowerCase()
    return q ? instances.filter(i => i.name.toLowerCase().includes(q) || String(i.id).includes(q)) : instances
  }, [instances, targetSearch])

  const filtTasks = useMemo(() => {
    const q = search.toLowerCase()
    return tasks.filter(t => {
      const mq = !q || t.name?.toLowerCase().includes(q) || t.task_type?.toLowerCase().includes(q) || String(t.target_id).includes(q)
      const ms = statusFilter === "all" || t.status === statusFilter
      return mq && ms
    })
  }, [tasks, search, statusFilter])

  const cronVal = useMemo(() => validateCron(cronExpr), [cronExpr])
  const cronHuman = useMemo(() => parseCronHuman(cronExpr), [cronExpr])
  const nextExecs = useMemo(() => cronVal.valid ? getNextExecutions(cronExpr, 5) : [], [cronExpr, cronVal.valid])

  const unread = notifications.filter(n => !n.is_read).length
  const selInst = instances.find(i => String(i.id) === targetId)
  const needsInst = taskType === "backup" || taskType === "snapshot"

  const nextTask = useMemo(() => {
    let best: { t: any; d: Date } | null = null
    for (const t of tasks) {
      if (!t.cron_expression) continue
      const ns = getNextExecutions(t.cron_expression, 1)
      if (ns.length > 0 && (!best || ns[0] < best.d)) best = { t, d: ns[0] }
    }
    return best
  }, [tasks])

  const filtNotifs = notifFilter === "unread" ? notifications.filter(n => !n.is_read) : notifications

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!cronVal.valid) { addToast("Corrige la expresión cron antes de continuar", "error"); return }
    if (needsInst && !targetId) { addToast("Selecciona una instancia de destino", "error"); return }
    setCreating(true)
    try {
      await api.automation.createTask({ name: taskName, task_type: taskType, target_id: targetId, cron_expression: cronExpr })
      addToast(`Tarea "${taskName}" programada correctamente`, "success")
      setPanelOpen(false); setTaskName(""); setTargetId(""); setTargetSearch(""); setCronExpr("0 3 * * *")
      await fetchData()
    } catch (err: any) { addToast(err.message || "Error al crear la tarea", "error") }
    finally { setCreating(false) }
  }

  const handleDel = async () => {
    if (!delConfirm) return
    setDeleting(true)
    try {
      await api.automation.deleteTask(delConfirm.id)
      addToast(`Tarea "${delConfirm.name}" eliminada`, "warning")
      setDelConfirm(null); setDelInput(""); await fetchData()
    } catch (err: any) { addToast(err.message || "Error al eliminar", "error") }
    finally { setDeleting(false) }
  }

  const handleMarkRead = async (id: number) => {
    try {
      await api.automation.markNotificationRead(id)
      setNotifications(p => p.map(n => n.id === id ? { ...n, is_read: true } : n))
      addToast("Notificación marcada como leída", "info")
    } catch {}
  }

  const handleMarkAllRead = async () => {
    await Promise.all(notifications.filter(n => !n.is_read).map(n => api.automation.markNotificationRead(n.id).catch(() => {})))
    setNotifications(p => p.map(n => ({ ...n, is_read: true })))
    addToast("Todas marcadas como leídas", "success")
  }

  const doCopy = (text: string, key: string, msg = "Copiado") => {
    navigator.clipboard.writeText(text); setCopiedId(key); addToast(msg, "info")
    setTimeout(() => setCopiedId(null), 2000)
  }

  const loadPreset = (cron: string) => { setCronExpr(cron); setSelPreset(cron); setCronMode("simple") }

  const typeInfo = (type: string) => TASK_TYPES.find(t => t.value === type) || TASK_TYPES[0]

  const statusBadge = (status: string) => {
    if (!status || status === "active") return { label: "Activa", cls: "bg-emerald-500/15 text-emerald-300 border-emerald-500/30", dot: "bg-emerald-400 animate-pulse" }
    if (status === "paused") return { label: "Pausada", cls: "bg-slate-700/50 text-slate-400 border-slate-600/50", dot: "bg-slate-500" }
    if (status === "running") return { label: "En ejecución", cls: "bg-amber-500/15 text-amber-300 border-amber-500/30", dot: "bg-amber-400" }
    if (status === "error" || status === "failed") return { label: "Con error", cls: "bg-red-500/15 text-red-300 border-red-500/30", dot: "bg-red-400 animate-pulse" }
    return { label: status, cls: "bg-slate-700/50 text-slate-400 border-slate-600/50", dot: "bg-slate-500" }
  }

  const alertStyle = (sev: string) => {
    if (sev === "critical") return { cls: "bg-red-950/30 border-red-500/40", badge: "bg-red-500/20 text-red-300 border-red-500/30", label: "Crítica", Icon: AlertCircle, ic: "text-red-400" }
    if (sev === "warning" || !sev) return { cls: "bg-amber-950/20 border-amber-500/30", badge: "bg-amber-500/15 text-amber-300 border-amber-500/30", label: "Advertencia", Icon: AlertTriangle, ic: "text-amber-400" }
    return { cls: "bg-blue-950/20 border-blue-500/30", badge: "bg-blue-500/15 text-blue-300 border-blue-500/30", label: "Info", Icon: Info, ic: "text-blue-400" }
  }

  const colors: Record<string, { bg: string; text: string; border: string }> = {
    violet: { bg: "bg-violet-500/15", text: "text-violet-400", border: "border-violet-500/30" },
    indigo: { bg: "bg-indigo-500/15", text: "text-indigo-400", border: "border-indigo-500/30" },
    emerald: { bg: "bg-emerald-500/15", text: "text-emerald-400", border: "border-emerald-500/30" },
    amber: { bg: "bg-amber-500/15", text: "text-amber-400", border: "border-amber-500/30" },
    blue: { bg: "bg-blue-500/15", text: "text-blue-400", border: "border-blue-500/30" },
    slate: { bg: "bg-slate-700/30", text: "text-slate-400", border: "border-slate-700/50" },
  }

  if (loading) {
    return (
      <div className="space-y-6 animate-in fade-in duration-300 pb-16">
        <div className="h-8 w-52 rounded-2xl bg-white/5 animate-pulse" />
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {[0,1,2,3].map(i => <div key={i} className="h-28 rounded-3xl bg-white/[0.04] animate-pulse border border-white/[0.06]" />)}
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-[1fr_380px] gap-6">
          <div className="space-y-3">{[0,1,2].map(i => <div key={i} className="h-20 rounded-2xl bg-white/[0.04] animate-pulse border border-white/[0.06]" />)}</div>
          <div className="space-y-4">
            <div className="h-48 rounded-3xl bg-white/[0.04] animate-pulse border border-white/[0.06]" />
            <div className="h-36 rounded-3xl bg-white/[0.04] animate-pulse border border-white/[0.06]" />
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="space-y-6 animate-in fade-in duration-300 pb-20">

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
        <div className="absolute top-0 right-0 w-96 h-96 bg-gradient-to-br from-violet-500/10 via-indigo-500/5 to-transparent rounded-full blur-3xl pointer-events-none" />
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-5 relative z-10">
          <div className="flex items-start gap-4">
            <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-violet-500/25 to-indigo-500/20 border border-violet-500/30 text-violet-400 flex items-center justify-center flex-shrink-0 shadow-lg shadow-violet-500/10">
              <Zap size={22} />
            </div>
            <div>
              <div className="flex items-center gap-3 flex-wrap">
                <h1 className="text-2xl font-bold bg-gradient-to-r from-slate-100 to-slate-300 bg-clip-text text-transparent">Automatización y Alertas</h1>
                <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-500/10 border border-emerald-500/25 text-[11px] text-emerald-400 font-semibold">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                  EN VIVO · hace {secondsAgo}s
                </div>
              </div>
              <div className="flex items-center gap-2 mt-1.5">
                <p className="text-sm text-slate-400">Programa tareas recurrentes y mantente al tanto de lo que necesita atención</p>
                <InfoTooltip
                  title="Expresiones Cron"
                  width={300}
                  content={
                    <div className="space-y-1.5 text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed">
                      <p>Define cuándo se ejecuta una tarea con 5 campos estándar:</p>
                      <code className="block my-1 text-[10px] font-mono text-indigo-700 dark:text-violet-300 bg-slate-100 dark:bg-slate-950/60 rounded-lg px-2.5 py-1.5 border border-slate-200 dark:border-white/10">MIN HORA DÍA MES DÍA-SEM</code>
                      <p>Ejemplo: <code className="text-emerald-600 dark:text-emerald-400 font-mono">0 3 * * *</code> = todos los días a las 03:00</p>
                    </div>
                  }
                />
              </div>
            </div>
          </div>
          <div className="flex items-center gap-3 flex-shrink-0">
            <button onClick={() => fetchData(true)} disabled={refreshing} className="flex items-center gap-2 px-4 py-2.5 rounded-2xl glass-card border border-white/[0.10] text-slate-300 hover:text-white hover:border-white/20 text-xs font-semibold transition-all active:scale-95 disabled:opacity-50">
              {justRefreshed ? <Check size={14} className="text-emerald-400" /> : <RefreshCw size={14} className={refreshing ? "animate-spin" : ""} />}
              <span>{justRefreshed ? "Actualizado" : "Refrescar"}</span>
            </button>
            <button onClick={() => setPanelOpen(true)} className="btn-shine-sweep flex items-center gap-2 px-5 py-2.5 rounded-2xl bg-gradient-to-r from-violet-600 to-indigo-600 hover:from-violet-500 hover:to-indigo-500 text-white text-xs font-bold shadow-lg shadow-indigo-600/30 hover:shadow-indigo-600/50 transition-all active:scale-95">
              <Plus size={15} />
              <span>Nueva tarea</span>
              <span className="text-violet-300/60 text-[10px] font-normal ml-0.5">N</span>
            </button>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          { Icon: Zap, label: "Tareas activas", color: "violet", val: tasks.filter(t => !t.status || t.status === "active").length, sub: `de ${tasks.length} total${tasks.length !== 1 ? "es" : ""}`, onClick: () => setStatusFilter("all") },
          { Icon: Clock, label: "Próxima ejecución", color: "indigo", val: nextTask ? futureRelTime(nextTask.d) : "—", sub: nextTask?.t?.name || "Sin tareas", isText: true, onClick: () => {} },
          { Icon: Shield, label: "Alertas activas", color: alerts.length === 0 ? "emerald" : "amber", val: alerts.length, sub: alerts.length === 0 ? "Sistema en orden" : `${alerts.length} alerta${alerts.length !== 1 ? "s" : ""}`, onClick: () => {} },
          { Icon: Bell, label: "Sin leer", color: unread === 0 ? "slate" : "violet", val: unread, sub: `de ${notifications.length} notificación${notifications.length !== 1 ? "es" : ""}`, onClick: () => setNotifFilter("unread") }
        ].map((kpi, i) => {
          const c = colors[kpi.color] || colors.slate
          return (
            <button key={i} onClick={kpi.onClick} className="glass-card rounded-3xl p-5 text-left hover:-translate-y-0.5 transition-all duration-300 active:scale-95">
              <div className={`w-9 h-9 rounded-xl ${c.bg} border ${c.border} ${c.text} flex items-center justify-center mb-3`}>
                <kpi.Icon size={17} />
              </div>
              <p className={`font-bold tabular-nums text-slate-100 ${kpi.isText ? "text-sm" : "text-xl"}`}>{kpi.val}</p>
              <p className="text-[11px] text-slate-500 mt-0.5 font-medium">{kpi.label}</p>
              <p className="text-[11px] text-slate-400 mt-1 truncate">{kpi.sub}</p>
            </button>
          )
        })}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-[1fr_380px] gap-6">

        <div className="glass-card rounded-3xl p-5 sm:p-6">
          <div className="flex items-center justify-between mb-5">
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-xl bg-indigo-500/15 border border-indigo-500/30 text-indigo-400 flex items-center justify-center"><Calendar size={17} /></div>
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="text-base font-bold text-slate-100">Tareas programadas</h2>
                  <InfoTooltip title="Tareas Programadas" text="Automatizaciones periódicas que ejecutan respaldos, snapshots y revisiones de salud de acuerdo a la sintaxis Cron." position="top" />
                </div>
                <p className="text-xs text-slate-500">{tasks.length} tarea{tasks.length !== 1 ? "s" : ""} configurada{tasks.length !== 1 ? "s" : ""}</p>
              </div>
            </div>
            <div className="flex gap-1.5">
              <button onClick={() => setViewMode("list")} className={`p-2 rounded-xl transition-colors ${viewMode === "list" ? "bg-indigo-500/20 text-indigo-400" : "text-slate-500 hover:text-slate-300 hover:bg-white/5"}`} title="Lista"><List size={15} /></button>
              <button onClick={() => setViewMode("grid")} className={`p-2 rounded-xl transition-colors ${viewMode === "grid" ? "bg-indigo-500/20 text-indigo-400" : "text-slate-500 hover:text-slate-300 hover:bg-white/5"}`} title="Cuadrícula"><LayoutGrid size={15} /></button>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row gap-3 mb-5">
            <div className="relative flex-1">
              <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500 pointer-events-none" />
              <input ref={searchRef} value={search} onChange={e => setSearch(e.target.value)} placeholder="Buscar tareas… /" className="w-full bg-slate-950/60 border border-white/[0.08] focus:border-indigo-500/60 focus:ring-2 focus:ring-indigo-500/15 rounded-2xl pl-9 pr-8 py-2.5 text-xs text-slate-200 placeholder-slate-500 outline-none transition-all" />
              {search && <button onClick={() => setSearch("")} className="absolute right-2.5 top-1/2 -translate-y-1/2 p-0.5 text-slate-500 hover:text-slate-300 transition-colors"><X size={13} /></button>}
            </div>
            <div className="flex gap-2 flex-wrap">
              {["all","active","paused","error"].map(f => (
                <button key={f} onClick={() => setStatusFilter(f)} className={`px-3 py-2 rounded-xl text-xs font-semibold border transition-all ${statusFilter === f ? "bg-indigo-500/20 text-indigo-300 border-indigo-500/40" : "bg-slate-900/40 text-slate-400 border-white/[0.06] hover:border-white/10 hover:text-slate-300"}`}>
                  {({all:"Todas",active:"Activas",paused:"Pausadas",error:"Con error"} as any)[f]}
                </button>
              ))}
            </div>
          </div>

          {filtTasks.length === 0 && tasks.length === 0 ? (
            <div className="py-16 flex flex-col items-center text-center px-4">
              <div className="relative mb-6">
                <div className="w-20 h-20 rounded-3xl bg-gradient-to-br from-violet-500/15 to-indigo-500/10 border border-white/[0.08] flex items-center justify-center mx-auto">
                  <Calendar size={32} className="text-violet-400 animate-float-slow" />
                </div>
                <div className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-violet-500/30 border border-violet-500/50 flex items-center justify-center">
                  <Plus size={9} className="text-violet-300" />
                </div>
              </div>
              <h3 className="text-lg font-bold text-slate-200 mb-2">Aún no tienes tareas programadas</h3>
              <p className="text-sm text-slate-400 mb-8 max-w-md leading-relaxed">Automatiza backups, snapshots y verificaciones de salud según un horario que tú defines.</p>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 w-full max-w-lg mb-8">
                {[
                  { label: "Backup nocturno", desc: "Todos los días a las 03:00", cron: "0 3 * * *", type: "backup" },
                  { label: "Verificación semanal", desc: "Cada lunes a las 08:00", cron: "0 8 * * 1", type: "health_check" },
                  { label: "Snapshot diario", desc: "Todos los días a las 00:00", cron: "0 0 * * *", type: "snapshot" },
                ].map(idea => (
                  <button key={idea.label} onClick={() => { setTaskName(idea.label); setCronExpr(idea.cron); setTaskType(idea.type); setPanelOpen(true) }} className="text-left p-3.5 rounded-2xl bg-slate-900/40 border border-white/[0.06] hover:border-white/[0.12] hover:bg-slate-900/60 transition-all group">
                    <p className="text-xs font-bold text-slate-200 group-hover:text-white">{idea.label}</p>
                    <p className="text-[11px] text-slate-500 mt-0.5">{idea.desc}</p>
                    <div className="mt-2 flex items-center gap-1 text-[10px] text-indigo-400 opacity-0 group-hover:opacity-100 transition-opacity">
                      <ArrowUpRight size={10} /><span>Usar plantilla</span>
                    </div>
                  </button>
                ))}
              </div>
              <button onClick={() => setPanelOpen(true)} className="btn-shine-sweep px-6 py-3 rounded-2xl bg-gradient-to-r from-violet-600 to-indigo-600 text-white text-sm font-bold shadow-lg shadow-indigo-600/30 animate-pulse-glow flex items-center gap-2">
                <Plus size={15} />Crear tu primera tarea
              </button>
            </div>
          ) : filtTasks.length === 0 ? (
            <div className="py-10 flex flex-col items-center text-center">
              <Search size={28} className="text-slate-600 mb-3" />
              <p className="text-sm font-semibold text-slate-300 mb-1">Sin resultados</p>
              <p className="text-xs text-slate-500 mb-4">No encontramos tareas con estos filtros</p>
              <button onClick={() => { setSearch(""); setStatusFilter("all") }} className="text-xs text-indigo-400 hover:text-indigo-300 underline underline-offset-2">Limpiar filtros</button>
            </div>
          ) : viewMode === "list" ? (
            <div className="space-y-2">
              {filtTasks.map(t => {
                const ti = typeInfo(t.task_type)
                const TIcon = ti.icon
                const badge = statusBadge(t.status)
                const inst = instMap.get(parseInt(t.target_id))
                const expanded = expandedId === t.id
                const nexts = getNextExecutions(t.cron_expression || "", 3)
                const human = parseCronHuman(t.cron_expression || "")
                const c = colors[ti.color] || colors.indigo
                return (
                  <div key={t.id} className={`rounded-2xl border transition-all duration-200 ${expanded ? "border-white/[0.14] bg-slate-900/60" : "border-white/[0.06] bg-slate-900/30 hover:border-white/[0.10] hover:bg-slate-900/50"}`}>
                    <button className="w-full text-left px-4 py-4 flex items-center gap-4" onClick={() => setExpandedId(expanded ? null : t.id)}>
                      <div className={`w-9 h-9 rounded-xl ${c.bg} border ${c.border} ${c.text} flex items-center justify-center flex-shrink-0`}>
                        <TIcon size={16} />
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-sm font-bold text-slate-100 truncate">{t.name}</span>
                          <span className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[10px] font-semibold border ${badge.cls}`}>
                            <span className={`w-1.5 h-1.5 rounded-full ${badge.dot}`} />{badge.label}
                          </span>
                        </div>
                        <div className="flex items-center gap-3 mt-0.5 flex-wrap">
                          <span className="text-[11px] text-slate-500">{ti.label}</span>
                          {inst && <span className="text-[11px] text-slate-400 flex items-center gap-1"><Server size={9} />{inst.name}</span>}
                          <code className="text-[11px] font-mono text-slate-600">{t.cron_expression}</code>
                        </div>
                      </div>
                      <div className="flex items-center gap-3 flex-shrink-0">
                        <div className="hidden sm:block text-right">
                          <p className="text-[11px] text-slate-400 font-medium">{human}</p>
                          {nexts[0] && <p className="text-[11px] text-slate-500 mt-0.5">{futureRelTime(nexts[0])}</p>}
                        </div>
                        <div className="flex items-center gap-1">
                          <button onClick={e => { e.stopPropagation(); doCopy(t.cron_expression || "", `c-${t.id}`, "Cron copiado") }} className="p-1.5 text-slate-500 hover:text-slate-300 hover:bg-white/5 rounded-lg transition-colors" title="Copiar cron">
                            {copiedId === `c-${t.id}` ? <Check size={13} className="text-emerald-400" /> : <Copy size={13} />}
                          </button>
                          <button onClick={e => { e.stopPropagation(); setDelConfirm({ id: t.id, name: t.name }); setDelInput("") }} className="p-1.5 text-slate-500 hover:text-red-400 hover:bg-red-500/10 rounded-lg transition-colors" title="Eliminar">
                            <Trash2 size={13} />
                          </button>
                          {expanded ? <ChevronUp size={15} className="text-slate-400" /> : <ChevronDown size={15} className="text-slate-400" />}
                        </div>
                      </div>
                    </button>
                    {expanded && (
                      <div className="px-4 pb-5 border-t border-white/[0.06] pt-4 animate-in slide-in-from-top-2 duration-200">
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                          <div className="space-y-2 text-xs">
                            <p className="text-[11px] font-bold text-slate-400 uppercase tracking-wider mb-2">Detalles</p>
                            <div className="flex justify-between"><span className="text-slate-500">Tipo</span><span className="text-slate-300">{ti.label}</span></div>
                            <div className="flex justify-between"><span className="text-slate-500">Destino</span><span className="text-slate-300">{inst ? inst.name : `#${t.target_id}`}</span></div>
                            <div className="flex justify-between"><span className="text-slate-500">Programación</span><span className="text-slate-300">{human}</span></div>
                            <div className="flex justify-between items-center gap-2">
                              <span className="text-slate-500">Cron</span>
                              <div className="flex items-center gap-1.5 bg-slate-950/60 rounded-lg px-2 py-1 border border-white/[0.06]">
                                <code className="font-mono text-violet-300 text-[11px]">{t.cron_expression}</code>
                                <button onClick={() => doCopy(t.cron_expression, `e-${t.id}`, "Cron copiado")} className="text-slate-500 hover:text-slate-300">
                                  {copiedId === `e-${t.id}` ? <Check size={11} className="text-emerald-400" /> : <Copy size={11} />}
                                </button>
                              </div>
                            </div>
                          </div>
                          <div>
                            <p className="text-[11px] font-bold text-slate-400 uppercase tracking-wider mb-2">Próximas ejecuciones</p>
                            <div className="space-y-1.5">
                              {nexts.length > 0 ? nexts.map((d, idx) => (
                                <div key={idx} className="flex justify-between items-center text-xs">
                                  <span className="text-slate-400 font-mono">{d.toLocaleDateString("es-ES", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</span>
                                  <span className="text-slate-500 text-[11px]">{futureRelTime(d)}</span>
                                </div>
                              )) : <p className="text-xs text-slate-600">No se pudo calcular</p>}
                            </div>
                          </div>
                        </div>
                        <div className="mt-4 pt-3 border-t border-white/[0.06]">
                          <button onClick={() => { setDelConfirm({ id: t.id, name: t.name }); setDelInput("") }} className="px-3 py-1.5 text-xs font-semibold text-red-400 hover:bg-red-500/10 border border-red-500/20 rounded-xl transition-colors flex items-center gap-1.5">
                            <Trash2 size={12} />Eliminar tarea
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {filtTasks.map(t => {
                const ti = typeInfo(t.task_type)
                const TIcon = ti.icon
                const badge = statusBadge(t.status)
                const inst = instMap.get(parseInt(t.target_id))
                const human = parseCronHuman(t.cron_expression || "")
                const nexts = getNextExecutions(t.cron_expression || "", 1)
                const c = colors[ti.color] || colors.indigo
                return (
                  <div key={t.id} className="glass-card rounded-2xl p-5 flex flex-col gap-4">
                    <div className="flex items-start justify-between">
                      <div className="flex items-center gap-2.5">
                        <div className={`w-9 h-9 rounded-xl ${c.bg} border ${c.border} ${c.text} flex items-center justify-center`}><TIcon size={16} /></div>
                        <div><p className="text-sm font-bold text-slate-100">{t.name}</p><p className="text-[11px] text-slate-500">{ti.label}</p></div>
                      </div>
                      <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold border ${badge.cls}`}>
                        <span className={`w-1.5 h-1.5 rounded-full ${badge.dot}`} />{badge.label}
                      </span>
                    </div>
                    <div className="space-y-1.5 text-xs">
                      {inst && <div className="flex items-center gap-1.5 text-slate-400"><Server size={11} /><span className="truncate">{inst.name}</span></div>}
                      <div className="flex items-center gap-1.5 text-slate-400"><Clock size={11} /><span>{human}</span></div>
                      {nexts[0] && <div className="flex items-center gap-1.5 text-slate-500"><ArrowUpRight size={11} /><span>{futureRelTime(nexts[0])}</span></div>}
                    </div>
                    <div className="flex gap-2 pt-2 border-t border-white/[0.06]">
                      <button onClick={() => doCopy(t.cron_expression || "", `g-${t.id}`, "Cron copiado")} className="flex-1 py-1.5 text-[11px] text-slate-400 hover:text-slate-200 bg-white/[0.03] hover:bg-white/[0.07] rounded-xl transition-all border border-white/[0.05] flex items-center justify-center gap-1">
                        {copiedId === `g-${t.id}` ? <Check size={11} className="text-emerald-400" /> : <Copy size={11} />}Copiar cron
                      </button>
                      <button onClick={() => { setDelConfirm({ id: t.id, name: t.name }); setDelInput("") }} className="p-1.5 text-slate-500 hover:text-red-400 hover:bg-red-500/10 rounded-xl border border-white/[0.05] transition-colors">
                        <Trash2 size={13} />
                      </button>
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
                <div className={`w-9 h-9 rounded-xl flex items-center justify-center border ${alerts.length === 0 ? "bg-emerald-500/15 border-emerald-500/30 text-emerald-400" : "bg-amber-500/15 border-amber-500/30 text-amber-400"}`}><Shield size={17} /></div>
                <div className="flex items-center gap-1.5">
                  <h2 className="text-sm font-bold text-slate-100">Alertas activas</h2>
                  <InfoTooltip title="Alertas del Sistema" text="Avisos sobre umbrales de recursos, fallos de tareas programadas y eventos anómalos detectados." position="top" />
                </div>
                <p className="text-[11px] text-slate-500">{alerts.length} alerta{alerts.length !== 1 ? "s" : ""}</p>
              </div>
              {alerts.length > 0 && <span className="px-2 py-0.5 rounded-full bg-amber-500/15 border border-amber-500/30 text-amber-300 text-[11px] font-bold">{alerts.length}</span>}
            </div>
            {alerts.length === 0 ? (
              <div className="py-8 flex flex-col items-center text-center">
                <div className="w-14 h-14 rounded-2xl bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-center mx-auto mb-3"><Shield size={24} className="text-emerald-400" /></div>
                <p className="text-sm font-semibold text-emerald-300 mb-1">Todo en orden</p>
                <p className="text-xs text-slate-400">No hay alertas activas en este momento</p>
              </div>
            ) : (
              <div className="space-y-2.5 max-h-64 overflow-y-auto pr-1">
                {alerts.map((a: any, i: number) => {
                  const sev = alertStyle(a.severity || a.type || "warning")
                  return (
                    <div key={i} className={`p-3.5 rounded-2xl border ${sev.cls}`}>
                      <div className="flex items-start gap-2.5">
                        <sev.Icon size={14} className={`${sev.ic} flex-shrink-0 mt-0.5`} />
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2 flex-wrap mb-0.5">
                            <span className="text-xs font-bold text-slate-200">{a.type || a.title || "Alerta"}</span>
                            <span className={`px-1.5 py-0.5 rounded text-[10px] font-semibold border ${sev.badge}`}>{sev.label}</span>
                          </div>
                          <p className="text-[11px] text-slate-400 leading-relaxed">{a.message || a.detail || ""}</p>
                          {a.created_at && <p className="text-[10px] text-slate-600 mt-1 font-mono">{relTime(new Date(a.created_at))}</p>}
                        </div>
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </div>

          <div className="glass-card rounded-3xl p-5">
            <div className="flex items-center justify-between mb-4">
              <div className="flex items-center gap-3">
                <div className={`w-9 h-9 rounded-xl flex items-center justify-center border ${unread > 0 ? "bg-violet-500/15 border-violet-500/30 text-violet-400" : "bg-slate-700/30 border-slate-700/50 text-slate-400"}`}><Bell size={17} /></div>
                <div>
                  <div className="flex items-center gap-1.5">
                    <h2 className="text-sm font-bold text-slate-100">Notificaciones</h2>
                    <InfoTooltip title="Historial de Notificaciones" text="Registro de actividades, eventos de respaldo y avisos de estado del hipervisor." position="top" />
                  </div>
                  <p className="text-[11px] text-slate-500">{unread} sin leer</p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <div className="flex rounded-xl border border-white/[0.08] overflow-hidden">
                  {(["all","unread"] as const).map(f => (
                    <button key={f} onClick={() => setNotifFilter(f)} className={`px-2.5 py-1 text-[11px] font-semibold transition-colors ${notifFilter === f ? "bg-violet-500/20 text-violet-300" : "text-slate-500 hover:text-slate-300"}`}>
                      {f === "all" ? "Todas" : "Sin leer"}
                    </button>
                  ))}
                </div>
                {unread > 0 && <button onClick={handleMarkAllRead} className="text-[11px] text-indigo-400 hover:text-indigo-300 font-semibold whitespace-nowrap transition-colors">Marcar leídas</button>}
              </div>
            </div>
            {filtNotifs.length === 0 ? (
              <div className="py-8 flex flex-col items-center text-center">
                <div className="w-12 h-12 rounded-2xl bg-violet-500/10 border border-violet-500/20 flex items-center justify-center mx-auto mb-3"><Bell size={20} className="text-violet-400" /></div>
                <p className="text-sm font-semibold text-slate-300 mb-1">Todo al día</p>
                <p className="text-xs text-slate-400">No hay notificaciones pendientes</p>
              </div>
            ) : (
              <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
                {filtNotifs.map((n: any) => (
                  <div key={n.id} className={`p-3 rounded-xl border transition-all ${n.is_read ? "bg-slate-950/20 border-white/[0.04] opacity-60" : "bg-slate-950/40 border-white/[0.08]"}`}>
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-start gap-2 flex-1 min-w-0">
                        {!n.is_read && <span className="w-1.5 h-1.5 rounded-full bg-violet-400 mt-1.5 flex-shrink-0 animate-pulse" />}
                        <div className="flex-1 min-w-0">
                          <p className="text-xs font-bold text-slate-200 truncate">{n.title}</p>
                          <p className="text-[11px] text-slate-400 mt-0.5 leading-relaxed line-clamp-2">{n.message}</p>
                          <p className="text-[10px] text-slate-600 mt-1 font-mono">{relTime(new Date(n.created_at))}</p>
                        </div>
                      </div>
                      {!n.is_read && (
                        <button onClick={() => handleMarkRead(n.id)} className="flex-shrink-0 p-1.5 text-emerald-400 hover:bg-emerald-500/10 rounded-lg transition-colors" title="Marcar como leída">
                          <CheckCircle2 size={13} />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="glass-card rounded-3xl p-5">
            <div className="flex items-center gap-3 mb-4">
              <div className="w-9 h-9 rounded-xl bg-amber-500/15 border border-amber-500/30 text-amber-400 flex items-center justify-center"><Sparkles size={17} /></div>
              <h2 className="text-sm font-bold text-slate-100">Guía rápida de cron</h2>
            </div>
            <div className="space-y-2">
              {[
                { label: "Cada día a las 03:00", cron: "0 3 * * *" },
                { label: "Cada hora", cron: "0 * * * *" },
                { label: "Cada lunes a las 08:00", cron: "0 8 * * 1" },
                { label: "Cada 6 horas", cron: "0 */6 * * *" },
                { label: "El 1° de cada mes", cron: "0 3 1 * *" },
              ].map(ex => (
                <button key={ex.cron} onClick={() => { loadPreset(ex.cron); setPanelOpen(true) }} className="w-full flex items-center justify-between px-3 py-2.5 rounded-xl bg-slate-900/40 border border-white/[0.06] hover:border-white/[0.12] hover:bg-slate-900/60 transition-all group text-left">
                  <span className="text-xs text-slate-300 group-hover:text-white transition-colors">{ex.label}</span>
                  <div className="flex items-center gap-2"><code className="text-[11px] font-mono text-violet-400">{ex.cron}</code><ArrowUpRight size={11} className="text-slate-600 group-hover:text-slate-300 transition-colors" /></div>
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      {panelOpen && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-slate-950/80 backdrop-blur-md animate-in fade-in duration-200" onClick={e => { if (e.target === e.currentTarget) setPanelOpen(false) }}>
          <div className="w-full sm:max-w-2xl max-h-[95vh] overflow-y-auto glass-card rounded-t-3xl sm:rounded-3xl border border-white/[0.12] shadow-2xl animate-in slide-in-from-bottom-4 sm:zoom-in-95 duration-200">
            <div className="sticky top-0 z-10 flex items-center justify-between px-6 pt-6 pb-4 border-b border-white/[0.08] bg-slate-950/80 backdrop-blur-md rounded-t-3xl">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-2xl bg-violet-500/15 border border-violet-500/30 text-violet-400 flex items-center justify-center"><Plus size={18} /></div>
                <div><h3 className="text-base font-bold text-slate-100">Nueva tarea programada</h3><p className="text-xs text-slate-400">Define cuándo y sobre qué se ejecutará</p></div>
              </div>
              <button onClick={() => setPanelOpen(false)} className="p-2 text-slate-400 hover:text-white hover:bg-white/5 rounded-xl transition-all"><X size={18} /></button>
            </div>
            <form onSubmit={handleCreate} className="px-6 py-5 space-y-6">
              <div>
                <div className="flex items-center justify-between mb-2">
                  <label className="text-xs font-bold text-slate-300">Nombre de la tarea</label>
                  <span className="text-[11px] text-slate-600">{taskName.length}/80</span>
                </div>
                <input type="text" required maxLength={80} value={taskName} onChange={e => setTaskName(e.target.value)} placeholder="Ej: Backup nocturno de producción" className="w-full bg-slate-950/60 border border-white/[0.08] focus:border-violet-500/60 focus:ring-2 focus:ring-violet-500/15 rounded-2xl px-4 py-3 text-sm text-slate-100 placeholder-slate-500 outline-none transition-all" aria-label="Nombre de la tarea" />
              </div>

              <div>
                <label className="text-xs font-bold text-slate-300 block mb-3">Tipo de tarea</label>
                <div className="grid grid-cols-2 gap-2.5">
                  {TASK_TYPES.map(tt => {
                    const TIcon = tt.icon
                    const sel = taskType === tt.value
                    const c = colors[tt.color] || colors.indigo
                    return (
                      <button key={tt.value} type="button" onClick={() => setTaskType(tt.value)} className={`text-left p-3.5 rounded-2xl border transition-all relative bg-slate-900/40 ${sel ? `${c.border} ${c.bg}` : "border-white/[0.06] hover:border-white/[0.12]"}`}>
                        <div className="flex items-start gap-2.5">
                          <div className={`w-8 h-8 rounded-xl border flex items-center justify-center flex-shrink-0 ${c.bg} ${c.border} ${c.text}`}><TIcon size={15} /></div>
                          <div><p className="text-xs font-bold text-slate-200">{tt.label}</p><p className="text-[11px] text-slate-500 mt-0.5 leading-relaxed">{tt.desc}</p></div>
                        </div>
                        {sel && <div className="absolute top-2.5 right-2.5 w-4 h-4 rounded-full bg-indigo-500 flex items-center justify-center"><Check size={9} className="text-white" /></div>}
                      </button>
                    )
                  })}
                </div>
              </div>

              <div>
                <label className="text-xs font-bold text-slate-300 block mb-2">{needsInst ? "Instancia de destino" : "ID de destino (opcional)"}</label>
                {needsInst ? (
                  <div className="relative">
                    <button type="button" onClick={() => setDropOpen(p => !p)} className="w-full flex items-center justify-between px-4 py-3 bg-slate-950/60 border border-white/[0.08] hover:border-white/[0.12] focus:border-violet-500/60 rounded-2xl text-sm text-slate-300 outline-none transition-all">
                      <span className="flex items-center gap-2">
                        <Server size={14} className="text-slate-500" />
                        {selInst ? <span>{selInst.name} <code className="text-slate-500 text-xs">#{selInst.id}</code></span> : <span className="text-slate-500">Selecciona una instancia…</span>}
                      </span>
                      <ChevronDown size={14} className="text-slate-500" />
                    </button>
                    {dropOpen && (
                      <div className="absolute z-20 top-full mt-2 w-full glass-card rounded-2xl border border-white/[0.12] shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-150">
                        <div className="p-2 border-b border-white/[0.08]">
                          <div className="relative"><Search size={12} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500 pointer-events-none" /><input autoFocus value={targetSearch} onChange={e => setTargetSearch(e.target.value)} placeholder="Buscar instancia…" className="w-full bg-transparent pl-8 pr-3 py-2 text-xs text-slate-200 placeholder-slate-500 outline-none" /></div>
                        </div>
                        <div className="max-h-48 overflow-y-auto py-1">
                          {filtInst.length === 0 ? <p className="text-xs text-slate-500 text-center py-4">Sin instancias disponibles</p> : filtInst.map(inst => (
                            <button key={inst.id} type="button" onClick={() => { setTargetId(String(inst.id)); setDropOpen(false); setTargetSearch("") }} className="w-full flex items-center gap-3 px-3 py-2.5 hover:bg-white/5 transition-colors text-left">
                              <div className="w-7 h-7 rounded-lg bg-slate-800 border border-white/[0.08] flex items-center justify-center flex-shrink-0"><Server size={12} className="text-slate-400" /></div>
                              <div className="flex-1 min-w-0">
                                <p className="text-xs font-semibold text-slate-200 truncate">{inst.name}</p>
                                <p className="text-[11px] text-slate-500"><span className={`mr-2 ${inst.status === "running" ? "text-emerald-400" : "text-slate-500"}`}>{inst.status}</span><code>#{inst.id}</code></p>
                              </div>
                              {String(inst.id) === targetId && <Check size={13} className="text-emerald-400 flex-shrink-0" />}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                    {selInst && selInst.status !== "running" && (
                      <p className="mt-1.5 text-[11px] text-amber-400 flex items-center gap-1"><AlertTriangle size={11} />La instancia está apagada; verifica antes de programar</p>
                    )}
                  </div>
                ) : (
                  <input type="text" value={targetId} onChange={e => setTargetId(e.target.value)} placeholder="ID del recurso" className="w-full bg-slate-950/60 border border-white/[0.08] focus:border-violet-500/60 focus:ring-2 focus:ring-violet-500/15 rounded-2xl px-4 py-3 text-sm text-slate-100 placeholder-slate-500 outline-none transition-all font-mono" />
                )}
              </div>

              <div>
                <label className="text-xs font-bold text-slate-300 block mb-3">Programación</label>
                <div className="flex rounded-2xl border border-white/[0.08] overflow-hidden mb-4 w-fit">
                  {(["simple","advanced"] as const).map(m => (
                    <button key={m} type="button" onClick={() => setCronMode(m)} className={`px-4 py-2 text-xs font-semibold transition-colors ${cronMode === m ? "bg-violet-500/20 text-violet-300" : "text-slate-500 hover:text-slate-300 hover:bg-white/5"}`}>
                      {m === "simple" ? "Simple" : "Avanzado"}
                    </button>
                  ))}
                </div>
                {cronMode === "simple" ? (
                  <div className="flex flex-wrap gap-2">
                    {CRON_PRESETS.map(p => (
                      <button key={p.cron} type="button" onClick={() => loadPreset(p.cron)} className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition-all ${selPreset === p.cron ? "bg-violet-500/20 text-violet-300 border-violet-500/40" : "bg-slate-900/40 text-slate-400 border-white/[0.06] hover:border-white/[0.12] hover:text-slate-300"}`}>
                        {p.label}
                      </button>
                    ))}
                  </div>
                ) : (
                  <div className="space-y-2">
                    <div className="relative">
                      <input type="text" value={cronExpr} onChange={e => { setCronExpr(e.target.value); setSelPreset("") }} placeholder="* * * * *" className={`w-full bg-slate-950/80 border font-mono text-sm rounded-2xl px-4 py-3 text-slate-100 placeholder-slate-600 outline-none transition-all ${cronVal.valid ? "border-emerald-500/40 focus:border-emerald-500/60" : "border-red-500/40 focus:border-red-500/60"}`} aria-label="Expresión cron" aria-invalid={!cronVal.valid} spellCheck={false} />
                      <div className="absolute right-3 top-1/2 -translate-y-1/2">{cronVal.valid ? <CheckCircle2 size={14} className="text-emerald-400" /> : <AlertCircle size={14} className="text-red-400" />}</div>
                    </div>
                    <div className="grid grid-cols-5 gap-1 text-center text-[10px] text-slate-600 font-mono px-1">
                      {["MIN","HORA","DÍA","MES","SEMANA"].map(f => <span key={f}>{f}</span>)}
                    </div>
                    {!cronVal.valid && <p className="text-[11px] text-red-400 flex items-center gap-1.5"><AlertCircle size={11} />{cronVal.msg}</p>}
                  </div>
                )}
                <div className="mt-4 p-4 bg-slate-950/50 rounded-2xl border border-white/[0.06] space-y-3">
                  <div className="flex items-center gap-2">
                    {cronVal.valid ? <CheckCircle2 size={13} className="text-emerald-400 flex-shrink-0" /> : <AlertCircle size={13} className="text-red-400 flex-shrink-0" />}
                    <p className="text-xs font-semibold text-slate-200">{cronHuman}</p>
                  </div>
                  {nextExecs.length > 0 && (
                    <div>
                      <p className="text-[11px] text-slate-500 mb-2 font-semibold uppercase tracking-wider">Próximas 5 ejecuciones</p>
                      <div className="space-y-1.5">
                        {nextExecs.map((d, idx) => (
                          <div key={idx} className="flex justify-between items-center text-xs">
                            <span className="text-slate-300 font-mono">{d.toLocaleDateString("es-ES", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</span>
                            <span className="text-slate-500">{futureRelTime(d)}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {taskName && cronVal.valid && (
                <div className="p-4 bg-indigo-950/30 border border-indigo-500/25 rounded-2xl">
                  <p className="text-xs font-bold text-indigo-300 mb-1.5 flex items-center gap-1.5"><Sparkles size={12} />Resumen</p>
                  <p className="text-xs text-slate-300 leading-relaxed">
                    <span className="font-semibold">{taskName}</span> — {typeInfo(taskType).label}{selInst ? ` en ${selInst.name}` : ""} · {cronHuman}
                    {nextExecs[0] ? ` · próxima: ${nextExecs[0].toLocaleDateString("es-ES", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}` : ""}
                  </p>
                </div>
              )}

              <div className="flex gap-3 pt-2">
                <button type="button" onClick={() => setPanelOpen(false)} className="flex-1 py-3 rounded-2xl text-sm font-semibold text-slate-400 hover:text-slate-200 bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.08] transition-all">Cancelar</button>
                <button type="submit" disabled={creating || !cronVal.valid || !taskName.trim() || (needsInst && !targetId)} title={!taskName.trim() ? "Escribe un nombre" : !cronVal.valid ? cronVal.msg : needsInst && !targetId ? "Selecciona una instancia" : ""} className="flex-1 py-3 rounded-2xl text-sm font-bold text-white bg-gradient-to-r from-violet-600 to-indigo-600 hover:from-violet-500 hover:to-indigo-500 shadow-lg shadow-indigo-600/30 transition-all flex items-center justify-center gap-2 disabled:opacity-40 disabled:cursor-not-allowed btn-shine-sweep active:scale-95">
                  {creating ? <RefreshCw size={15} className="animate-spin" /> : <Clock size={15} />}
                  {creating ? "Programando…" : "Programar tarea"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {delConfirm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-md animate-in fade-in duration-200">
          <div className="w-full max-w-sm glass-card rounded-3xl p-6 border border-red-500/20 shadow-2xl shadow-red-500/10 animate-in zoom-in-95 duration-150">
            <div className="flex items-center gap-3 mb-4">
              <div className="w-10 h-10 rounded-2xl bg-red-500/15 border border-red-500/30 text-red-400 flex items-center justify-center"><Trash2 size={18} /></div>
              <div><h3 className="text-base font-bold text-slate-100">Eliminar tarea</h3><p className="text-xs text-slate-400">Esta acción es irreversible</p></div>
            </div>
            <p className="text-sm text-slate-300 mb-4 leading-relaxed">Escribe <span className="font-bold text-slate-100 font-mono">{delConfirm.name}</span> para confirmar.</p>
            <input type="text" value={delInput} onChange={e => setDelInput(e.target.value)} placeholder={delConfirm.name} className="w-full bg-slate-950/60 border border-white/[0.08] focus:border-red-500/60 focus:ring-2 focus:ring-red-500/15 rounded-2xl px-4 py-2.5 text-sm text-slate-100 placeholder-slate-600 outline-none transition-all mb-4" />
            <div className="flex gap-3">
              <button onClick={() => { setDelConfirm(null); setDelInput("") }} className="flex-1 py-2.5 rounded-2xl text-sm font-semibold text-slate-400 bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.08] transition-all">Cancelar</button>
              <button onClick={handleDel} disabled={delInput !== delConfirm.name || deleting} className="flex-1 py-2.5 rounded-2xl text-sm font-bold text-white bg-red-600 hover:bg-red-500 disabled:opacity-40 disabled:cursor-not-allowed transition-all flex items-center justify-center gap-2 active:scale-95">
                {deleting ? <RefreshCw size={14} className="animate-spin" /> : <Trash2 size={14} />}Eliminar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}