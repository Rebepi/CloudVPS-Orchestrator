import React, { useState, useEffect, useMemo, useRef } from "react"
import { api, Backup, Instance, CapacityBreakdown } from "../lib/api"
import {
  Archive, RefreshCw, Trash2, RotateCcw, PlusCircle, Search, X,
  ShieldCheck, CheckCircle2, AlertTriangle, Check,
  Copy, HardDrive, Server, Clock, ArrowUpRight, ChevronDown,
  ChevronUp, LayoutGrid, List, ExternalLink, Shield,
  Activity, Sparkles, Filter, AlertCircle, ArrowUpDown, ArrowUp, ArrowDown
} from "lucide-react"
import { InfoTooltip } from "../components/InfoTooltip"
import { CustomSelect } from "../components/CustomSelect"

interface Props {
  onNavigateTab?: (tab: string) => void
  onSelectInstance?: (id: number) => void
}

interface ToastMessage {
  id: string
  text: string
  type: "success" | "info" | "warning"
}

export const BackupsPage: React.FC<Props> = ({ onNavigateTab, onSelectInstance }) => {
  const [backups, setBackups] = useState<Backup[]>([])
  const [instances, setInstances] = useState<Instance[]>([])
  const [capacity, setCapacity] = useState<CapacityBreakdown | null>(null)
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [justRefreshed, setJustRefreshed] = useState(false)
  const [search, setSearch] = useState("")
  const [statusFilter, setStatusFilter] = useState("all")
  const [selectedInstanceFilter, setSelectedInstanceFilter] = useState<string>("all")
  const [sortBy, setSortBy] = useState<"created_at" | "name" | "size_bytes" | "instance_id">("created_at")
  const [sortOrder, setSortOrder] = useState<"asc" | "desc">("desc")
  const [viewMode, setViewMode] = useState<"table" | "grid">("table")
  const [copiedId, setCopiedId] = useState<string | null>(null)
  const [expandedBackupId, setExpandedBackupId] = useState<number | null>(null)
  const [secondsAgo, setSecondsAgo] = useState(0)
  const [lastUpdated, setLastUpdated] = useState<Date>(new Date())

  const [createModalOpen, setCreateModalOpen] = useState(false)
  const [targetInstanceId, setTargetInstanceId] = useState<number | null>(null)
  const [creatingBackup, setCreatingBackup] = useState(false)

  const [restoreModalBackup, setRestoreModalBackup] = useState<Backup | null>(null)
  const [restoringBackup, setRestoringBackup] = useState(false)

  const [deleteModalBackup, setDeleteModalBackup] = useState<Backup | null>(null)
  const [deletingBackup, setDeletingBackup] = useState(false)

  const [toasts, setToasts] = useState<ToastMessage[]>([])
  const searchInputRef = useRef<HTMLInputElement>(null)

  const addToast = (text: string, type: "success" | "info" | "warning" = "info") => {
    const id = Math.random().toString(36).substring(2, 9)
    setToasts(prev => [...prev, { id, text, type }])
    setTimeout(() => {
      setToasts(prev => prev.filter(t => t.id !== id))
    }, 3200)
  }

  const fetchData = async (isManual = false) => {
    if (isManual) setRefreshing(true)
    try {
      const [bList, iList, cap] = await Promise.all([
        api.backups.list(),
        api.instances.list().catch(() => []),
        api.capacity.get().catch(() => null)
      ])
      setBackups(bList)
      setInstances(iList)
      if (cap) setCapacity(cap)
      setLastUpdated(new Date())
      setSecondsAgo(0)
      if (isManual) {
        setJustRefreshed(true)
        setTimeout(() => setJustRefreshed(false), 1200)
        addToast("Lista de copias de seguridad sincronizada", "success")
      }
    } catch {
      addToast("Error al conectar con la API de backups", "warning")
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

  const instanceMap = useMemo(() => {
    const map = new Map<number, Instance>()
    instances.forEach(inst => map.set(inst.id, inst))
    return map
  }, [instances])

  const handleCreateBackupSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!targetInstanceId) {
      alert("Selecciona una instancia para respaldar")
      return
    }
    setCreatingBackup(true)
    try {
      const res = await api.instances.backup(targetInstanceId)
      addToast(`Backup iniciado en segundo plano (Operación #${res.operation_id})`, "success")
      setCreateModalOpen(false)
      setTargetInstanceId(null)
      await fetchData()
    } catch (err: any) {
      alert(err.message || "Error al solicitar creación de backup")
    } finally {
      setCreatingBackup(false)
    }
  }

  const handleRestoreConfirm = async () => {
    if (!restoreModalBackup) return
    setRestoringBackup(true)
    try {
      const res = await api.backups.restore(restoreModalBackup.id)
      addToast(`Restauración iniciada como nueva instancia (Operación #${res.operation_id})`, "success")
      setRestoreModalBackup(null)
      await fetchData()
    } catch (err: any) {
      alert(err.message || "Error al restaurar backup")
    } finally {
      setRestoringBackup(false)
    }
  }

  const handleDeleteConfirm = async () => {
    if (!deleteModalBackup) return
    setDeletingBackup(true)
    try {
      await api.backups.delete(deleteModalBackup.id)
      addToast("Copia de seguridad eliminada definitivamente", "warning")
      setDeleteModalBackup(null)
      await fetchData()
    } catch (err: any) {
      alert(err.message || "Error al eliminar backup")
    } finally {
      setDeletingBackup(false)
    }
  }

  const totalBackupBytes = useMemo(() => {
    return backups.reduce((acc, b) => acc + (b.size_bytes || 0), 0)
  }, [backups])

  const totalBackupGib = (totalBackupBytes / (1024 ** 3)).toFixed(2)

  const verifiedCount = backups.filter(b => b.status === "completed").length
  const pendingCount = backups.filter(b => b.status === "pending").length
  const failedCount = backups.filter(b => b.status !== "completed" && b.status !== "pending").length

  const latestBackupDate = useMemo(() => {
    if (backups.length === 0) return null
    const dates = backups.map(b => new Date(b.created_at).getTime())
    return new Date(Math.max(...dates))
  }, [backups])

  const formatRelativeTime = (date: Date | null) => {
    if (!date) return "Aún sin backups"
    const diffSeconds = Math.floor((Date.now() - date.getTime()) / 1000)
    if (diffSeconds < 60) return "hace unos segundos"
    const diffMinutes = Math.floor(diffSeconds / 60)
    if (diffMinutes < 60) return `hace ${diffMinutes} min`
    const diffHours = Math.floor(diffMinutes / 60)
    if (diffHours < 24) return `hace ${diffHours} h`
    const diffDays = Math.floor(diffHours / 24)
    return `hace ${diffDays} d`
  }

  const filteredBackups = useMemo(() => {
    const list = backups.filter(b => {
      const q = search.toLowerCase().trim()
      const instName = instanceMap.get(b.instance_id)?.name.toLowerCase() || ""
      const matchesSearch =
        !q ||
        b.name.toLowerCase().includes(q) ||
        instName.includes(q) ||
        b.instance_id.toString().includes(q) ||
        (b.checksum_sha256 && b.checksum_sha256.toLowerCase().includes(q)) ||
        (b.backup_path && b.backup_path.toLowerCase().includes(q))

      const matchesStatus =
        statusFilter === "all" ||
        (statusFilter === "completed" && b.status === "completed") ||
        (statusFilter === "pending" && b.status === "pending") ||
        (statusFilter === "failed" && b.status !== "completed" && b.status !== "pending")

      const matchesInstance =
        selectedInstanceFilter === "all" ||
        b.instance_id.toString() === selectedInstanceFilter

      return matchesSearch && matchesStatus && matchesInstance
    })

    return list.sort((a, b) => {
      let comparison = 0
      if (sortBy === "created_at") {
        comparison = new Date(a.created_at).getTime() - new Date(b.created_at).getTime()
      } else if (sortBy === "name") {
        comparison = a.name.localeCompare(b.name)
      } else if (sortBy === "size_bytes") {
        comparison = a.size_bytes - b.size_bytes
      } else if (sortBy === "instance_id") {
        comparison = a.instance_id - b.instance_id
      }
      return sortOrder === "asc" ? comparison : -comparison
    })
  }, [backups, search, statusFilter, selectedInstanceFilter, sortBy, sortOrder, instanceMap])

  const toggleSort = (col: "created_at" | "name" | "size_bytes" | "instance_id") => {
    if (sortBy === col) {
      setSortOrder(prev => (prev === "asc" ? "desc" : "asc"))
    } else {
      setSortBy(col)
      setSortOrder("desc")
    }
  }

  return (
    <div className="space-y-6 animate-in fade-in duration-300 pb-16">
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
              <div className="w-10 h-10 rounded-2xl bg-indigo-500/15 border border-indigo-500/30 text-indigo-400 flex items-center justify-center shadow-lg shadow-indigo-500/10">
                <Archive size={20} />
              </div>
              <h1 className="text-2xl sm:text-3xl font-bold text-slate-100 tracking-tight bg-gradient-to-r from-white via-slate-100 to-slate-300 bg-clip-text">
                Copias de Seguridad
              </h1>
              <span className="px-3 py-1 rounded-full text-xs font-mono font-bold bg-indigo-500/15 text-indigo-300 border border-indigo-500/30">
                {backups.length} {backups.length === 1 ? "backup" : "backups"}
              </span>
            </div>
            <div className="flex items-center gap-2 mt-1">
              <p className="text-xs sm:text-sm text-slate-400 max-w-2xl leading-relaxed">
                Archivos independientes qcow2 con verificación criptográfica SHA-256 para restaurar y proteger tus servidores virtuales.
              </p>
              <InfoTooltip
                title="Copias de Seguridad (Backups)"
                text="Los backups son clones completos del disco virtual qcow2 empaquetados con verificación SHA-256 para garantizar restauración íntegra."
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
              title="Sincronizar copias con el almacenamiento del hipervisor"
            >
              {justRefreshed ? (
                <Check size={14} className="text-emerald-400" />
              ) : (
                <RefreshCw size={14} className={refreshing ? "animate-spin text-indigo-400" : ""} />
              )}
              <span>{justRefreshed ? "Sincronizado" : "Refrescar"}</span>
            </button>

            <button
              onClick={() => {
                if (instances.length > 0 && !targetInstanceId) {
                  setTargetInstanceId(instances[0].id)
                }
                setCreateModalOpen(true)
              }}
              className="btn-shine-sweep flex items-center gap-2 px-5 py-2.5 bg-gradient-to-r from-indigo-600 to-purple-600 hover:from-indigo-500 hover:to-purple-500 text-white rounded-2xl text-xs font-bold transition-all shadow-lg shadow-indigo-600/30 hover:scale-[1.02] active:scale-95 border border-white/20"
            >
              <PlusCircle size={16} />
              <span>Crear Backup</span>
            </button>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 sm:gap-4">
        <div className="glass-card p-4 rounded-2xl text-left">
          <div className="flex items-center justify-between mb-1">
            <div className="flex items-center gap-1.5">
              <span className="text-xs text-slate-400 font-medium">Total de Backups</span>
              <InfoTooltip title="Total de Backups" text="Cantidad de imágenes completas qcow2 almacenadas localmente en el pool de copias de seguridad." position="top" />
            </div>
            <div className="w-7 h-7 rounded-xl bg-indigo-500/15 text-indigo-400 flex items-center justify-center">
              <Archive size={14} />
            </div>
          </div>
          <div className="flex items-baseline gap-2">
            <span className="text-2xl font-bold font-mono text-slate-100 tabular-nums">
              {backups.length}
            </span>
            <span className="text-[11px] font-mono text-indigo-400">archivos qcow2</span>
          </div>
        </div>

        <div className="glass-card p-4 rounded-2xl text-left">
          <div className="flex items-center justify-between mb-1">
            <div className="flex items-center gap-1.5">
              <span className="text-xs text-slate-400 font-medium">Espacio Ocupado</span>
              <InfoTooltip title="Espacio Ocupado" text="Capacidad acumulada en GiB consumida por todas las copias en el almacenamiento NVMe." position="top" />
            </div>
            <div className="w-7 h-7 rounded-xl bg-purple-500/15 text-purple-400 flex items-center justify-center">
              <HardDrive size={14} />
            </div>
          </div>
          <div className="flex items-baseline gap-2">
            <span className="text-2xl font-bold font-mono text-purple-300 tabular-nums">
              {totalBackupGib}
            </span>
            <span className="text-[11px] font-mono text-purple-400">GiB en disco</span>
          </div>
        </div>

        <div className="glass-card p-4 rounded-2xl text-left">
          <div className="flex items-center justify-between mb-1">
            <div className="flex items-center gap-1.5">
              <span className="text-xs text-slate-400 font-medium">Última Copia</span>
              <InfoTooltip title="Última Copia" text="Fecha y hora de la más reciente copia de seguridad generada con éxito." position="top" />
            </div>
            <div className="w-7 h-7 rounded-xl bg-emerald-500/15 text-emerald-400 flex items-center justify-center">
              <Clock size={14} />
            </div>
          </div>
          <span className="text-sm font-bold text-slate-200 block truncate">
            {formatRelativeTime(latestBackupDate)}
          </span>
          <span className="text-[10px] text-slate-500 font-mono block mt-0.5">
            {latestBackupDate ? latestBackupDate.toLocaleDateString() : "Sin actividad"}
          </span>
        </div>

        <div className="glass-card p-4 rounded-2xl text-left">
          <div className="flex items-center justify-between mb-1">
            <div className="flex items-center gap-1.5">
              <span className="text-xs text-slate-400 font-medium">Integridad SHA-256</span>
              <InfoTooltip title="Verificación Criptográfica" text="Comprobación de hash para asegurar que ninguna copia ha sufrido corrupción de bits." position="top" />
            </div>
            <div className="w-7 h-7 rounded-xl bg-emerald-500/15 text-emerald-400 flex items-center justify-center">
              <ShieldCheck size={14} />
            </div>
          </div>
          <div className="flex items-baseline gap-2">
            <span className="text-2xl font-bold font-mono text-emerald-400 tabular-nums">
              {verifiedCount}
            </span>
            <span className="text-[11px] text-slate-400">
              {failedCount > 0 ? `${failedCount} con error` : "100% verificados"}
            </span>
          </div>
        </div>
      </div>

      <div className="glass-card p-4 rounded-2xl flex flex-col md:flex-row items-stretch md:items-center justify-between gap-4">
        <div className="relative flex-1">
          <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-500 pointer-events-none" size={15} />
          <input
            ref={searchInputRef}
            type="text"
            placeholder="Buscar por nombre, ID de instancia, hash SHA-256 o ruta... ('/' para enfocar)"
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
              Todos ({backups.length})
            </button>
            <button
              onClick={() => setStatusFilter("completed")}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                statusFilter === "completed"
                  ? "bg-emerald-600/30 text-emerald-300 border border-emerald-500/30"
                  : "text-slate-400 hover:text-slate-200"
              }`}
            >
              Verificados ({verifiedCount})
            </button>
            {pendingCount > 0 && (
              <button
                onClick={() => setStatusFilter("pending")}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                  statusFilter === "pending"
                    ? "bg-amber-600/30 text-amber-300 border border-amber-500/30"
                    : "text-slate-400 hover:text-slate-200"
                }`}
              >
                En Proceso ({pendingCount})
              </button>
            )}
          </div>

          {instances.length > 0 && (
            <CustomSelect
              value={selectedInstanceFilter}
              onChange={(val) => setSelectedInstanceFilter(val)}
              icon={Server}
              options={[
                { value: "all", label: "Todas las instancias" },
                ...instances.map(inst => ({
                  value: inst.id.toString(),
                  label: `${inst.name} (#${inst.id})`
                }))
              ]}
            />
          )}

          <div className="flex items-center gap-1.5">
            <CustomSelect
              prefix="Orden:"
              value={sortBy}
              onChange={(val) => setSortBy(val as any)}
              options={[
                { value: "created_at", label: "Fecha" },
                { value: "name", label: "Nombre" },
                { value: "size_bytes", label: "Tamaño" },
                { value: "instance_id", label: "Instancia" },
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
      ) : backups.length === 0 ? (
        <div className="glass-card rounded-3xl p-10 sm:p-14 text-center relative overflow-hidden border border-dashed border-white/15">
          <div className="w-20 h-20 mx-auto rounded-3xl bg-indigo-500/10 border border-indigo-500/20 flex items-center justify-center text-indigo-400 mb-6 shadow-xl shadow-indigo-500/10 animate-float-slow">
            <Archive size={38} />
          </div>

          <div className="max-w-md mx-auto mb-8">
            <h3 className="text-xl font-bold text-slate-100 tracking-tight">
              Aún no tienes copias de seguridad registradas
            </h3>
            <p className="text-xs sm:text-sm text-slate-400 mt-2 leading-relaxed">
              Las copias de seguridad son archivos standalone <span className="font-mono text-indigo-300">qcow2</span> independientes del disco en vivo, verificadas por SHA-256 para garantizar que no estén corruptas.
            </p>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-3 mb-10">
            <button
              onClick={() => {
                if (instances.length > 0 && !targetInstanceId) {
                  setTargetInstanceId(instances[0].id)
                }
                setCreateModalOpen(true)
              }}
              className="btn-shine-sweep px-6 py-3 bg-gradient-to-r from-indigo-600 to-purple-600 hover:from-indigo-500 hover:to-purple-500 text-white rounded-2xl text-xs font-bold transition-all shadow-xl shadow-indigo-600/30 hover:scale-105 active:scale-95 flex items-center gap-2 border border-white/20"
            >
              <PlusCircle size={16} />
              <span>Crear tu Primer Backup</span>
            </button>

            {onNavigateTab && (
              <button
                onClick={() => onNavigateTab("instances")}
                className="px-5 py-3 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-2xl text-xs font-semibold transition-colors flex items-center gap-2"
              >
                <span>Ir a Mis Instancias</span>
                <ArrowUpRight size={14} />
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 max-w-3xl mx-auto pt-8 border-t border-white/[0.08] text-left">
            <div className="p-4 rounded-2xl bg-slate-950/60 border border-white/[0.06]">
              <div className="w-8 h-8 rounded-xl bg-purple-500/15 text-purple-400 flex items-center justify-center text-xs font-bold mb-2">
                1
              </div>
              <h4 className="text-xs font-bold text-slate-200">Elige la Instancia</h4>
              <p className="text-[11px] text-slate-400 mt-1">
                Selecciona cualquier máquina virtual para congelar su estado.
              </p>
            </div>

            <div className="p-4 rounded-2xl bg-slate-950/60 border border-white/[0.06]">
              <div className="w-8 h-8 rounded-xl bg-indigo-500/15 text-indigo-400 flex items-center justify-center text-xs font-bold mb-2">
                2
              </div>
              <h4 className="text-xs font-bold text-slate-200">Clonación qcow2</h4>
              <p className="text-[11px] text-slate-400 mt-1">
                Copia exacta de los sectores de disco con compresión COW.
              </p>
            </div>

            <div className="p-4 rounded-2xl bg-slate-950/60 border border-white/[0.06]">
              <div className="w-8 h-8 rounded-xl bg-emerald-500/15 text-emerald-400 flex items-center justify-center text-xs font-bold mb-2">
                3
              </div>
              <h4 className="text-xs font-bold text-slate-200">Verificación SHA-256</h4>
              <p className="text-[11px] text-slate-400 mt-1">
                Comprobación criptográfica que avala la integridad sin corrupción.
              </p>
            </div>
          </div>
        </div>
      ) : filteredBackups.length === 0 ? (
        <div className="glass-card rounded-3xl p-10 text-center text-xs text-slate-400 space-y-3">
          <div className="w-12 h-12 mx-auto rounded-2xl bg-slate-800 text-slate-400 flex items-center justify-center">
            <Search size={22} />
          </div>
          <p className="text-sm font-semibold text-slate-200">
            No se encontraron copias de seguridad con los filtros actuales
          </p>
          <button
            onClick={() => {
              setSearch("")
              setStatusFilter("all")
              setSelectedInstanceFilter("all")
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
                      <span>Copia de Seguridad / Instancia</span>
                      {sortBy === "name" ? (
                        sortOrder === "asc" ? <ArrowUp size={12} className="text-indigo-400" /> : <ArrowDown size={12} className="text-indigo-400" />
                      ) : (
                        <ArrowUpDown size={12} className="text-slate-600" />
                      )}
                    </div>
                  </th>
                  <th className="py-3.5 px-4 w-[20%]">
                    <span>Integridad SHA-256</span>
                  </th>
                  <th
                    onClick={() => toggleSort("size_bytes")}
                    className="py-3.5 px-4 cursor-pointer hover:text-slate-200 transition-colors w-[14%]"
                  >
                    <div className="flex items-center gap-1.5">
                      <span>Tamaño</span>
                      {sortBy === "size_bytes" ? (
                        sortOrder === "asc" ? <ArrowUp size={12} className="text-indigo-400" /> : <ArrowDown size={12} className="text-indigo-400" />
                      ) : (
                        <ArrowUpDown size={12} className="text-slate-600" />
                      )}
                    </div>
                  </th>
                  <th className="py-3.5 px-4 w-[14%]">
                    <span>Estado</span>
                  </th>
                  <th
                    onClick={() => toggleSort("created_at")}
                    className="py-3.5 px-4 cursor-pointer hover:text-slate-200 transition-colors w-[12%]"
                  >
                    <div className="flex items-center gap-1.5">
                      <span>Fecha</span>
                      {sortBy === "created_at" ? (
                        sortOrder === "asc" ? <ArrowUp size={12} className="text-indigo-400" /> : <ArrowDown size={12} className="text-indigo-400" />
                      ) : (
                        <ArrowUpDown size={12} className="text-slate-600" />
                      )}
                    </div>
                  </th>
                  <th className="py-3.5 px-4 text-right w-[12%]">
                    <span>Acciones</span>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.06] text-slate-300">
                {filteredBackups.map((b) => {
                  const inst = instanceMap.get(b.instance_id)
                  const isExpanded = expandedBackupId === b.id
                  const sizeGib = (b.size_bytes / (1024 ** 3)).toFixed(2)
                  const sha = b.checksum_sha256 || b.checksum || ""

                  return (
                    <React.Fragment key={b.id}>
                      <tr className="hover:bg-slate-900/50 transition-colors group">
                        <td className="py-3.5 px-4">
                          <div className="flex items-center gap-3">
                            <div className="w-9 h-9 rounded-2xl bg-indigo-500/10 border border-indigo-500/20 text-indigo-400 flex items-center justify-center font-bold flex-shrink-0 group-hover:scale-105 transition-transform">
                              <Archive size={17} />
                            </div>
                            <div className="min-w-0">
                              <span className="font-bold text-slate-100 text-sm truncate block">
                                {b.name}
                              </span>
                              <div className="flex items-center gap-2 mt-0.5">
                                {inst ? (
                                  <button
                                    onClick={() => onSelectInstance ? onSelectInstance(inst.id) : null}
                                    className="text-[11px] text-indigo-400 hover:text-indigo-300 font-medium flex items-center gap-1 transition-colors"
                                    title="Ver instancia de origen"
                                  >
                                    <Server size={11} />
                                    <span>{inst.name}</span>
                                  </button>
                                ) : (
                                  <span className="text-[11px] text-slate-500 font-mono">
                                    Instancia #{b.instance_id}
                                  </span>
                                )}
                                <span className="text-slate-600">·</span>
                                <span className="px-1.5 py-0.2 rounded text-[10px] font-mono bg-slate-900 text-slate-400 border border-white/[0.06]">
                                  qcow2
                                </span>
                              </div>
                            </div>
                          </div>
                        </td>

                        <td className="py-3.5 px-4">
                          {sha ? (
                            <div className="flex items-center gap-2">
                              <span
                                className="font-mono text-xs text-emerald-400 bg-emerald-500/10 px-2 py-0.5 rounded-lg border border-emerald-500/20 truncate max-w-[140px]"
                                title={`Checksum SHA-256 completo:\n${sha}`}
                              >
                                {sha.substring(0, 16)}...
                              </span>
                              <button
                                onClick={() => handleCopy(sha, `sha-${b.id}`, "Hash SHA-256 copiado")}
                                className="p-1 hover:text-white text-slate-400 transition-colors"
                                title="Copiar hash completo"
                              >
                                {copiedId === `sha-${b.id}` ? <Check size={13} className="text-emerald-400" /> : <Copy size={13} />}
                              </button>
                            </div>
                          ) : (
                            <span className="text-slate-500 text-xs italic">
                              Pendiente de verificación
                            </span>
                          )}
                        </td>

                        <td className="py-3.5 px-4">
                          <span className="font-mono text-xs font-bold text-slate-200 tabular-nums">
                            {sizeGib} GiB
                          </span>
                        </td>

                        <td className="py-3.5 px-4">
                          <span
                            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold ${
                              b.status === "completed"
                                ? "bg-emerald-500/15 text-emerald-300 border border-emerald-500/30"
                                : b.status === "pending"
                                ? "bg-amber-500/15 text-amber-300 border border-amber-500/30"
                                : "bg-red-500/15 text-red-300 border border-red-500/30"
                            }`}
                          >
                            <span
                              className={`w-1.5 h-1.5 rounded-full ${
                                b.status === "completed"
                                  ? "bg-emerald-400 shadow-sm shadow-emerald-400/80"
                                  : b.status === "pending"
                                  ? "bg-amber-400 animate-pulse"
                                  : "bg-red-500"
                              }`}
                            />
                            <span className="capitalize">{b.status === "completed" ? "Verificado" : b.status}</span>
                          </span>
                        </td>

                        <td className="py-3.5 px-4">
                          <span
                            className="text-xs text-slate-400"
                            title={new Date(b.created_at).toLocaleString()}
                          >
                            {formatRelativeTime(new Date(b.created_at))}
                          </span>
                        </td>

                        <td className="py-3.5 px-4 text-right">
                          <div className="flex items-center justify-end gap-1.5">
                            <button
                              onClick={() => setRestoreModalBackup(b)}
                              className="px-3 py-1.5 bg-indigo-600/20 hover:bg-indigo-600/30 text-indigo-300 border border-indigo-500/30 rounded-xl text-xs font-semibold transition-all flex items-center gap-1.5 active:scale-95"
                              title="Restaurar este backup como nueva instancia"
                            >
                              <RotateCcw size={12} className="text-indigo-400" />
                              <span>Restaurar</span>
                            </button>

                            <button
                              onClick={() => setDeleteModalBackup(b)}
                              className="p-1.5 text-slate-400 hover:text-red-400 hover:bg-red-500/10 rounded-xl transition-colors"
                              title="Eliminar este backup"
                            >
                              <Trash2 size={14} />
                            </button>

                            <button
                              onClick={() => setExpandedBackupId(isExpanded ? null : b.id)}
                              className="p-1.5 text-slate-500 hover:text-slate-300 transition-colors"
                              title={isExpanded ? "Ocultar detalles" : "Ver detalles"}
                            >
                              {isExpanded ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
                            </button>
                          </div>
                        </td>
                      </tr>

                      {isExpanded && (
                        <tr className="bg-slate-950/70 border-b border-white/[0.06] animate-in fade-in duration-200">
                          <td colSpan={6} className="p-4 sm:p-5">
                            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
                              <div className="p-3.5 rounded-2xl bg-slate-900/60 border border-white/[0.08]">
                                <span className="text-slate-400 block mb-1 font-medium">Ubicación del Archivo qcow2:</span>
                                <p className="font-mono text-[11px] text-slate-300 break-all bg-slate-950 p-2 rounded-xl border border-slate-800">
                                  {b.backup_path || "Ruta gestionada por el hipervisor KVM"}
                                </p>
                              </div>

                              <div className="p-3.5 rounded-2xl bg-slate-900/60 border border-white/[0.08]">
                                <span className="text-slate-400 block mb-1 font-medium">Hash Criptográfico SHA-256:</span>
                                <div className="font-mono text-[11px] text-emerald-400 break-all bg-slate-950 p-2 rounded-xl border border-slate-800 flex items-center justify-between">
                                  <span className="truncate mr-2">{sha || "No calculado"}</span>
                                  {sha && (
                                    <button
                                      onClick={() => handleCopy(sha, `sha-full-${b.id}`, "Hash completo copiado")}
                                      className="text-slate-400 hover:text-white flex-shrink-0"
                                    >
                                      {copiedId === `sha-full-${b.id}` ? <Check size={14} className="text-emerald-400" /> : <Copy size={14} />}
                                    </button>
                                  )}
                                </div>
                              </div>

                              <div className="p-3.5 rounded-2xl bg-slate-900/60 border border-white/[0.08] flex items-center justify-between">
                                <div>
                                  <span className="text-slate-400 block mb-0.5 font-medium">Instancia Asociada:</span>
                                  <span className="text-slate-200 font-bold">
                                    {inst ? inst.name : `Instancia #${b.instance_id}`}
                                  </span>
                                  <span className="text-slate-500 text-[10px] block mt-0.5">
                                    Creado el {new Date(b.created_at).toLocaleString()}
                                  </span>
                                </div>
                                <button
                                  onClick={() => setRestoreModalBackup(b)}
                                  className="px-3.5 py-1.5 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl text-xs font-semibold transition-colors flex items-center gap-1.5 shadow-md shadow-indigo-600/20"
                                >
                                  <RotateCcw size={13} />
                                  <span>Restaurar Ahora</span>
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
          {filteredBackups.map((b) => {
            const inst = instanceMap.get(b.instance_id)
            const sizeGib = (b.size_bytes / (1024 ** 3)).toFixed(2)
            const sha = b.checksum_sha256 || b.checksum || ""

            return (
              <div
                key={b.id}
                className="glass-card rounded-3xl p-6 flex flex-col justify-between transition-all duration-300 group hover:-translate-y-1"
              >
                <div>
                  <div className="flex items-center justify-between mb-4">
                    <div className="flex items-center gap-2.5">
                      <div className="w-8 h-8 rounded-xl bg-indigo-500/15 text-indigo-400 flex items-center justify-center font-bold text-xs">
                        <Archive size={16} />
                      </div>
                      <h3 className="font-bold text-slate-100 text-base group-hover:text-indigo-300 transition-colors truncate max-w-[170px]">
                        {b.name}
                      </h3>
                    </div>
                    <span
                      className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold ${
                        b.status === "completed"
                          ? "bg-emerald-500/15 text-emerald-300 border border-emerald-500/30"
                          : "bg-slate-800 text-slate-400 border border-slate-700"
                      }`}
                    >
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                      <span>{b.status === "completed" ? "Verificado" : b.status}</span>
                    </span>
                  </div>

                  <div className="space-y-2.5 py-3.5 border-y border-white/[0.08] text-xs">
                    <div className="flex justify-between items-center text-slate-400">
                      <span>Instancia Origen:</span>
                      <span className="font-semibold text-slate-200 truncate max-w-[150px]">
                        {inst ? inst.name : `#${b.instance_id}`}
                      </span>
                    </div>

                    <div className="flex justify-between items-center text-slate-400">
                      <span>Tamaño en Disco:</span>
                      <span className="font-mono text-slate-200 font-bold tabular-nums">
                        {sizeGib} GiB
                      </span>
                    </div>

                    <div className="flex justify-between items-center text-slate-400">
                      <span>Fecha:</span>
                      <span className="font-mono text-slate-300">
                        {formatRelativeTime(new Date(b.created_at))}
                      </span>
                    </div>
                  </div>

                  {sha && (
                    <div className="mt-3.5">
                      <div className="p-2 bg-slate-950/80 border border-white/[0.08] rounded-2xl flex items-center justify-between text-xs font-mono">
                        <span className="text-emerald-400 truncate max-w-[210px] text-[11px]">
                          {sha.substring(0, 24)}...
                        </span>
                        <button
                          onClick={() => handleCopy(sha, `sha-grid-${b.id}`, "Hash SHA-256 copiado")}
                          className="p-1 hover:text-white text-slate-400 transition-colors"
                          title="Copiar hash SHA-256"
                        >
                          {copiedId === `sha-grid-${b.id}` ? <Check size={14} className="text-emerald-400" /> : <Copy size={14} />}
                        </button>
                      </div>
                    </div>
                  )}
                </div>

                <div className="mt-6 pt-4 border-t border-white/[0.08] flex items-center justify-between gap-2">
                  <button
                    onClick={() => setRestoreModalBackup(b)}
                    className="px-4 py-2 bg-indigo-600/20 hover:bg-indigo-600/30 text-indigo-300 border border-indigo-500/30 rounded-2xl text-xs font-semibold transition-all flex items-center gap-1.5"
                  >
                    <RotateCcw size={13} className="text-indigo-400" />
                    <span>Restaurar</span>
                  </button>

                  <button
                    onClick={() => setDeleteModalBackup(b)}
                    className="p-2 text-slate-400 hover:text-red-400 hover:bg-red-500/10 rounded-2xl transition-colors border border-white/[0.08]"
                    title="Eliminar backup"
                  >
                    <Trash2 size={15} />
                  </button>
                </div>
              </div>
            )
          })}
          </div>
        )}

      {createModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/75 backdrop-blur-md animate-in fade-in duration-200"
          onClick={() => setCreateModalOpen(false)}
        >
          <div
            className="w-full max-w-md glass-card rounded-3xl p-6 sm:p-7 shadow-2xl border border-white/[0.12] space-y-5 animate-in zoom-in-95 duration-150"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-3 border-b border-white/[0.08]">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-2xl bg-indigo-500/15 border border-indigo-500/30 text-indigo-400 flex items-center justify-center">
                  <Archive size={20} />
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-100">Crear Nueva Copia</h3>
                  <p className="text-xs text-slate-400">Snapshot qcow2 con hash SHA-256</p>
                </div>
              </div>
              <button
                onClick={() => setCreateModalOpen(false)}
                className="p-1.5 text-slate-400 hover:text-white rounded-xl hover:bg-slate-800 transition-colors"
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleCreateBackupSubmit} className="space-y-4">
              <div>
                <label className="text-xs font-bold text-slate-200 block mb-2">
                  Selecciona la Máquina Virtual a Respaldar
                </label>
                {instances.length === 0 ? (
                  <div className="p-3 rounded-2xl bg-amber-500/10 border border-amber-500/30 text-amber-300 text-xs">
                    No tienes instancias creadas para respaldar.
                  </div>
                ) : (
                  <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
                    {instances.map(inst => {
                      const isSelected = targetInstanceId === inst.id
                      return (
                        <div
                          key={inst.id}
                          onClick={() => setTargetInstanceId(inst.id)}
                          className={`p-3 rounded-2xl border cursor-pointer transition-all flex items-center justify-between ${
                            isSelected
                              ? "bg-indigo-600/15 border-indigo-500 text-white shadow-md shadow-indigo-500/10"
                              : "bg-slate-950/60 border-white/[0.08] hover:border-white/20 text-slate-300"
                          }`}
                        >
                          <div className="flex items-center gap-2.5">
                            <Server size={16} className={isSelected ? "text-indigo-400" : "text-slate-500"} />
                            <div>
                              <span className="font-bold text-xs block">{inst.name}</span>
                              <span className="text-[10px] text-slate-400 font-mono">
                                {inst.vcpu} vCPU · {(inst.memory_bytes / 1024 ** 3).toFixed(1)} GiB RAM · {Math.round(inst.disk_bytes / 1024 ** 3)} GiB Disco
                              </span>
                            </div>
                          </div>
                          <div className={`w-4 h-4 rounded-full border flex items-center justify-center ${
                            isSelected ? "border-indigo-500 bg-indigo-600 text-white" : "border-slate-700 bg-slate-900"
                          }`}>
                            {isSelected && <Check size={10} />}
                          </div>
                        </div>
                      )
                    })}
                  </div>
                )}
              </div>

              <div className="p-3.5 rounded-2xl bg-indigo-500/10 border border-indigo-500/20 text-xs text-slate-300 space-y-1">
                <span className="font-semibold text-indigo-200 flex items-center gap-1.5">
                  <ShieldCheck size={14} className="text-indigo-400" />
                  Garantía de copia:
                </span>
                <p className="text-[11px] text-slate-400 leading-relaxed">
                  El hipervisor generará una réplica qcow2 independiente y calculará el checksum SHA-256 automáticamente al finalizar.
                </p>
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-white/[0.08]">
                <button
                  type="button"
                  onClick={() => setCreateModalOpen(false)}
                  className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-xl text-xs font-semibold"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={creatingBackup || !targetInstanceId}
                  className="px-5 py-2 bg-gradient-to-r from-indigo-600 to-purple-600 hover:from-indigo-500 hover:to-purple-500 text-white rounded-xl text-xs font-bold shadow-md shadow-indigo-600/30 disabled:opacity-50"
                >
                  {creatingBackup ? "Iniciando..." : "Crear Copia Ahora"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {restoreModalBackup && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/75 backdrop-blur-md animate-in fade-in duration-200"
          onClick={() => setRestoreModalBackup(null)}
        >
          <div
            className="w-full max-w-md glass-card rounded-3xl p-6 sm:p-7 shadow-2xl border border-white/[0.12] space-y-4 animate-in zoom-in-95 duration-150"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-2xl bg-indigo-500/15 border border-indigo-500/30 text-indigo-400 flex items-center justify-center flex-shrink-0">
                <RotateCcw size={20} />
              </div>
              <div>
                <h3 className="text-base font-bold text-slate-100">Restaurar Copia de Seguridad</h3>
                <p className="text-xs text-slate-400">{restoreModalBackup.name}</p>
              </div>
            </div>

            <p className="text-xs text-slate-300 leading-relaxed">
              Esta acción desplegará una <strong className="text-indigo-300">nueva instancia virtual</strong> en el hipervisor a partir de este archivo <span className="font-mono">qcow2</span>. Los datos de la máquina original se mantendrán intactos.
            </p>

            <div className="p-3 bg-slate-950/80 rounded-2xl border border-white/[0.08] text-xs font-mono space-y-1">
              <div className="flex justify-between text-slate-400">
                <span>Tamaño de la imagen:</span>
                <span className="text-slate-200 font-bold">{(restoreModalBackup.size_bytes / (1024 ** 3)).toFixed(2)} GiB</span>
              </div>
              <div className="flex justify-between text-slate-400">
                <span>Integridad:</span>
                <span className="text-emerald-400 font-bold">SHA-256 Verificado</span>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-3 border-t border-white/[0.08]">
              <button
                type="button"
                onClick={() => setRestoreModalBackup(null)}
                className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-xl text-xs font-semibold"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={restoringBackup}
                onClick={handleRestoreConfirm}
                className="px-5 py-2 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl text-xs font-bold shadow-md shadow-indigo-600/30 disabled:opacity-50"
              >
                {restoringBackup ? "Restaurando..." : "Confirmar Restauración"}
              </button>
            </div>
          </div>
        </div>
      )}

      {deleteModalBackup && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/75 backdrop-blur-md animate-in fade-in duration-200"
          onClick={() => setDeleteModalBackup(null)}
        >
          <div
            className="w-full max-w-md glass-card rounded-3xl p-6 shadow-2xl border border-white/[0.12] space-y-4 animate-in zoom-in-95 duration-150"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-2xl bg-red-500/15 border border-red-500/30 text-red-400 flex items-center justify-center flex-shrink-0">
                <Trash2 size={20} />
              </div>
              <div>
                <h3 className="text-sm font-bold text-slate-100">¿Eliminar copia de seguridad?</h3>
                <p className="text-xs text-slate-400 font-mono">{deleteModalBackup.name}</p>
              </div>
            </div>

            <p className="text-xs text-slate-300 leading-relaxed">
              El archivo de respaldo qcow2 será eliminado permanentemente del disco del hipervisor. Esta acción liberará {(deleteModalBackup.size_bytes / (1024 ** 3)).toFixed(2)} GiB pero es irreversible.
            </p>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-white/[0.08]">
              <button
                type="button"
                onClick={() => setDeleteModalBackup(null)}
                className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-xl text-xs font-semibold"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={deletingBackup}
                onClick={handleDeleteConfirm}
                className="px-4 py-2 bg-red-600 hover:bg-red-500 text-white rounded-xl text-xs font-semibold shadow-md shadow-red-600/30 disabled:opacity-50"
              >
                {deletingBackup ? "Eliminando..." : "Eliminar Definitivamente"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}