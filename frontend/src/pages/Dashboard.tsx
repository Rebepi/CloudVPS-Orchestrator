import React, { useState, useEffect, useMemo, useRef } from "react"
import { api, User, Instance, CapacityBreakdown as CapacityType } from "../lib/api"
import { CapacityBreakdown } from "../components/CapacityBreakdown"
import { ProtectedInstanceBadge } from "../components/ProtectedInstanceBadge"
import { InstanceActions } from "../components/InstanceActions"
import { ResizeModal } from "../components/ResizeModal"
import { InfoTooltip } from "../components/InfoTooltip"
import {
  Server, PlusCircle, ShieldCheck, Terminal, HardDrive,
  Cpu, MemoryStick, ArrowUpRight, RefreshCw, AlertCircle,
  Copy, Check, Activity, Zap, Clock, AlertTriangle, Laptop,
  Lock, Search, Filter, LayoutGrid, List, CheckCircle2,
  SlidersHorizontal, ChevronRight, Shield, Bell, X, Sparkles
} from "lucide-react"

interface Props {
  user: User
  onSelectInstance: (id: number) => void
  onNavigateCreate: () => void
  onNavigateTab?: (tab: string) => void
}

interface ToastMessage {
  id: string
  text: string
  type: "success" | "info" | "warning"
}

