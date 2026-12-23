import React, { useState, useEffect, useMemo, useRef } from "react"
import { api, Instance } from "../lib/api"
import { ProtectedInstanceBadge } from "../components/ProtectedInstanceBadge"
import { InstanceActions } from "../components/InstanceActions"
import { ResizeModal } from "../components/ResizeModal"
import { SshConnectModal } from "../components/SshConnectModal"
import {
  Server, Search, Terminal, ArrowUpRight, Cpu, MemoryStick, HardDrive,
  RefreshCw, PlusCircle, Check, Copy, Activity, Zap, Clock, ShieldCheck,
  ArrowUpDown, ArrowUp, ArrowDown, ChevronDown, ChevronUp,
  LayoutGrid, List, AlertTriangle, CheckCircle2, X, SlidersHorizontal,
  ExternalLink, Layers, Shield
} from "lucide-react"
import { InfoTooltip } from "../components/InfoTooltip"
import { CustomSelect } from "../components/CustomSelect"

interface Props {
  onSelectInstance: (id: number) => void
  onNavigateCreate: () => void
  onNavigateTab?: (tab: string) => void
}

interface ToastMessage {
  id: string
  text: string
  type: "success" | "info" | "warning"
}

export const InstancesCatalog: React.FC<Props> = ({
  onSelectInstance,
  onNavigateCreate,
  onNavigateTab
}) => {
  const [instances, setInstances] = useState<Instance[]>([])
  const [search, setSearch] = useState("")
  const [statusFilter, setStatusFilter] = useState("all")
  const [sortBy, setSortBy] = useState<"name" | "status" | "vcpu" | "memory" | "disk">("name")
  const [sortOrder, setSortOrder] = useState<"asc" | "desc">("asc")
  const [viewMode, setViewMode] = useState<"table" | "grid">("table")
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [justRefreshed, setJustRefreshed] = useState(false)
  const [copiedId, setCopiedId] = useState<string | null>(null)
  const [resizingInstance, setResizingInstance] = useState<Instance | null>(null)
  const [sshModalInstance, setSshModalInstance] = useState<Instance | null>(null)
  const [expandedInstanceId, setExpandedInstanceId] = useState<number | null>(null)
  const [secondsAgo, setSecondsAgo] = useState(0)
  const [lastUpdated, setLastUpdated] = useState<Date>(new Date())
  const [toasts, setToasts] = useState<ToastMessage[]>([])

  const searchInputRef = useRef<HTMLInputElement>(null)

  const addToast = (text: string, type: "success" | "info" | "warning" = "success") => {
    const id = Math.random().toString(36).substring(2, 9)
    setToasts(prev => [...prev, { id, text, type }])
    setTimeout(() => {
      setToasts(prev => prev.filter(t => t.id !== id))
    }, 3200)
  }

  const fetchData = async (isManual = false) => {
    if (isManual) setRefreshing(true)
    try {
      const list = await api.instances.list()
      setInstances(list)
      setLastUpdated(new Date())
      setSecondsAgo(0)
      if (isManual) {
        setJustRefreshed(true)
        setTimeout(() => setJustRefreshed(false), 1200)
        addToast("Lista de instancias sincronizada con el hipervisor", "success")
      }
    } catch {
      addToast("Error al conectar con la API de instancias", "warning")
    } finally {
      setLoading(false)
      if (isManual) setRefreshing(false)
    }
  }

  useEffect(() => {
    fetchData()
  }, [])

  useEffect(() => {
    const timer = setInterval(() => {
      setSecondsAgo(prev => prev + 1)
    }, 1000)
    return () => clearInterval(timer)
  }, [lastUpdated])

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "/" && document.activeElement !== searchInputRef.current) {
        e.preventDefault()
        searchInputRef.current?.focus()
      }
    }
    window.addEventListener("keydown", handleKeyDown)
    return () => window.removeEventListener("keydown", handleKeyDown)
  }, [])

  const handleCopy = (text: string, id: string, message = "Copiado al portapapeles") => {
    navigator.clipboard.writeText(text)
    setCopiedId(id)
    addToast(message, "info")
    setTimeout(() => setCopiedId(null), 2000)
  }

  const handleAction = async (instanceId: number, action: string, options?: any) => {
    try {
      await api.instances.action(instanceId, { action, ...options })
      addToast(`Acción "${action}" enviada correctamente`, "info")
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

  const totalAllocatedVcpu = useMemo(() => {
    return realInstances.reduce((sum, i) => sum + (i.vcpu || 0), 0)
  }, [realInstances])

  const totalAllocatedRamGib = useMemo(() => {
    return (realInstances.reduce((sum, i) => sum + (i.memory_bytes || 0), 0) / (1024 ** 3)).toFixed(1)
  }, [realInstances])

  const totalAllocatedDiskGib = useMemo(() => {
    return Math.round(realInstances.reduce((sum, i) => sum + (i.disk_bytes || 0), 0) / (1024 ** 3))
  }, [realInstances])

  const filteredInstances = useMemo(() => {
    const list = realInstances.filter(i => {
      const q = search.toLowerCase().trim()
      const matchesSearch =
        !q ||
        i.name.toLowerCase().includes(q) ||
        i.uuid.toLowerCase().includes(q) ||
        (i.ip_address && i.ip_address.includes(q)) ||
        (i.ssh_port && i.ssh_port.toString().includes(q))

      const matchesStatus =
        statusFilter === "all" ||
        (statusFilter === "running" && i.status === "running") ||
        (statusFilter === "stopped" && i.status === "stopped") ||
        (statusFilter === "transition" && (i.status === "provisioning" || i.status === "deleting"))

      return matchesSearch && matchesStatus
    })

    return list.sort((a, b) => {
      let comparison = 0
      if (sortBy === "name") {
        comparison = a.name.localeCompare(b.name)
      } else if (sortBy === "status") {
        comparison = a.status.localeCompare(b.status)
      } else if (sortBy === "vcpu") {
        comparison = a.vcpu - b.vcpu
      } else if (sortBy === "memory") {
        comparison = a.memory_bytes - b.memory_bytes
      } else if (sortBy === "disk") {
        comparison = a.disk_bytes - b.disk_bytes
      }
      return sortOrder === "asc" ? comparison : -comparison
    })
  }, [realInstances, search, statusFilter, sortBy, sortOrder])

  const toggleSort = (column: "name" | "status" | "vcpu" | "memory" | "disk") => {
    if (sortBy === column) {
      setSortOrder(prev => (prev === "asc" ? "desc" : "asc"))
    } else {
      setSortBy(column)
      setSortOrder("asc")
    }
  }

  return (
    <div className="space-y-6 animate-in fade-in duration-300 pb-12">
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

      <div className="glass-card p-6 sm:p-8 rounded-3xl relative overflow-hidden group">
        <div className="absolute top-0 right-0 w-96 h-96 bg-gradient-to-br from-indigo-500/10 via-purple-500/5 to-transparent rounded-full blur-3xl pointer-events-none" />

        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6 relative z-10">
          <div>
            <div className="flex flex-wrap items-center gap-3 mb-2">
              <h1 className="text-2xl sm:text-3xl font-bold text-slate-100 tracking-tight bg-gradient-to-r from-white via-slate-100 to-slate-300 bg-clip-text">
                Catálogo de Instancias VPS
              </h1>
              <span className="px-3 py-1 rounded-full text-xs font-mono font-bold bg-indigo-500/15 text-indigo-300 border border-indigo-500/30">
                {realInstances.length} {realInstances.length === 1 ? "instancia" : "instancias"}
              </span>
            </div>
            <div className="flex items-center gap-2 mt-1">
              <p className="text-xs sm:text-sm text-slate-400 max-w-2xl leading-relaxed">
                Control de ciclo de vida, asignación de recursos dedicados y gestión de accesos SSH sobre hipervisor KVM.
              </p>
              <InfoTooltip
                title="Catálogo de Instancias"
                text="Gestión de máquinas virtuales KVM aprovisionadas con aislamiento de hardware vCPU y memoria garantizada."
                position="bottom"
              />
            </div>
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

            <button
              onClick={() => fetchData(true)}
              disabled={refreshing}
              className="flex items-center gap-2 px-4 py-2 bg-slate-800/80 hover:bg-slate-700/80 text-slate-200 rounded-2xl text-xs font-semibold transition-all border border-white/[0.08] active:scale-95 disabled:opacity-50"
              title="Sincronizar lista con el hipervisor"
            >
              {justRefreshed ? (
                <Check size={14} className="text-emerald-400" />
              ) : (
                <RefreshCw size={14} className={refreshing ? "animate-spin text-indigo-400" : ""} />
              )}
              <span>{justRefreshed ? "Sincronizado" : "Refrescar"}</span>
            </button>

            <button
              onClick={onNavigateCreate}
              className="btn-shine-sweep flex items-center gap-2 px-5 py-2.5 bg-gradient-to-r from-indigo-600 to-purple-600 hover:from-indigo-500 hover:to-purple-500 text-white rounded-2xl text-xs font-bold transition-all shadow-lg shadow-indigo-600/30 hover:scale-[1.02] active:scale-95 border border-white/20"
            >
              <PlusCircle size={16} className="transition-transform group-hover:rotate-90 duration-300" />
              <span>Crear Nueva Instancia</span>
            </button>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 sm:gap-4">
        <button
          onClick={() => setStatusFilter("all")}
          className={`glass-card p-4 rounded-2xl text-left transition-all group ${
            statusFilter === "all" ? "border-indigo-500/50 bg-indigo-950/20 shadow-md shadow-indigo-500/10" : ""
          }`}
        >
          <div className="flex items-center justify-between mb-1">
            <span className="text-xs text-slate-400 font-medium">Total de VMs</span>
            <div className="w-7 h-7 rounded-xl bg-indigo-500/15 text-indigo-400 flex items-center justify-center">
              <Server size={14} />
            </div>
          </div>
          <span className="text-2xl font-bold font-mono text-slate-100 tabular-nums">
            {realInstances.length}
          </span>
        </button>

        <button
          onClick={() => setStatusFilter("running")}
          className={`glass-card p-4 rounded-2xl text-left transition-all group ${
            statusFilter === "running" ? "border-emerald-500/50 bg-emerald-950/20 shadow-md shadow-emerald-500/10" : ""
          }`}
        >
          <div className="flex items-center justify-between mb-1">
            <span className="text-xs text-slate-400 font-medium">Encendidas</span>
            <div className="w-7 h-7 rounded-xl bg-emerald-500/15 text-emerald-400 flex items-center justify-center">
              <Activity size={14} className={runningCount > 0 ? "animate-pulse" : ""} />
            </div>
          </div>
          <span className="text-2xl font-bold font-mono text-emerald-400 tabular-nums">
            {runningCount}
          </span>
        </button>

        <button
          onClick={() => setStatusFilter("stopped")}
          className={`glass-card p-4 rounded-2xl text-left transition-all group ${
            statusFilter === "stopped" ? "border-slate-600 bg-slate-900/60" : ""
          }`}
        >
          <div className="flex items-center justify-between mb-1">
            <span className="text-xs text-slate-400 font-medium">Apagadas</span>
            <div className="w-7 h-7 rounded-xl bg-slate-800 text-slate-400 flex items-center justify-center">
              <Zap size={14} />
            </div>
          </div>
          <span className="text-2xl font-bold font-mono text-slate-400 tabular-nums">
            {stoppedCount}
          </span>
        </button>

        <button
          onClick={() => setStatusFilter("transition")}
          className={`glass-card p-4 rounded-2xl text-left transition-all group ${
            statusFilter === "transition" ? "border-amber-500/50 bg-amber-950/20 shadow-md shadow-amber-500/10" : ""
          }`}
        >
          <div className="flex items-center justify-between mb-1">
            <span className="text-xs text-slate-400 font-medium">En Transición</span>
            <div className="w-7 h-7 rounded-xl bg-amber-500/15 text-amber-400 flex items-center justify-center">
              <Clock size={14} className={provisioningCount > 0 ? "animate-spin" : ""} />
            </div>
          </div>
          <span className="text-2xl font-bold font-mono text-amber-400 tabular-nums">
            {provisioningCount}
          </span>
        </button>
      </div>

      <div className="glass-card p-4 rounded-2xl flex flex-col md:flex-row items-stretch md:items-center justify-between gap-4">
        <div className="relative flex-1">
          <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-500 pointer-events-none" size={15} />
          <input
            ref={searchInputRef}
            type="text"
            placeholder="Buscar por nombre, UUID, IP o puerto... (Presiona '/' para enfocar)"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full bg-slate-950/80 border border-white/[0.08] focus:border-indigo-500 rounded-xl pl-10 pr-9 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none transition-colors"
          />
          {search && (
            <button
              onClick={() => setSearch("")}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-300"
            >
              <X size={13} />
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex p-1 rounded-xl bg-slate-950/80 border border-white/[0.08]">
            <button
              onClick={() => setStatusFilter("all")}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                statusFilter === "all"
                  ? "bg-indigo-600/30 text-indigo-300 border border-indigo-500/30"
                  : "text-slate-400 hover:text-slate-200"
              }`}
            >
              Todas ({realInstances.length})
            </button>
            <button
              onClick={() => setStatusFilter("running")}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                statusFilter === "running"
                  ? "bg-emerald-600/30 text-emerald-300 border border-emerald-500/30"
                  : "text-slate-400 hover:text-slate-200"
              }`}
            >
              Activas ({runningCount})
            </button>
            <button
              onClick={() => setStatusFilter("stopped")}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                statusFilter === "stopped"
                  ? "bg-slate-700/60 text-slate-200 border border-slate-600/60"
                  : "text-slate-400 hover:text-slate-200"
              }`}
            >
              Detenidas ({stoppedCount})
            </button>
          </div>

          <div className="flex items-center gap-1.5">
            <CustomSelect
              prefix="Orden:"
              value={sortBy}
              onChange={(val) => setSortBy(val as any)}
              options={[
                { value: "name", label: "Nombre" },
                { value: "status", label: "Estado" },
                { value: "vcpu", label: "vCPU" },
                { value: "memory", label: "RAM" },
                { value: "disk", label: "Disco" },
              ]}
            />
            <button
              onClick={() => setSortOrder(prev => (prev === "asc" ? "desc" : "asc"))}
              className="p-2 rounded-xl bg-white dark:bg-slate-950/80 border border-slate-200 dark:border-white/[0.08] hover:border-indigo-500/40 hover:bg-slate-50 dark:hover:bg-slate-900 text-slate-500 dark:text-slate-400 hover:text-indigo-600 dark:hover:text-indigo-400 shadow-sm transition-all active:scale-95"
              title={sortOrder === "asc" ? "Orden ascendente" : "Orden descendente"}
            >
              {sortOrder === "asc" ? <ArrowUp size={14} /> : <ArrowDown size={14} />}
            </button>
          </div>

          <div className="flex items-center p-1 rounded-xl bg-slate-950/80 border border-white/[0.08]">
            <button
              onClick={() => setViewMode("table")}
              className={`p-1.5 rounded-lg transition-colors ${
                viewMode === "table" ? "bg-indigo-600/30 text-indigo-300" : "text-slate-500 hover:text-slate-300"
              }`}
              title="Vista en tabla"
            >
              <List size={15} />
            </button>
            <button
              onClick={() => setViewMode("grid")}
              className={`p-1.5 rounded-lg transition-colors ${
                viewMode === "grid" ? "bg-indigo-600/30 text-indigo-300" : "text-slate-500 hover:text-slate-300"
              }`}
              title="Vista en cuadrícula"
            >
              <LayoutGrid size={15} />
            </button>
          </div>
        </div>
      </div>

      {loading ? (
        <div className="glass-card rounded-3xl p-6 space-y-4">
          {Array.from({ length: 3 }).map((_, i) => (
            <div key={i} className="h-16 rounded-2xl bg-slate-800/40 animate-pulse border border-white/[0.04]" />
          ))}
        </div>
      ) : realInstances.length === 0 ? (
        <div className="glass-card rounded-3xl p-10 sm:p-14 text-center relative overflow-hidden border border-dashed border-white/15">
          <div className="w-20 h-20 mx-auto rounded-3xl bg-indigo-500/10 border border-indigo-500/20 flex items-center justify-center text-indigo-400 mb-6 shadow-xl shadow-indigo-500/10 animate-float-slow">
            <Server size={38} />
          </div>

          <div className="max-w-md mx-auto mb-8">
            <h3 className="text-xl font-bold text-slate-100 tracking-tight">
              No hay máquinas virtuales creadas
            </h3>
            <p className="text-xs sm:text-sm text-slate-400 mt-2 leading-relaxed">
              Aún no has creado ningún VPS en esta plataforma. Comienza desplegando tu primera partición virtual con recursos KVM garantizados.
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
              <h4 className="text-xs font-bold text-slate-200">Elige Imagen</h4>
              <p className="text-[11px] text-slate-400 mt-1">
                Ubuntu Server, Debian o distros cloud preconfiguradas.
              </p>
            </div>

            <div className="p-4 rounded-2xl bg-slate-950/60 border border-white/[0.06]">
              <div className="w-8 h-8 rounded-xl bg-indigo-500/15 text-indigo-400 flex items-center justify-center text-xs font-bold mb-2">
                2
              </div>
              <h4 className="text-xs font-bold text-slate-200">Asigna Hardware</h4>
              <p className="text-[11px] text-slate-400 mt-1">
                Configura núcleos vCPU, memoria RAM y tamaño de disco.
              </p>
            </div>

            <div className="p-4 rounded-2xl bg-slate-950/60 border border-white/[0.06]">
              <div className="w-8 h-8 rounded-xl bg-emerald-500/15 text-emerald-400 flex items-center justify-center text-xs font-bold mb-2">
                3
              </div>
              <h4 className="text-xs font-bold text-slate-200">Acceso SSH Inmediato</h4>
              <p className="text-[11px] text-slate-400 mt-1">
                Puerto redireccionado y llaves públicas listas en segundos.
              </p>
            </div>
          </div>
        </div>
      ) : filteredInstances.length === 0 ? (
        <div className="glass-card rounded-3xl p-10 text-center text-xs text-slate-400 space-y-3">
          <div className="w-12 h-12 mx-auto rounded-2xl bg-slate-800 text-slate-400 flex items-center justify-center">
            <Search size={22} />
          </div>
          <p className="text-sm font-semibold text-slate-200">
            No se encontraron instancias con los filtros actuales
          </p>
          <p className="text-xs text-slate-500 max-w-sm mx-auto">
            Prueba ajustando el término de búsqueda o seleccionando otro estado en los filtros rápidos.
          </p>
          <button
            onClick={() => {
              setSearch("")
              setStatusFilter("all")
            }}
            className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-xl font-semibold transition-colors"
          >
            Restablecer búsqueda y filtros
          </button>
        </div>
      ) : viewMode === "table" ? (
        <div className="glass-card rounded-3xl overflow-hidden border border-white/[0.08] shadow-2xl">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b border-white/[0.08] text-slate-400 font-semibold bg-slate-950/60 sticky top-0 backdrop-blur-md z-10">
                  <th
                    onClick={() => toggleSort("name")}
                    className="py-3.5 px-4 cursor-pointer hover:text-slate-200 transition-colors w-[28%]"
                  >
                    <div className="flex items-center gap-1.5">
                      <span>Instancia / Identificador</span>
                      {sortBy === "name" ? (
                        sortOrder === "asc" ? <ArrowUp size={12} className="text-indigo-400" /> : <ArrowDown size={12} className="text-indigo-400" />
                      ) : (
                        <ArrowUpDown size={12} className="text-slate-600" />
                      )}
                    </div>
                  </th>
                  <th
                    onClick={() => toggleSort("status")}
                    className="py-3.5 px-4 cursor-pointer hover:text-slate-200 transition-colors w-[15%]"
                  >
                    <div className="flex items-center gap-1.5">
                      <span>Estado</span>
                      {sortBy === "status" ? (
                        sortOrder === "asc" ? <ArrowUp size={12} className="text-indigo-400" /> : <ArrowDown size={12} className="text-indigo-400" />
                      ) : (
                        <ArrowUpDown size={12} className="text-slate-600" />
                      )}
                    </div>
                  </th>
                  <th
                    onClick={() => toggleSort("vcpu")}
                    className="py-3.5 px-4 cursor-pointer hover:text-slate-200 transition-colors w-[22%]"
                  >
                    <div className="flex items-center gap-1.5">
                      <span>Recursos Asignados</span>
                      {sortBy === "vcpu" ? (
                        sortOrder === "asc" ? <ArrowUp size={12} className="text-indigo-400" /> : <ArrowDown size={12} className="text-indigo-400" />
                      ) : (
                        <ArrowUpDown size={12} className="text-slate-600" />
                      )}
                    </div>
                  </th>
                  <th className="py-3.5 px-4 w-[20%]">
                    <span>Conexión SSH</span>
                  </th>
                  <th className="py-3.5 px-4 text-right w-[15%]">
                    <span>Acciones</span>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.06] text-slate-300">
                {filteredInstances.map((inst) => {
                  const isExpanded = expandedInstanceId === inst.id
                  return (
                    <React.Fragment key={inst.id}>
                      <tr className="hover:bg-slate-900/50 transition-colors group">
                        <td className="py-3.5 px-4">
                          <div className="flex items-center gap-3">
                            <div className="w-9 h-9 rounded-2xl bg-indigo-500/10 border border-indigo-500/20 text-indigo-400 flex items-center justify-center font-bold flex-shrink-0 group-hover:scale-105 transition-transform">
                              <Server size={18} />
                            </div>
                            <div className="min-w-0">
                              <div className="flex items-center gap-2">
                                <span className="font-bold text-slate-100 text-sm truncate">
                                  {inst.name}
                                </span>
                                {inst.is_protected && <ProtectedInstanceBadge isProtected={true} />}
                              </div>
                              <div className="flex items-center gap-2 mt-0.5">
                                <span className="font-mono text-[11px] text-slate-500 truncate max-w-[130px]">
                                  {inst.uuid}
                                </span>
                                <button
                                  onClick={() => handleCopy(inst.uuid, `uuid-${inst.id}`, "UUID copiado")}
                                  className="text-slate-500 hover:text-indigo-400 transition-colors"
                                  title="Copiar UUID completo"
                                >
                                  {copiedId === `uuid-${inst.id}` ? (
                                    <Check size={11} className="text-emerald-400" />
                                  ) : (
                                    <Copy size={11} />
                                  )}
                                </button>
                              </div>
                            </div>
                          </div>
                        </td>

                        <td className="py-3.5 px-4">
                          <span
                            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold ${
                              inst.status === "running"
                                ? "bg-emerald-500/15 text-emerald-300 border border-emerald-500/30"
                                : inst.status === "provisioning"
                                ? "bg-amber-500/15 text-amber-300 border border-amber-500/30"
                                : "bg-slate-800 text-slate-400 border border-slate-700"
                            }`}
                          >
                            <span
                              className={`w-1.5 h-1.5 rounded-full ${
                                inst.status === "running"
                                  ? "bg-emerald-400 shadow-sm shadow-emerald-400/80"
                                  : inst.status === "provisioning"
                                  ? "bg-amber-400 animate-pulse"
                                  : "bg-slate-500"
                              }`}
                            />
                            <span className="capitalize">{inst.status}</span>
                          </span>
                        </td>

                        <td className="py-3.5 px-4">
                          <div className="flex flex-wrap items-center gap-2 font-mono text-xs">
                            <span className="px-2 py-0.5 rounded-lg bg-slate-900 border border-white/[0.08] text-slate-300">
                              {inst.vcpu} vCPU
                            </span>
                            <span className="px-2 py-0.5 rounded-lg bg-slate-900 border border-white/[0.08] text-slate-300">
                              {(inst.memory_bytes / 1024 ** 3).toFixed(1)} GiB
                            </span>
                            <span className="px-2 py-0.5 rounded-lg bg-slate-900 border border-white/[0.08] text-slate-300">
                              {Math.round(inst.disk_bytes / 1024 ** 3)} GiB
                            </span>
                          </div>
                        </td>

                        <td className="py-3.5 px-4">
                          {inst.ssh_port ? (
                            <div className="flex items-center gap-2">
                              <span className="font-mono text-xs font-semibold text-emerald-400 bg-emerald-500/10 px-2 py-0.5 rounded-lg border border-emerald-500/20">
                                127.0.0.1:{inst.ssh_port}
                              </span>
                              <button
                                onClick={() => setSshModalInstance(inst)}
                                className="px-2 py-0.5 rounded-lg bg-slate-800/80 hover:bg-slate-700 text-[11px] font-semibold text-slate-300 hover:text-white transition-colors"
                                title="Ver detalles y comandos de conexión SSH"
                              >
                                Conectar
                              </button>
                            </div>
                          ) : (
                            <span className="text-slate-500 text-xs italic">
                              Puerto no asignado
                            </span>
                          )}
                        </td>

                        <td className="py-3.5 px-4 text-right">
                          <div className="flex items-center justify-end gap-1.5">
                            <InstanceActions
                              instanceId={inst.id}
                              instanceName={inst.name}
                              status={inst.status}
                              isProtected={inst.is_protected}
                              onAction={(action, options) => handleAction(inst.id, action, options)}
                              onDelete={() => handleDelete(inst.id)}
                              onResizeOpen={() => setResizingInstance(inst)}
                            />

                            <button
                              onClick={() => onSelectInstance(inst.id)}
                              className="p-1.5 text-slate-400 hover:text-indigo-300 hover:bg-indigo-500/10 rounded-xl transition-colors"
                              title="Ver página completa de detalles"
                            >
                              <ArrowUpRight size={17} />
                            </button>

                            <button
                              onClick={() => setExpandedInstanceId(isExpanded ? null : inst.id)}
                              className="p-1.5 text-slate-500 hover:text-slate-300 transition-colors"
                              title={isExpanded ? "Ocultar vista rápida" : "Ver vista rápida"}
                            >
                              {isExpanded ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
                            </button>
                          </div>
                        </td>
                      </tr>

                      {isExpanded && (
                        <tr className="bg-slate-950/70 border-b border-white/[0.06] animate-in fade-in duration-200">
                          <td colSpan={5} className="p-4 sm:p-5">
                            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
                              <div className="p-3.5 rounded-2xl bg-slate-900/60 border border-white/[0.08]">
                                <span className="text-slate-400 block mb-1 font-medium">Comando de Conexión SSH:</span>
                                <div className="flex items-center justify-between font-mono text-[11px] text-emerald-400 bg-slate-950 p-2 rounded-xl border border-slate-800">
                                  <span className="truncate mr-2">
                                    ssh -p {inst.ssh_port || 22} {inst.ssh_user || "vpsuser"}@127.0.0.1
                                  </span>
                                  <button
                                    onClick={() => handleCopy(`ssh -p ${inst.ssh_port || 22} ${inst.ssh_user || "vpsuser"}@127.0.0.1`, `cmd-${inst.id}`, "Comando SSH copiado")}
                                    className="text-slate-400 hover:text-white"
                                  >
                                    {copiedId === `cmd-${inst.id}` ? <Check size={14} className="text-emerald-400" /> : <Copy size={14} />}
                                  </button>
                                </div>
                              </div>

                              <div className="p-3.5 rounded-2xl bg-slate-900/60 border border-white/[0.08]">
                                <span className="text-slate-400 block mb-1 font-medium">Asignación de Memoria y Disco:</span>
                                <p className="text-slate-200 font-mono text-xs">
                                  {(inst.memory_bytes / 1024 ** 3).toFixed(1)} GiB RAM · {Math.round(inst.disk_bytes / 1024 ** 3)} GiB Disco (qcow2 COW)
                                </p>
                              </div>

                              <div className="p-3.5 rounded-2xl bg-slate-900/60 border border-white/[0.08] flex items-center justify-between">
                                <div>
                                  <span className="text-slate-400 block mb-0.5 font-medium">Estado y Protección:</span>
                                  <span className="text-slate-200 text-xs capitalize">
                                    {inst.status} · {inst.is_protected ? "Protegido" : "Desbloqueado"}
                                  </span>
                                </div>
                                <button
                                  onClick={() => onSelectInstance(inst.id)}
                                  className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl text-xs font-semibold transition-colors flex items-center gap-1.5 shadow-md shadow-indigo-600/20"
                                >
                                  <span>Panel Detallado</span>
                                  <ArrowUpRight size={13} />
                                </button>
                              </div>
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  )
                })}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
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
                          ? "bg-amber-400 animate-pulse"
                          : "bg-slate-600"
                      }`}
                    />
                    <h3 className="font-bold text-slate-100 text-base group-hover:text-indigo-300 transition-colors truncate max-w-[180px]">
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
                      {inst.vcpu} vCPU · {(inst.memory_bytes / 1024 ** 3).toFixed(1)} GiB · {Math.round(inst.disk_bytes / 1024 ** 3)} GiB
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
                      <span className="text-slate-300 truncate max-w-[200px]">
                        ssh -p {inst.ssh_port} {inst.ssh_user || "vpsuser"}@127.0.0.1
                      </span>
                      <button
                        onClick={() => handleCopy(`ssh -p ${inst.ssh_port} ${inst.ssh_user || "vpsuser"}@127.0.0.1`, `ssh-grid-${inst.id}`, "Comando SSH copiado")}
                        className="p-1 hover:text-indigo-400 text-slate-400 transition-colors rounded-lg"
                        title="Copiar comando SSH"
                      >
                        {copiedId === `ssh-grid-${inst.id}` ? (
                          <Check size={14} className="text-emerald-400" />
                        ) : (
                          <Copy size={14} />
                        )}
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
      )}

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

      {sshModalInstance && (
        <SshConnectModal
          isOpen={true}
          onClose={() => setSshModalInstance(null)}
          instanceName={sshModalInstance.name}
          sshPort={sshModalInstance.ssh_port}
          sshUser={sshModalInstance.ssh_user}
          ipAddress={sshModalInstance.ip_address}
        />
      )}
    </div>
  )
}