export const Dashboard: React.FC<Props> = ({
  user,
  onSelectInstance,
  onNavigateCreate,
  onNavigateTab
}) => {
  const [capacity, setCapacity] = useState<CapacityType | null>(null)
  const [instances, setInstances] = useState<Instance[]>([])
  const [alerts, setAlerts] = useState<any[]>([])
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [justRefreshed, setJustRefreshed] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [copiedText, setCopiedText] = useState<string | null>(null)
  const [resizingInstance, setResizingInstance] = useState<Instance | null>(null)
  const [lastUpdated, setLastUpdated] = useState<Date>(new Date())
  const [secondsAgo, setSecondsAgo] = useState(0)
  const [autoRefreshInterval, setAutoRefreshInterval] = useState<number>(5)
  const [autoRefreshProgress, setAutoRefreshProgress] = useState(100)
  const [statusFilter, setStatusFilter] = useState<string>("all")
  const [searchTerm, setSearchTerm] = useState("")
  const [viewMode, setViewMode] = useState<"grid" | "list">("grid")
  const [dismissedAlerts, setDismissedAlerts] = useState<Record<string, boolean>>({})
  const [toasts, setToasts] = useState<ToastMessage[]>([])

  const addToast = (text: string, type: "success" | "info" | "warning" = "success") => {
    const id = Math.random().toString(36).substring(2, 9)
    setToasts(prev => [...prev, { id, text, type }])
    setTimeout(() => {
      setToasts(prev => prev.filter(t => t.id !== id))
    }, 3500)
  }

  const fetchData = async (isManual = false) => {
    if (isManual) setRefreshing(true)
    try {
      const [capRes, instRes, alertsRes] = await Promise.all([
        api.capacity.get(),
        api.instances.list(),
        api.automation.alerts().catch(() => [])
      ])
      setCapacity(capRes)
      setInstances(instRes)
      setAlerts(alertsRes || [])
      setLastUpdated(new Date())
      setSecondsAgo(0)
      setAutoRefreshProgress(100)
      setError(null)
      if (isManual) {
        setJustRefreshed(true)
        setTimeout(() => setJustRefreshed(false), 1200)
        addToast("Telemetría del cluster actualizada correctamente", "success")
      }
    } catch (err: any) {
      setError(err.message || "Error al conectar con la API del hipervisor")
    } finally {
      setLoading(false)
      if (isManual) setRefreshing(false)
    }
  }

  useEffect(() => {
    fetchData()
  }, [])

  useEffect(() => {
    const secondTimer = setInterval(() => {
      setSecondsAgo(prev => prev + 1)
    }, 1000)
    return () => clearInterval(secondTimer)
  }, [lastUpdated])

  useEffect(() => {
    if (autoRefreshInterval <= 0) return
    const stepMs = 100
    const totalMs = autoRefreshInterval * 1000
    let elapsed = 0

    const progressTimer = setInterval(() => {
      elapsed += stepMs
      const remaining = Math.max(0, 100 - (elapsed / totalMs) * 100)
      setAutoRefreshProgress(remaining)

      if (elapsed >= totalMs) {
        fetchData()
        elapsed = 0
        setAutoRefreshProgress(100)
      }
    }, stepMs)

    return () => clearInterval(progressTimer)
  }, [autoRefreshInterval])

  const handleCopy = (text: string, id: string) => {
    navigator.clipboard.writeText(text)
    setCopiedText(id)
    addToast("Comando SSH copiado al portapapeles", "info")
    setTimeout(() => setCopiedText(null), 2000)
  }

  const handleAction = async (instanceId: number, action: string, options?: any) => {
    try {
      await api.instances.action(instanceId, { action, ...options })
      addToast(`Acción "${action}" enviada al hipervisor`, "info")
      await fetchData()
    } catch (err: any) {
      alert(err.message || "Error al ejecutar acción")
    }
  }

  const handleDelete = async (instanceId: number) => {
    try {
      await api.instances.delete(instanceId)
      addToast("Instancia eliminada correctamente", "warning")
      await fetchData()
    } catch (err: any) {
      alert(err.message || "Error al eliminar")
    }
  }

  const realInstances = useMemo(() => {
    return instances.filter(i => i.status !== "host_reserved" && i.name !== "principal")
  }, [instances])

  const runningCount = realInstances.filter(i => i.status === "running").length
  const stoppedCount = realInstances.filter(i => i.status === "stopped").length
  const provisioningCount = realInstances.filter(i => i.status === "provisioning" || i.status === "deleting").length

  const filteredInstances = useMemo(() => {
    return realInstances.filter(inst => {
      const matchesStatus =
        statusFilter === "all" ||
        (statusFilter === "running" && inst.status === "running") ||
        (statusFilter === "stopped" && inst.status === "stopped") ||
        (statusFilter === "transition" && (inst.status === "provisioning" || inst.status === "deleting"))

      const matchesSearch =
        inst.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
        (inst.ip_address && inst.ip_address.includes(searchTerm)) ||
        (inst.ssh_port && inst.ssh_port.toString().includes(searchTerm))

      return matchesStatus && matchesSearch
    })
  }, [realInstances, statusFilter, searchTerm])

  const visibleAlerts = alerts.filter((_, idx) => !dismissedAlerts[idx])

  if (loading && !capacity) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh] space-y-4">
        <div className="w-16 h-16 rounded-3xl bg-indigo-500/10 border border-indigo-500/30 flex items-center justify-center text-indigo-400 animate-pulse-glow">
          <RefreshCw className="animate-spin" size={28} />
        </div>
        <p className="text-slate-300 font-medium text-sm">Cargando estado del cluster KVM...</p>
        <span className="text-xs text-slate-500">Conectando con libvirt y agente del nodo</span>
      </div>
    )
  }

  return (
    <div className="space-y-8 animate-in fade-in duration-300 pb-12">
      <div className="fixed top-20 right-6 z-50 flex flex-col gap-2 pointer-events-none">
        {toasts.map(t => (
          <div
            key={t.id}
            className="pointer-events-auto px-4 py-3 rounded-2xl glass-card border border-white/10 shadow-2xl flex items-center gap-3 animate-in slide-in-from-right duration-300 max-w-sm"
          >
            {t.type === "success" && <CheckCircle2 size={16} className="text-emerald-400 flex-shrink-0" />}
            {t.type === "info" && <Check size={16} className="text-indigo-400 flex-shrink-0" />}
            {t.type === "warning" && <AlertTriangle size={16} className="text-amber-400 flex-shrink-0" />}
            <span className="text-xs text-slate-200 font-medium">{t.text}</span>
          </div>
        ))}
      </div>

      {visibleAlerts.length > 0 && (
        <div className="space-y-2">
          {visibleAlerts.map((al, idx) => (
            <div
              key={idx}
              className="p-4 bg-amber-500/10 border border-amber-500/30 rounded-2xl flex items-center justify-between backdrop-blur-md animate-in slide-in-from-top duration-200"
            >
              <div className="flex items-center gap-3">
                <div className="p-2 bg-amber-500/20 rounded-xl text-amber-400">
                  <AlertTriangle size={16} />
                </div>
                <div>
                  <h4 className="text-xs font-bold text-amber-200 uppercase tracking-wider">{al.title}</h4>
                  <p className="text-xs text-amber-300/80 mt-0.5">{al.message}</p>
                </div>
              </div>
              <button
                onClick={() => setDismissedAlerts(prev => ({ ...prev, [idx]: true }))}
                className="p-1.5 text-amber-400/70 hover:text-amber-200 hover:bg-amber-500/20 rounded-xl transition-colors"
                title="Descartar alerta"
              >
                <X size={15} />
              </button>
            </div>
          ))}
        </div>
      )}

      {error && (
        <div className="p-4 bg-red-500/10 border border-red-500/30 rounded-2xl flex items-center justify-between text-red-300 text-xs backdrop-blur-md">
          <div className="flex items-center gap-3">
            <AlertCircle size={18} className="text-red-400 flex-shrink-0" />
            <span>{error}</span>
          </div>
          <button
            onClick={() => fetchData(true)}
            className="px-3 py-1 bg-red-500/20 hover:bg-red-500/30 text-red-200 rounded-xl font-semibold transition-colors"
          >
            Reintentar
          </button>
        </div>
      )}

      <div className="glass-card p-6 md:p-8 rounded-3xl relative overflow-hidden group">
        <div className="absolute top-0 right-0 w-96 h-96 bg-gradient-to-br from-indigo-500/10 via-purple-500/5 to-transparent rounded-full blur-3xl pointer-events-none" />

        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6 relative z-10">
          <div>
            <div className="flex flex-wrap items-center gap-2.5 mb-2">
              <h1 className="text-2xl sm:text-3xl font-bold text-slate-100 tracking-tight bg-gradient-to-r from-white via-slate-100 to-slate-300 bg-clip-text">
                Panel de Control VPS
              </h1>
              <span className="px-3 py-1 rounded-full text-xs font-mono font-bold bg-indigo-500/15 text-indigo-300 border border-indigo-500/30 flex items-center gap-1.5 shadow-sm">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                {capacity?.node_name || "node-01"}
              </span>
              <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 flex items-center gap-1">
                <ShieldCheck size={12} />
                Hipervisor Operativo
              </span>
            </div>
            <p className="text-xs sm:text-sm text-slate-400 max-w-2xl leading-relaxed">
              Monitoreo en vivo de capacidad, hipervisor KVM y máquinas virtuales invitadas con aislamiento nativo.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-2 px-3 py-1.5 rounded-2xl bg-slate-950/70 border border-white/[0.08] text-xs text-slate-400">
              <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
              <span className="font-semibold text-slate-300">EN VIVO</span>
              <span className="text-slate-600">·</span>
              <span className="font-mono text-slate-400">
                {secondsAgo === 0 ? "hace instantes" : `hace ${secondsAgo}s`}
              </span>
            </div>

            <div className="flex items-center gap-1 p-1 rounded-2xl bg-slate-950/70 border border-white/[0.08]">
              {[5, 15, 30].map((intervalVal) => (
                <button
                  key={intervalVal}
                  onClick={() => setAutoRefreshInterval(intervalVal)}
                  className={`px-2.5 py-1 rounded-xl text-[11px] font-mono font-semibold transition-all ${
                    autoRefreshInterval === intervalVal
                      ? "bg-indigo-600/30 text-indigo-300 border border-indigo-500/40 shadow-sm"
                      : "text-slate-500 hover:text-slate-300"
                  }`}
                  title={`Refresco automático cada ${intervalVal} segundos`}
                >
                  {intervalVal}s
                </button>
              ))}
              <button
                onClick={() => setAutoRefreshInterval(0)}
                className={`px-2 py-1 rounded-xl text-[11px] font-semibold transition-all ${
                  autoRefreshInterval === 0
                    ? "bg-indigo-600/30 text-indigo-300 border border-indigo-500/40"
                    : "text-slate-500 hover:text-slate-300"
                }`}
                title="Pausar refresco automático"
              >
                Pausa
              </button>
            </div>

            <button
              onClick={() => fetchData(true)}
              disabled={refreshing}
              className="flex items-center gap-2 px-4 py-2 bg-slate-800/80 hover:bg-slate-700/80 text-slate-200 rounded-2xl text-xs font-semibold transition-all border border-white/[0.08] active:scale-95 disabled:opacity-50"
              title="Refrescar métricas ahora"
            >
              {justRefreshed ? (
                <Check size={14} className="text-emerald-400" />
              ) : (
                <RefreshCw size={14} className={refreshing ? "animate-spin text-indigo-400" : ""} />
              )}
              <span>{justRefreshed ? "Listo" : "Refrescar"}</span>
            </button>

            <button
              onClick={onNavigateCreate}
              className="btn-shine-sweep flex items-center gap-2 px-5 py-2.5 bg-gradient-to-r from-indigo-600 to-purple-600 hover:from-indigo-500 hover:to-purple-500 text-white rounded-2xl text-xs font-bold transition-all shadow-lg shadow-indigo-600/30 hover:shadow-indigo-600/50 hover:scale-[1.02] active:scale-95 border border-white/20"
            >
              <PlusCircle size={16} className="transition-transform group-hover:rotate-90 duration-300" />
              <span>Crear VPS</span>
            </button>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div
          onClick={() => setStatusFilter("all")}
          className={`glass-card p-5 rounded-3xl flex items-center justify-between cursor-pointer transition-all duration-300 group ${
            statusFilter === "all" ? "border-indigo-500/50 bg-indigo-950/20" : ""
          }`}
        >
          <div>
            <div className="flex items-center gap-1.5 mb-1">
              <span className="text-xs font-semibold text-slate-400">Total de VPS</span>
              <InfoTooltip title="Total de Instancias" text="Cantidad de máquinas virtuales registradas en la base de datos local." position="top" />
            </div>
            <div className="flex items-baseline gap-2">
              <span className="text-3xl font-bold font-mono text-slate-100 tabular-nums">
                {realInstances.length}
              </span>
              <span className="text-[11px] font-mono text-indigo-400 font-medium">máquinas</span>
            </div>
            <span className="text-[10px] text-slate-500 mt-1 block">Filtrar todas las instancias</span>
          </div>
          <div className="w-12 h-12 rounded-2xl bg-indigo-500/15 border border-indigo-500/30 text-indigo-400 flex items-center justify-center group-hover:scale-110 transition-transform shadow-md shadow-indigo-500/15">
            <Server size={22} />
          </div>
        </div>

        <div
          onClick={() => setStatusFilter("running")}
          className={`glass-card p-5 rounded-3xl flex items-center justify-between cursor-pointer transition-all duration-300 group ${
            statusFilter === "running" ? "border-emerald-500/50 bg-emerald-950/20" : ""
          }`}
        >
          <div>
            <div className="flex items-center gap-1.5 mb-1">
              <span className="text-xs font-semibold text-slate-400">Encendidas</span>
              <InfoTooltip title="Instancias Activas" text="Servidores virtuales encendidos ejecutándose activamente en el hipervisor KVM." position="top" />
            </div>
            <div className="flex items-baseline gap-2">
              <span className="text-3xl font-bold font-mono text-emerald-400 tabular-nums">
                {runningCount}
              </span>
              <span className="text-[11px] font-mono text-emerald-500 font-medium">en ejecución</span>
            </div>
            <span className="text-[10px] text-slate-500 mt-1 block">Servidores activos online</span>
          </div>
          <div className="w-12 h-12 rounded-2xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-400 flex items-center justify-center group-hover:scale-110 transition-transform shadow-md shadow-emerald-500/15">
            <Activity size={22} className={runningCount > 0 ? "animate-pulse" : ""} />
          </div>
        </div>

        <div
          onClick={() => setStatusFilter("stopped")}
          className={`glass-card p-5 rounded-3xl flex items-center justify-between cursor-pointer transition-all duration-300 group ${
            statusFilter === "stopped" ? "border-slate-600 bg-slate-900/60" : ""
          }`}
        >
          <div>
            <div className="flex items-center gap-1.5 mb-1">
              <span className="text-xs font-semibold text-slate-400">Apagadas</span>
              <InfoTooltip title="Instancias Detenidas" text="Servidores apagados que no consumen vCPU ni RAM, listos para iniciar cuando los necesites." position="top" />
            </div>
            <div className="flex items-baseline gap-2">
              <span className="text-3xl font-bold font-mono text-slate-400 tabular-nums">
                {stoppedCount}
              </span>
              <span className="text-[11px] font-mono text-slate-500 font-medium">detenidas</span>
            </div>
            <span className="text-[10px] text-slate-500 mt-1 block">Recursos en espera</span>
          </div>
          <div className="w-12 h-12 rounded-2xl bg-slate-800/80 border border-slate-700/60 text-slate-400 flex items-center justify-center group-hover:scale-110 transition-transform">
            <Zap size={22} />
          </div>
        </div>

        <div
          onClick={() => setStatusFilter("transition")}
          className={`glass-card p-5 rounded-3xl flex items-center justify-between cursor-pointer transition-all duration-300 group ${
            statusFilter === "transition" ? "border-amber-500/50 bg-amber-950/20" : ""
          }`}
        >
          <div>
            <div className="flex items-center gap-1.5 mb-1">
              <span className="text-xs font-semibold text-slate-400">En Transición</span>
              <InfoTooltip title="En Proceso" text="Instancias en proceso de encendido, apagado, reinicio o aprovisionamiento." position="top" />
            </div>
            <div className="flex items-baseline gap-2">
              <span className="text-3xl font-bold font-mono text-amber-400 tabular-nums">
                {provisioningCount}
              </span>
              <span className="text-[11px] font-mono text-amber-500 font-medium">procesando</span>
            </div>
            <span className="text-[10px] text-slate-500 mt-1 block">Aprovisionando o apagando</span>
          </div>
          <div className="w-12 h-12 rounded-2xl bg-amber-500/15 border border-amber-500/30 text-amber-400 flex items-center justify-center group-hover:scale-110 transition-transform shadow-md shadow-amber-500/15">
            <Clock size={22} className={provisioningCount > 0 ? "animate-spin" : ""} />
          </div>
        </div>
      </div>

      <div className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-1 border-b border-white/[0.08]">
          <div className="flex items-center gap-3">
            <div className="p-2 rounded-xl bg-indigo-500/15 text-indigo-400 border border-indigo-500/20">
              <Zap size={18} />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-base sm:text-lg font-bold text-slate-100">
                  Capacidad Física y Reservas del Hipervisor
                </h2>
                <InfoTooltip title="Aislamiento de Cómputo" text="Límites asignados entre el anfitrión Windows y las máquinas KVM para asegurar aislamiento completo de recursos." position="top" />
              </div>
              <p className="text-xs text-slate-400">
                Límites estrictos de hardware asignados en el host para garantizar soberanía de cómputo
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3 text-xs">
            <div className="flex items-center gap-1.5 text-slate-400">
              <span className="w-2.5 h-2.5 rounded-full bg-purple-500" />
              <span>Host</span>
            </div>
            <div className="flex items-center gap-1.5 text-slate-400">
              <span className="w-2.5 h-2.5 rounded-full bg-blue-500" />
              <span>VMs</span>
            </div>
            <div className="flex items-center gap-1.5 text-slate-400">
              <span className="w-2.5 h-2.5 rounded-full bg-emerald-500" />
              <span>Libre</span>
            </div>
          </div>
        </div>

        {capacity && <CapacityBreakdown data={capacity} />}
      </div>

      <div className="glass-card rounded-3xl p-6 sm:p-7 relative overflow-hidden group border border-purple-500/20 bg-gradient-to-r from-purple-950/20 via-slate-900/60 to-indigo-950/20">
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-6 relative z-10">
          <div className="flex items-start gap-4">
            <div className="p-3.5 bg-purple-500/15 border border-purple-500/30 text-purple-400 rounded-2xl shadow-lg shadow-purple-500/10 animate-float-slow">
              <Laptop size={32} />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-3 mb-1.5">
                <h3 className="text-lg font-bold text-slate-100">
                  Reserva del Host Anfitrión (Mi Laptop)
                </h3>
                <span className="px-3 py-0.5 rounded-full text-xs font-semibold bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 flex items-center gap-1.5 shadow-sm">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                  Hardware Físico · Siempre Activo
                </span>
                <span
                  className="px-2.5 py-0.5 rounded-full text-[11px] font-medium bg-slate-800 text-slate-400 border border-slate-700/80 flex items-center gap-1 cursor-help"
                  title="Este anfitrión físico no puede apagarse, reiniciarse ni eliminarse desde el panel web."
                >
                  <Lock size={11} className="text-purple-400" />
                  Protegido contra borrado
                </span>
              </div>
              <p className="text-xs text-slate-400 max-w-2xl leading-relaxed">
                Recursos reservados exclusivamente para Windows 11 y uso personal. El anfitrión físico garantiza aislamiento total: el hipervisor KVM no puede sobrepasar estas cuotas protegidas.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 bg-slate-950/80 border border-white/[0.08] p-4 rounded-2xl text-center">
            <div className="px-3 py-1">
              <span className="text-[11px] text-slate-400 block mb-1">CPU Reservada</span>
              <span className="text-sm font-bold text-slate-100 font-mono tabular-nums">
                8 Núcleos (16 Hilos)
              </span>
            </div>
            <div className="sm:border-x border-slate-800 px-3 py-1">
              <span className="text-[11px] text-slate-400 block mb-1">RAM Reservada</span>
              <span className="text-sm font-bold text-purple-300 font-mono tabular-nums">
                24.0 GiB Exactos
              </span>
            </div>
            <div className="px-3 py-1">
              <span className="text-[11px] text-slate-400 block mb-1">Almacenamiento</span>
              <span className="text-sm font-bold text-slate-100 font-mono">
                SSD Host (Windows)
              </span>
            </div>
          </div>
        </div>
      </div>

      <div className="space-y-5">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-2 border-b border-white/[0.08]">
          <div className="flex items-center gap-3">
            <div className="p-2 rounded-xl bg-indigo-500/15 text-indigo-400 border border-indigo-500/20">
              <Server size={18} />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-base sm:text-lg font-bold text-slate-100">
                  Máquinas Virtuales (VPS de Clientes)
                </h2>
                <span className="px-2.5 py-0.5 rounded-full text-xs font-mono font-semibold bg-slate-800 text-slate-300 border border-slate-700">
                  {realInstances.length} {realInstances.length === 1 ? "registrada" : "registradas"}
                </span>
              </div>
              <p className="text-xs text-slate-400">
                Instancias KVM independientes con puertos SSH asignados y almacenamiento COW
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="relative min-w-[200px]">
              <Search className="absolute left-3 top-2.5 text-slate-500" size={14} />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Buscar por nombre o IP..."
                className="w-full bg-slate-900/80 border border-white/[0.08] focus:border-indigo-500 rounded-xl pl-9 pr-3 py-1.5 text-xs text-slate-200 placeholder:text-slate-500 focus:outline-none transition-colors"
              />
              {searchTerm && (
                <button
                  onClick={() => setSearchTerm("")}
                  className="absolute right-2.5 top-2.5 text-slate-500 hover:text-slate-300"
                >
                  <X size={12} />
                </button>
              )}
            </div>

            <div className="flex items-center p-1 rounded-xl bg-slate-900/80 border border-white/[0.08]">
              <button
                onClick={() => setViewMode("grid")}
                className={`p-1.5 rounded-lg transition-colors ${
                  viewMode === "grid" ? "bg-indigo-600/30 text-indigo-300" : "text-slate-500 hover:text-slate-300"
                }`}
                title="Vista en cuadrícula"
              >
                <LayoutGrid size={15} />
              </button>
              <button
                onClick={() => setViewMode("list")}
                className={`p-1.5 rounded-lg transition-colors ${
                  viewMode === "list" ? "bg-indigo-600/30 text-indigo-300" : "text-slate-500 hover:text-slate-300"
                }`}
                title="Vista en lista"
              >
                <List size={15} />
              </button>
            </div>
          </div>
        </div>

        {realInstances.length === 0 ? (
          <div className="glass-card rounded-3xl p-10 sm:p-14 text-center relative overflow-hidden border border-dashed border-white/15">
            <div className="w-20 h-20 mx-auto rounded-3xl bg-indigo-500/10 border border-indigo-500/20 flex items-center justify-center text-indigo-400 mb-6 shadow-xl shadow-indigo-500/10 animate-float-slow">
              <Server size={38} />
            </div>

            <div className="max-w-md mx-auto mb-8">
              <h3 className="text-xl font-bold text-slate-100 tracking-tight">
                No hay máquinas virtuales creadas
              </h3>
              <p className="text-xs sm:text-sm text-slate-400 mt-2 leading-relaxed">
                Comienza desplegando tu primer servidor virtual KVM. Podrás elegir entre Ubuntu, Debian y asignar vCPU, RAM y disco de forma flexible.
              </p>
            </div>

            <div className="flex flex-wrap items-center justify-center gap-3 mb-10">
              <button
                onClick={onNavigateCreate}
                className="btn-shine-sweep px-6 py-3 bg-gradient-to-r from-indigo-600 to-purple-600 hover:from-indigo-500 hover:to-purple-500 text-white rounded-2xl text-xs font-bold transition-all shadow-xl shadow-indigo-600/30 hover:scale-105 active:scale-95 flex items-center gap-2 border border-white/20"
              >
                <PlusCircle size={16} />
                <span>Desplegar Primer VPS</span>
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 max-w-3xl mx-auto pt-8 border-t border-white/[0.08] text-left">
              <div className="p-4 rounded-2xl bg-slate-950/60 border border-white/[0.06]">
                <div className="w-8 h-8 rounded-xl bg-purple-500/15 text-purple-400 flex items-center justify-center text-xs font-bold mb-2">
                  1
                </div>
                <h4 className="text-xs font-bold text-slate-200">Elige tu Sistema</h4>
                <p className="text-[11px] text-slate-400 mt-1">
                  Imágenes cloud-init optimizadas listas para producción.
                </p>
              </div>

              <div className="p-4 rounded-2xl bg-slate-950/60 border border-white/[0.06]">
                <div className="w-8 h-8 rounded-xl bg-indigo-500/15 text-indigo-400 flex items-center justify-center text-xs font-bold mb-2">
                  2
                </div>
                <h4 className="text-xs font-bold text-slate-200">Asigna Recursos</h4>
                <p className="text-[11px] text-slate-400 mt-1">
                  {capacity
                    ? `Hasta ${capacity.cpu.pool_total_vcpu ?? capacity.cpu.available_vcpu} vCPUs y ${(
                        (capacity.memory.pool_total_bytes ?? capacity.memory.available_bytes) /
                        1024 ** 3
                      ).toFixed(0)} GiB disponibles en este equipo.`
                    : "Recursos detectados y adaptados automáticamente al hardware de tu equipo."}
                </p>
              </div>

              <div className="p-4 rounded-2xl bg-slate-950/60 border border-white/[0.06]">
                <div className="w-8 h-8 rounded-xl bg-emerald-500/15 text-emerald-400 flex items-center justify-center text-xs font-bold mb-2">
                  3
                </div>
                <h4 className="text-xs font-bold text-slate-200">Conéctate por SSH</h4>
                <p className="text-[11px] text-slate-400 mt-1">
                  Puerto seguro y llaves públicas configuradas automáticamente.
                </p>
              </div>
            </div>
          </div>
        ) : filteredInstances.length === 0 ? (
          <div className="glass-card rounded-3xl p-10 text-center text-xs text-slate-400 space-y-2">
            <p className="text-sm font-semibold text-slate-300">
              No se encontraron servidores con los filtros aplicados.
            </p>
            <button
              onClick={() => {
                setStatusFilter("all")
                setSearchTerm("")
              }}
              className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-xl font-semibold transition-colors"
            >
              Restablecer filtros
            </button>
          </div>
        ) : viewMode === "grid" ? (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
            {filteredInstances.map((inst) => (
              <div
                key={inst.id}
                className="glass-card rounded-3xl p-6 flex flex-col justify-between transition-all duration-300 group hover:-translate-y-1"
              >
                <div>
                  <div className="flex items-center justify-between mb-4">
                    <div className="flex items-center gap-2.5">
                      <span
                        className={`w-3 h-3 rounded-full shadow-md ${
                          inst.status === "running"
                            ? "bg-emerald-400 shadow-emerald-400/50"
                            : inst.status === "provisioning"
                            ? "bg-amber-400 animate-pulse shadow-amber-400/50"
                            : "bg-slate-600"
                        }`}
                      />
                      <h3 className="font-bold text-slate-100 text-base group-hover:text-indigo-300 transition-colors">
                        {inst.name}
                      </h3>
                    </div>
                    {inst.is_protected && <ProtectedInstanceBadge isProtected={true} />}
                  </div>

                  <div className="space-y-2.5 py-3.5 border-y border-white/[0.08] text-xs">
                    <div className="flex justify-between items-center text-slate-400">
                      <span>Estado:</span>
                      <span
                        className={`font-semibold capitalize px-2 py-0.5 rounded-full text-[11px] ${
                          inst.status === "running"
                            ? "bg-emerald-500/15 text-emerald-300 border border-emerald-500/30"
                            : inst.status === "provisioning"
                            ? "bg-amber-500/15 text-amber-300 border border-amber-500/30"
                            : "bg-slate-800 text-slate-300 border border-slate-700"
                        }`}
                      >
                        {inst.status}
                      </span>
                    </div>

                    <div className="flex justify-between items-center text-slate-400">
                      <span>Recursos:</span>
                      <span className="font-mono text-slate-200 font-semibold tabular-nums">
                        {inst.vcpu} vCPU · {(inst.memory_bytes / 1024 ** 3).toFixed(1)} GiB · {(inst.disk_bytes / 1024 ** 3).toFixed(0)} GiB
                      </span>
                    </div>

                    <div className="flex justify-between items-center text-slate-400">
                      <span>Acceso SSH:</span>
                      <span className="font-mono text-indigo-400 font-semibold">
                        {inst.ssh_port ? `Puerto ${inst.ssh_port}` : "Asignando..."}
                      </span>
                    </div>
                  </div>

                  {inst.ssh_port && inst.status === "running" && (
                    <div className="mt-3.5">
                      <div className="p-2.5 bg-slate-950/80 border border-white/[0.08] rounded-2xl flex items-center justify-between text-xs font-mono">
                        <span className="text-slate-300 truncate max-w-[210px]">
                          ssh -p {inst.ssh_port} {inst.ssh_user}@127.0.0.1
                        </span>
                        <button
                          onClick={() => handleCopy(`ssh -p ${inst.ssh_port} ${inst.ssh_user}@127.0.0.1`, `ssh-${inst.id}`)}
                          className="p-1 hover:text-indigo-400 text-slate-400 transition-colors rounded-lg hover:bg-slate-850"
                          title="Copiar comando SSH"
                        >
                          {copiedText === `ssh-${inst.id}` ? <Check size={14} className="text-emerald-400" /> : <Copy size={14} />}
                        </button>
                      </div>
                    </div>
                  )}
                </div>

                <div className="mt-6 pt-4 border-t border-white/[0.08] flex items-center justify-between gap-2">
                  <button
                    onClick={() => onSelectInstance(inst.id)}
                    className="px-4 py-2 bg-slate-800/80 hover:bg-slate-700/80 text-slate-200 rounded-2xl text-xs font-semibold transition-all flex items-center gap-1.5 border border-white/[0.08]"
                  >
                    <span>Detalles</span>
                    <ArrowUpRight size={13} />
                  </button>

                  <InstanceActions
                    instanceId={inst.id}
                    instanceName={inst.name}
                    status={inst.status}
                    isProtected={inst.is_protected}
                    onAction={(act, opts) => handleAction(inst.id, act, opts)}
                    onDelete={() => handleDelete(inst.id)}
                    onResizeOpen={() => setResizingInstance(inst)}
                  />
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="glass-card rounded-3xl overflow-hidden border border-white/[0.08]">
            <div className="divide-y divide-white/[0.08]">
              {filteredInstances.map((inst) => (
                <div
                  key={inst.id}
                  className="p-4 sm:p-5 flex flex-col md:flex-row md:items-center justify-between gap-4 hover:bg-slate-900/40 transition-colors"
                >
                  <div className="flex items-center gap-3">
                    <span
                      className={`w-3 h-3 rounded-full ${
                        inst.status === "running" ? "bg-emerald-400 shadow-md shadow-emerald-400/50" : "bg-slate-600"
                      }`}
                    />
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-slate-100 text-sm">{inst.name}</span>
                        {inst.is_protected && <ProtectedInstanceBadge isProtected={true} />}
                      </div>
                      <span className="text-xs font-mono text-slate-400">
                        {inst.vcpu} vCPU · {(inst.memory_bytes / 1024 ** 3).toFixed(1)} GiB RAM · {(inst.disk_bytes / 1024 ** 3).toFixed(0)} GiB SSD
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center gap-4 text-xs font-mono text-slate-300">
                    {inst.ssh_port && (
                      <span className="text-indigo-400">Port {inst.ssh_port}</span>
                    )}
                    <span className="capitalize">{inst.status}</span>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => onSelectInstance(inst.id)}
                      className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-xl text-xs font-semibold transition-colors flex items-center gap-1"
                    >
                      <span>Ver</span>
                      <ArrowUpRight size={13} />
                    </button>
                    <InstanceActions
                      instanceId={inst.id}
                      instanceName={inst.name}
                      status={inst.status}
                      isProtected={inst.is_protected}
                      onAction={(act, opts) => handleAction(inst.id, act, opts)}
                      onDelete={() => handleDelete(inst.id)}
                      onResizeOpen={() => setResizingInstance(inst)}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {resizingInstance && (
        <ResizeModal
          isOpen={true}
          instance={resizingInstance}
          onClose={() => setResizingInstance(null)}
          onSuccess={() => {
            fetchData()
            setResizingInstance(null)
          }}
        />
      )}
    </div>
  )
}