import React, { useState, useEffect, useMemo, useRef, useCallback } from "react"
import { api, NodeDiagnostics } from "../lib/api"
import {
  Activity, Cpu, HardDrive, MemoryStick, ShieldCheck,
  RefreshCw, CheckCircle2, AlertTriangle, PlayCircle, Globe,
  AlertCircle, Wrench, XCircle, ChevronRight, ChevronDown, ChevronUp,
  Copy, Check, Server, Zap, Shield, Database,
  RotateCcw, FileText, Download, Plus, X
} from "lucide-react"
import { InfoTooltip } from "../components/InfoTooltip"

interface ToastMsg { id: string; text: string; type: "success" | "info" | "warning" | "error" }
interface Props {
  onNavigateTab?: (tab: string) => void
}

function fmtGiB(bytes: number): string {
  return (bytes / 1024 ** 3).toFixed(1)
}

function freePercent(disk: any): number {
  if (!disk || !disk.total_bytes || disk.total_bytes === 0) return 0
  return (disk.free_bytes / disk.total_bytes) * 100
}

function diskSeverity(freeP: number): "ok" | "warn" | "critical" {
  if (freeP < 10) return "critical"
  if (freeP < 15) return "warn"
  return "ok"
}

function tunnelModeLabel(mode: string): { label: string; cls: string; desc: string } {
  if (mode === "direct_lan" || mode === "direct") return { label: "Red local directa", cls: "bg-blue-500/15 text-blue-300 border-blue-500/30", desc: "El servicio es accesible directamente en la red local. Sin túnel público activo." }
  if (mode === "cloudflare" || mode === "tunnel") return { label: "Túnel activo", cls: "bg-emerald-500/15 text-emerald-300 border-emerald-500/30", desc: "El tráfico se enruta a través de Cloudflare con HTTPS automático." }
  return { label: mode || "Desconocido", cls: "bg-slate-700/50 text-slate-400 border-slate-700", desc: "Modo de conectividad no reconocido." }
}

function tunnelStatusLabel(status: string): { label: string; cls: string; desc: string } {
  if (status === "local_only") return { label: "Solo red local", cls: "bg-blue-500/15 text-blue-300 border-blue-500/30", desc: "El servicio responde únicamente desde la red local. No hay exposición pública activa." }
  if (status === "active" || status === "connected") return { label: "Conectado", cls: "bg-emerald-500/15 text-emerald-300 border-emerald-500/30", desc: "Túnel activo y enrutando tráfico correctamente." }
  if (status === "error" || status === "failed") return { label: "Error de conexión", cls: "bg-red-500/15 text-red-300 border-red-500/30", desc: "El túnel no pudo establecerse. Verifica la configuración." }
  return { label: status || "Desconocido", cls: "bg-slate-700/50 text-slate-400 border-slate-700", desc: "Estado no reconocido." }
}

function checkIcon(id: string) {
  if (id === "kvm" || id === "kvm_device") return ShieldCheck
  if (id === "qemu" || id === "qemu_system") return Cpu
  if (id === "qemu_img") return Database
  if (id === "cloud_init") return Zap
  if (id === "storage" || id === "directories") return HardDrive
  return Activity
}

export const NodeHealth: React.FC<Props> = ({ onNavigateTab }) => {
  const [nodes, setNodes] = useState<any[]>([])
  const [inventory, setInventory] = useState<any | null>(null)
  const [diagnostics, setDiagnostics] = useState<NodeDiagnostics | null>(null)
  const [tunnels, setTunnels] = useState<any | null>(null)
  const [loading, setLoading] = useState(true)
  const [syncing, setSyncing] = useState(false)
  const [justSynced, setJustSynced] = useState(false)
  const [testingVm, setTestingVm] = useState(false)
  const [testResult, setTestResult] = useState<any | null>(null)
  const [testError, setTestError] = useState<string | null>(null)
  const [showTestModal, setShowTestModal] = useState(false)
  const [secondsAgo, setSecondsAgo] = useState(0)
  const [lastUpdated, setLastUpdated] = useState<Date>(new Date())
  const [toasts, setToasts] = useState<ToastMsg[]>([])
  const [expandedCheck, setExpandedCheck] = useState<string | null>(null)
  const [copiedKey, setCopiedKey] = useState<string | null>(null)
  const [checkFilter, setCheckFilter] = useState("all")
  const [reportCopied, setReportCopied] = useState(false)
  const [networkError, setNetworkError] = useState<string | null>(null)

  const addToast = useCallback((text: string, type: ToastMsg["type"] = "info") => {
    const id = Math.random().toString(36).slice(2, 9)
    setToasts(p => [...p, { id, text, type }])
    setTimeout(() => setToasts(p => p.filter(t => t.id !== id)), 3500)
  }, [])

  const fetchData = async (manual = false) => {
    if (!manual) setLoading(true)
    setNetworkError(null)
    try {
      const [nList, tList] = await Promise.all([api.nodes.list(), api.admin.tunnels().catch(() => null)])
      setNodes(nList)
      setTunnels(tList)
      if (nList.length > 0) {
        const [syncRes, diagRes] = await Promise.all([api.nodes.sync(nList[0].id), api.nodes.diagnostics(nList[0].id)])
        setInventory(syncRes.inventory)
        setDiagnostics(diagRes)
      }
      setLastUpdated(new Date())
      setSecondsAgo(0)
    } catch (err: any) {
      setNetworkError(err.message || "No se pudo conectar con el nodo")
      if (manual) addToast("Error al actualizar los datos del nodo", "error")
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { fetchData() }, [])

  useEffect(() => {
    const t = setInterval(() => setSecondsAgo(p => p + 1), 1000)
    return () => clearInterval(t)
  }, [lastUpdated])

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key === "r" && document.activeElement === document.body) { e.preventDefault(); fetchData(true) }
      if (e.key === "s" && document.activeElement === document.body) { e.preventDefault(); handleSync() }
      if (e.key === "Escape") { setShowTestModal(false) }
    }
    window.addEventListener("keydown", handler)
    return () => window.removeEventListener("keydown", handler)
  }, [nodes])

  const handleSync = async () => {
    if (nodes.length === 0) return
    setSyncing(true)
    try {
      const [syncRes, diagRes] = await Promise.all([api.nodes.sync(nodes[0].id), api.nodes.diagnostics(nodes[0].id)])
      setInventory(syncRes.inventory)
      setDiagnostics(diagRes)
      setLastUpdated(new Date())
      setSecondsAgo(0)
      setJustSynced(true)
      setTimeout(() => setJustSynced(false), 2000)
      addToast("Hardware sincronizado correctamente", "success")
    } catch (err: any) {
      addToast(err.message || "Error al sincronizar el hardware", "error")
    } finally {
      setSyncing(false)
    }
  }

  const handleTestVm = async () => {
    if (nodes.length === 0 || !kvmOk) return
    setTestingVm(true)
    setTestResult(null)
    setTestError(null)
    try {
      const res = await api.nodes.testVm(nodes[0].id)
      setTestResult(res)
      addToast("VM de prueba KVM ejecutada exitosamente", "success")
    } catch (err: any) {
      setTestError(err.message || "Error al ejecutar VM de prueba")
      addToast("Error en la VM de prueba KVM", "error")
    } finally {
      setTestingVm(false)
      setShowTestModal(false)
    }
  }

  const doCopy = (text: string, key: string, msg = "Copiado al portapapeles") => {
    navigator.clipboard.writeText(text)
    setCopiedKey(key)
    addToast(msg, "info")
    setTimeout(() => setCopiedKey(null), 2000)
  }

  const kvmOk = diagnostics?.hypervisor?.operational ?? false

  const globalStatus = useMemo(() => {
    if (!diagnostics) return { level: "unknown", label: "Sin datos", color: "slate" }
    const checks = diagnostics.checks || []
    const hasError = checks.some(c => c.status === "error") || !kvmOk
    const hasWarn = checks.some(c => c.status === "warning")
    const memUsage = inventory?.memory?.usage_percent ?? 0
    const anyDiskCritical = (inventory?.disks || []).some((d: any) => diskSeverity(freePercent(d)) === "critical")
    if (hasError || anyDiskCritical) return { level: "error", label: "Atención requerida", color: "red" }
    if (hasWarn || memUsage > 80) return { level: "warning", label: "Advertencia", color: "amber" }
    return { level: "ok", label: "Nodo saludable", color: "emerald" }
  }, [diagnostics, inventory, kvmOk])

  const checksOk = useMemo(() => (diagnostics?.checks || []).filter(c => c.status === "ok").length, [diagnostics])
  const checksTotal = useMemo(() => (diagnostics?.checks || []).length, [diagnostics])

  const filteredChecks = useMemo(() => {
    const checks = [...(diagnostics?.checks || [])].sort((a, b) => {
      const order = { error: 0, warning: 1, ok: 2 }
      return (order[a.status as keyof typeof order] ?? 3) - (order[b.status as keyof typeof order] ?? 3)
    })
    if (checkFilter === "all") return checks
    return checks.filter(c => c.status === checkFilter)
  }, [diagnostics, checkFilter])

  const problemChecks = useMemo(() => (diagnostics?.checks || []).filter(c => c.status !== "ok"), [diagnostics])

  const generateReport = () => {
    const lines = [
      `INFORME DE SALUD DEL NODO`,
      `Generado: ${new Date().toLocaleString("es-ES")}`,
      `Estado global: ${globalStatus.label}`,
      "",
      `DIAGNÓSTICO (${checksOk}/${checksTotal} OK)`,
      ...(diagnostics?.checks || []).map(c => `  [${c.status.toUpperCase()}] ${c.name}: ${c.message}`),
      "",
      `HARDWARE`,
      inventory?.cpu ? `  CPU: ${inventory.cpu.model} — ${inventory.cpu.physical_cores} físicos / ${inventory.cpu.logical_threads} hilos` : "  CPU: No disponible",
      inventory?.memory ? `  RAM: ${fmtGiB(inventory.memory.total_bytes)} GiB total — ${inventory.memory.usage_percent ?? "?"}% usado` : "  RAM: No disponible",
      `  KVM: ${kvmOk ? "Operativo" : "No operativo"}`,
      "",
      `ALMACENAMIENTO`,
      ...(inventory?.disks || []).map((d: any) => {
        const fp = freePercent(d)
        return `  ${d.path}: ${fmtGiB(d.free_bytes)} GiB libres / ${fmtGiB(d.total_bytes)} GiB total (${fp.toFixed(1)}% libre)`
      }),
    ]
    return lines.join("\n")
  }

  const handleCopyReport = () => {
    navigator.clipboard.writeText(generateReport())
    setReportCopied(true)
    addToast("Informe copiado al portapapeles", "success")
    setTimeout(() => setReportCopied(false), 2500)
  }

  const handleDownloadReport = () => {
    const blob = new Blob([generateReport()], { type: "text/plain" })
    const url = URL.createObjectURL(blob)
    const a = document.createElement("a")
    a.href = url
    a.download = `salud-nodo-${new Date().toISOString().slice(0, 10)}.txt`
    a.click()
    URL.revokeObjectURL(url)
    addToast("Informe descargado", "success")
  }

  const statusStyles: Record<string, { hero: string; badge: string; icon: string; HeroIcon: any }> = {
    ok: { hero: "from-emerald-500/10 to-transparent border-emerald-500/25", badge: "bg-emerald-500/15 text-emerald-300 border-emerald-500/30", icon: "text-emerald-400", HeroIcon: ShieldCheck },
    warning: { hero: "from-amber-500/10 to-transparent border-amber-500/25", badge: "bg-amber-500/15 text-amber-300 border-amber-500/30", icon: "text-amber-400", HeroIcon: AlertTriangle },
    error: { hero: "from-red-500/10 to-transparent border-red-500/25", badge: "bg-red-500/15 text-red-300 border-red-500/30", icon: "text-red-400", HeroIcon: XCircle },
    unknown: { hero: "from-slate-500/10 to-transparent border-slate-500/25", badge: "bg-slate-700/50 text-slate-400 border-slate-700", icon: "text-slate-400", HeroIcon: Activity },
  }
  const ss = statusStyles[globalStatus.level] || statusStyles.unknown

  if (loading) {
    return (
      <div className="space-y-6 animate-in fade-in duration-300 pb-16">
        <div className="h-8 w-64 rounded-2xl bg-white/5 animate-pulse" />
        <div className="h-40 rounded-3xl bg-white/[0.04] animate-pulse border border-white/[0.06]" />
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {[0,1,2,3].map(i => <div key={i} className="h-36 rounded-3xl bg-white/[0.04] animate-pulse border border-white/[0.06]" />)}
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {[0,1,2,3,4].map(i => <div key={i} className="h-24 rounded-2xl bg-white/[0.04] animate-pulse border border-white/[0.06]" />)}
        </div>
        <div className="h-48 rounded-3xl bg-white/[0.04] animate-pulse border border-white/[0.06]" />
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
        <div className="absolute top-0 right-0 w-80 h-80 bg-gradient-to-br from-indigo-500/10 via-blue-500/5 to-transparent rounded-full blur-3xl pointer-events-none" />
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-5 relative z-10">
          <div className="flex items-start gap-4">
            <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-indigo-500/25 to-blue-500/20 border border-indigo-500/30 text-indigo-400 flex items-center justify-center flex-shrink-0 shadow-lg shadow-indigo-500/10">
              <Activity size={22} />
            </div>
            <div>
              <div className="flex items-center gap-3 flex-wrap">
                <h1 className="text-2xl font-bold bg-gradient-to-r from-slate-100 to-slate-300 bg-clip-text text-transparent">
                  Salud y Diagnóstico del Anfitrión
                </h1>
                <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-500/10 border border-emerald-500/25 text-[11px] text-emerald-400 font-semibold">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                  EN VIVO · hace {secondsAgo}s
                </div>
              </div>
              <div className="flex items-center gap-2 mt-1.5">
                <p className="text-sm text-slate-400">Verifica que tu servidor esté listo para alojar máquinas virtuales</p>
                <InfoTooltip
                  title="Diagnóstico del Host KVM"
                  width={310}
                  content={
                    <div className="space-y-1.5 text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed">
                      <p className="font-semibold text-slate-800 dark:text-slate-100">Verificaciones automatizadas del sistema:</p>
                      <ul className="space-y-1 pl-1">
                        <li>• Presencia y accesibilidad de <code className="text-indigo-600 dark:text-violet-300 font-mono">/dev/kvm</code></li>
                        <li>• Binarios de virtualización QEMU y qemu-img</li>
                        <li>• Motor Cloud-Init para aprovisionamiento</li>
                        <li>• Permisos de lectura/escritura en discos NVMe</li>
                        <li>• Recursos de memoria RAM y pools de vCPU</li>
                      </ul>
                    </div>
                  }
                />
              </div>
            </div>
          </div>
          <div className="flex items-center gap-2 flex-wrap flex-shrink-0">
            <button
              onClick={handleCopyReport}
              className="flex items-center gap-2 px-3.5 py-2.5 rounded-2xl glass-card border border-white/[0.10] text-slate-400 hover:text-slate-200 hover:border-white/20 text-xs font-semibold transition-all active:scale-95"
              title="Copiar informe de diagnóstico"
            >
              {reportCopied ? <Check size={13} className="text-emerald-400" /> : <FileText size={13} />}
              <span className="hidden sm:inline">{reportCopied ? "Copiado" : "Informe"}</span>
            </button>
            <button
              onClick={handleDownloadReport}
              className="flex items-center gap-2 px-3.5 py-2.5 rounded-2xl glass-card border border-white/[0.10] text-slate-400 hover:text-slate-200 hover:border-white/20 text-xs font-semibold transition-all active:scale-95"
              title="Descargar informe .txt"
            >
              <Download size={13} />
              <span className="hidden sm:inline">.txt</span>
            </button>
            <button
              onClick={handleSync}
              disabled={syncing}
              title="Sincronizar hardware del nodo (S)"
              className="flex items-center gap-2 px-4 py-2.5 rounded-2xl glass-card border border-white/[0.10] text-slate-300 hover:text-white hover:border-white/20 text-xs font-semibold transition-all active:scale-95 disabled:opacity-50"
            >
              {justSynced ? <Check size={14} className="text-emerald-400" /> : <RotateCcw size={14} className={syncing ? "animate-spin" : ""} />}
              <span>{syncing ? "Sincronizando…" : justSynced ? "Sincronizado" : "Sincronizar"}</span>
            </button>
            <button
              onClick={() => setShowTestModal(true)}
              disabled={testingVm || !kvmOk}
              title={kvmOk ? "Ejecutar VM de prueba KVM" : "KVM no operativo — verifica las comprobaciones primero"}
              className="btn-shine-sweep flex items-center gap-2 px-4 py-2.5 rounded-2xl bg-gradient-to-r from-indigo-600 to-blue-600 hover:from-indigo-500 hover:to-blue-500 text-white text-xs font-bold shadow-lg shadow-indigo-600/30 hover:shadow-indigo-600/50 transition-all active:scale-95 disabled:opacity-40 disabled:cursor-not-allowed"
            >
              {testingVm ? <RefreshCw size={14} className="animate-spin" /> : <PlayCircle size={14} />}
              <span>{testingVm ? "Comprobando…" : "VM de Prueba KVM"}</span>
            </button>
          </div>
        </div>
      </div>

      {networkError && (
        <div className="glass-card rounded-3xl p-6 border border-red-500/25 bg-red-950/20">
          <div className="flex items-center gap-4">
            <div className="w-12 h-12 rounded-2xl bg-red-500/15 border border-red-500/30 flex items-center justify-center flex-shrink-0">
              <Server size={22} className="text-red-400" />
            </div>
            <div className="flex-1">
              <p className="text-sm font-bold text-red-300 mb-1">Sin conexión con el nodo</p>
              <p className="text-xs text-slate-400">{networkError}</p>
            </div>
            <button onClick={() => fetchData(true)} className="px-4 py-2 rounded-xl bg-red-500/15 border border-red-500/30 text-red-300 text-xs font-semibold hover:bg-red-500/25 transition-colors active:scale-95">
              <RefreshCw size={13} className="inline mr-1.5" />Reintentar
            </button>
          </div>
        </div>
      )}

      <div className={`glass-card rounded-3xl p-6 sm:p-7 border bg-gradient-to-br ${ss.hero} relative overflow-hidden`}>
        <div className="absolute top-0 right-0 w-72 h-72 opacity-30 pointer-events-none">
          <div className={`w-full h-full rounded-full blur-3xl ${globalStatus.level === "ok" ? "bg-emerald-500/20" : globalStatus.level === "warning" ? "bg-amber-500/20" : "bg-red-500/20"}`} />
        </div>
        <div className="flex flex-col sm:flex-row items-start sm:items-center gap-6 relative z-10">
          <div className={`w-16 h-16 rounded-2xl flex items-center justify-center flex-shrink-0 border ${globalStatus.level === "ok" ? "bg-emerald-500/15 border-emerald-500/30" : globalStatus.level === "warning" ? "bg-amber-500/15 border-amber-500/30" : "bg-red-500/15 border-red-500/30"} ${globalStatus.level === "error" ? "animate-pulse-glow" : ""}`}>
            <ss.HeroIcon size={30} className={ss.icon} />
          </div>
          <div className="flex-1">
            <div className="flex items-center gap-3 flex-wrap mb-2">
              <h2 className="text-xl font-bold text-slate-100">{globalStatus.label}</h2>
              <span className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold border ${ss.badge}`}>
                {checksOk} de {checksTotal} comprobaciones superadas
              </span>
            </div>
            <div className="flex items-center gap-4 flex-wrap text-xs text-slate-400">
              {inventory?.cpu && <span className="flex items-center gap-1"><Cpu size={11} />{inventory.cpu.physical_cores} núcleos</span>}
              {inventory?.memory && (
                <span className={`flex items-center gap-1 ${(inventory.memory.usage_percent ?? 0) > 80 ? "text-amber-400" : ""}`}>
                  <MemoryStick size={11} />{inventory.memory.usage_percent ?? "?"}% RAM
                </span>
              )}
              <span className={`flex items-center gap-1 ${kvmOk ? "text-emerald-400" : "text-red-400"}`}>
                <ShieldCheck size={11} />KVM {kvmOk ? "activo" : "inactivo"}
              </span>
            </div>
            {problemChecks.length > 0 && (
              <div className="mt-4 space-y-1.5">
                <p className="text-[11px] font-bold text-slate-400 uppercase tracking-wider mb-1">Requiere atención</p>
                {problemChecks.slice(0, 3).map(c => (
                  <button
                    key={c.id}
                    onClick={() => { setExpandedCheck(c.id); setCheckFilter("all") }}
                    className={`flex items-center gap-2 text-xs px-3 py-1.5 rounded-xl border transition-all hover:opacity-80 active:scale-95 ${c.status === "warning" ? "bg-amber-500/10 border-amber-500/20 text-amber-300" : "bg-red-500/10 border-red-500/20 text-red-300"}`}
                  >
                    {c.status === "warning" ? <AlertTriangle size={11} /> : <AlertCircle size={11} />}
                    {c.name}: {c.message}
                    <ChevronRight size={10} className="ml-auto" />
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {(testResult || testError) && (
        <div className={`glass-card rounded-2xl p-5 border flex items-start gap-4 ${testResult ? "border-emerald-500/30 bg-emerald-950/20" : "border-red-500/30 bg-red-950/20"}`}>
          <div className={`w-10 h-10 rounded-xl flex items-center justify-center flex-shrink-0 ${testResult ? "bg-emerald-500/15 border border-emerald-500/30" : "bg-red-500/15 border border-red-500/30"}`}>
            {testResult ? <CheckCircle2 size={20} className="text-emerald-400" /> : <XCircle size={20} className="text-red-400" />}
          </div>
          <div className="flex-1">
            {testResult ? (
              <>
                <p className="text-sm font-bold text-emerald-300 mb-0.5">VM de prueba KVM ejecutada correctamente</p>
                <p className="text-xs text-slate-400">El hipervisor <span className="font-mono text-slate-300">{testResult.hypervisor}</span> está 100% operativo.</p>
                <p className="text-[11px] text-slate-500 font-mono mt-1">ID de prueba: {testResult.test_instance_id}</p>
              </>
            ) : (
              <>
                <p className="text-sm font-bold text-red-300 mb-0.5">Error en la VM de prueba</p>
                <p className="text-xs text-slate-400 select-text">{testError}</p>
              </>
            )}
          </div>
          <button onClick={() => { setTestResult(null); setTestError(null) }} className="p-1.5 text-slate-500 hover:text-slate-300 rounded-lg hover:bg-white/5 transition-colors flex-shrink-0">
            <X size={14} />
          </button>
        </div>
      )}

      {diagnostics && diagnostics.checks && diagnostics.checks.length > 0 && (
        <div className="glass-card rounded-3xl p-5 sm:p-6">
          <div className="flex items-center justify-between mb-5">
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-xl bg-indigo-500/15 border border-indigo-500/30 text-indigo-400 flex items-center justify-center">
                <Activity size={17} />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="text-base font-bold text-slate-100">Diagnóstico del sistema</h2>
                  <InfoTooltip title="Comprobaciones de Salud" text="Estado de los servicios críticos, módulos del kernel y configuraciones necesarias para la ejecución segura de VPS." position="top" />
                </div>
                <p className="text-xs text-slate-500">{checksOk}/{checksTotal} comprobaciones superadas</p>
              </div>
            </div>
            <div className="flex gap-2 flex-wrap">
              {[
                { key: "all", label: "Todas" },
                { key: "ok", label: "OK" },
                { key: "warning", label: "Advertencias" },
                { key: "error", label: "Errores" },
              ].map(f => (
                <button key={f.key} onClick={() => setCheckFilter(f.key)} className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition-all ${checkFilter === f.key ? "bg-indigo-500/20 text-indigo-300 border-indigo-500/40" : "bg-slate-900/40 text-slate-400 border-white/[0.06] hover:border-white/10 hover:text-slate-300"}`}>
                  {f.label}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {filteredChecks.map(chk => {
              const CheckIcon = checkIcon(chk.id)
              const expanded = expandedCheck === chk.id
              const isOk = chk.status === "ok"
              const isWarn = chk.status === "warning"
              const isErr = chk.status === "error"
              const cardCls = isOk ? "border-white/[0.08] bg-slate-900/30" : isWarn ? "border-amber-500/25 bg-amber-950/15" : "border-red-500/25 bg-red-950/15"
              const iconCls = isOk ? "bg-emerald-500/15 border-emerald-500/30 text-emerald-400" : isWarn ? "bg-amber-500/15 border-amber-500/30 text-amber-400" : "bg-red-500/15 border-red-500/30 text-red-400"
              const badgeCls = isOk ? "bg-emerald-500/15 text-emerald-300 border-emerald-500/30" : isWarn ? "bg-amber-500/15 text-amber-300 border-amber-500/30" : "bg-red-500/15 text-red-300 border-red-500/30"
              const badgeLabel = isOk ? "OK" : isWarn ? "Advertencia" : "Error"

              return (
                <div key={chk.id} className={`rounded-2xl border transition-all duration-200 overflow-hidden ${cardCls}`}>
                  <button className="w-full text-left p-4 flex items-start gap-3" onClick={() => setExpandedCheck(expanded ? null : chk.id)} aria-expanded={expanded}>
                    <div className={`w-9 h-9 rounded-xl border flex items-center justify-center flex-shrink-0 ${iconCls} ${isErr ? "animate-pulse" : ""}`}>
                      <CheckIcon size={16} />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-2 mb-1">
                        <span className="text-sm font-bold text-slate-100 truncate">{chk.name}</span>
                        <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold border flex-shrink-0 ${badgeCls}`}>
                          {isOk ? <Check size={9} /> : isWarn ? <AlertTriangle size={9} /> : <AlertCircle size={9} />}
                          {badgeLabel}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-400 leading-relaxed line-clamp-2">{chk.message}</p>
                    </div>
                    <div className="flex-shrink-0 mt-1">
                      {expanded ? <ChevronUp size={14} className="text-slate-400" /> : <ChevronDown size={14} className="text-slate-400" />}
                    </div>
                  </button>
                  {expanded && (
                    <div className="px-4 pb-4 border-t border-white/[0.06] pt-3 animate-in slide-in-from-top-2 duration-200 space-y-3">
                      <p className="text-xs text-slate-300 leading-relaxed">{chk.message}</p>
                      {chk.fix_hint && !isOk && (
                        <div className="p-3 bg-slate-950/60 rounded-xl border border-white/[0.06]">
                          <div className="flex items-center gap-2 mb-1.5">
                            <Wrench size={12} className="text-indigo-400 flex-shrink-0" />
                            <span className="text-[11px] font-bold text-indigo-300">Cómo solucionarlo</span>
                          </div>
                          <p className="text-[11px] text-slate-400 leading-relaxed select-text font-mono">{chk.fix_hint}</p>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        </div>
      )}

      {inventory && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="glass-card rounded-3xl p-5 flex flex-col gap-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-indigo-500/15 border border-indigo-500/30 text-indigo-400 flex items-center justify-center flex-shrink-0">
                  <Cpu size={17} />
                </div>
                <span className="text-xs font-bold text-slate-300">Procesador</span>
              </div>
            </div>
            <div>
              <p className="text-sm font-bold text-slate-100 leading-snug select-text line-clamp-2" title={inventory.cpu?.model}>
                {inventory.cpu?.model || "Desconocido"}
              </p>
              {inventory.cpu && (
                <div className="mt-3 space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-slate-500">Núcleos físicos</span>
                    <span className="font-bold text-slate-200 tabular-nums">{inventory.cpu.physical_cores}</span>
                  </div>
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-slate-500">Hilos lógicos</span>
                    <span className="font-bold text-slate-200 tabular-nums">{inventory.cpu.logical_threads}</span>
                  </div>
                  {inventory.cpu.physical_cores && (
                    <div className="grid gap-0.5 mt-2" style={{ gridTemplateColumns: `repeat(${Math.min(inventory.cpu.physical_cores, 8)}, 1fr)` }}>
                      {Array.from({ length: inventory.cpu.physical_cores }).map((_, i) => (
                        <div key={i} title={`Núcleo ${i + 1}`} className="w-full aspect-square rounded-sm bg-indigo-500/30 border border-indigo-500/20" />
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>

          <div className="glass-card rounded-3xl p-5 flex flex-col gap-4">
            <div className="flex items-center gap-2.5">
              <div className={`w-9 h-9 rounded-xl border flex items-center justify-center flex-shrink-0 ${kvmOk ? "bg-emerald-500/15 border-emerald-500/30 text-emerald-400" : "bg-red-500/15 border-red-500/30 text-red-400"}`}>
                <ShieldCheck size={17} />
              </div>
              <span className="text-xs font-bold text-slate-300">Aceleración KVM</span>
            </div>
            <div className="space-y-3">
              <div className={`flex items-center gap-2 px-3 py-2 rounded-xl border text-xs font-bold ${kvmOk ? "bg-emerald-500/10 border-emerald-500/25 text-emerald-300" : "bg-red-500/10 border-red-500/25 text-red-300"}`}>
                {kvmOk ? <CheckCircle2 size={14} /> : <XCircle size={14} />}
                {kvmOk ? "KVM operativo" : "KVM no disponible"}
              </div>
              {inventory.virtualization && (
                <>
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-slate-500">Dispositivo</span>
                    <button onClick={() => doCopy("/dev/kvm", "kvm-path", "Ruta copiada")} className="flex items-center gap-1 font-mono text-slate-300 hover:text-white transition-colors group select-text">
                      <span>/dev/kvm</span>
                      <span className="opacity-0 group-hover:opacity-100 transition-opacity">{copiedKey === "kvm-path" ? <Check size={11} className="text-emerald-400" /> : <Copy size={11} />}</span>
                    </button>
                  </div>
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-slate-500">QEMU instalado</span>
                    <span className={`font-bold ${inventory.virtualization.qemu_installed ? "text-emerald-400" : "text-red-400"}`}>
                      {inventory.virtualization.qemu_installed ? "Sí" : "No"}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-slate-500">KVM presente</span>
                    <span className={`font-bold ${inventory.virtualization.kvm_present ? "text-emerald-400" : "text-slate-500"}`}>
                      {inventory.virtualization.kvm_present ? "Sí" : "No"}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-slate-500">KVM accesible</span>
                    <span className={`font-bold ${inventory.virtualization.kvm_accessible ? "text-emerald-400" : "text-red-400"}`}>
                      {inventory.virtualization.kvm_accessible ? "Sí" : "No"}
                    </span>
                  </div>
                </>
              )}
              {!kvmOk && (
                <p className="text-[11px] text-red-400 leading-relaxed">KVM no operativo. El aprovisionamiento de VMs está bloqueado.</p>
              )}
            </div>
          </div>

          <div className="glass-card rounded-3xl p-5 flex flex-col gap-4">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-blue-500/15 border border-blue-500/30 text-blue-400 flex items-center justify-center flex-shrink-0">
                <MemoryStick size={17} />
              </div>
              <span className="text-xs font-bold text-slate-300">Memoria física</span>
            </div>
            {inventory.memory ? (
              <div className="space-y-3">
                <div>
                  <p className="text-2xl font-bold text-slate-100 tabular-nums">{fmtGiB(inventory.memory.total_bytes)} <span className="text-sm font-normal text-slate-400">GiB</span></p>
                  <p className="text-xs text-slate-500 mt-0.5">RAM total instalada</p>
                </div>
                {inventory.memory.usage_percent !== undefined && (
                  <>
                    <div className="space-y-1">
                      <div className="flex justify-between text-xs">
                        <span className={`font-bold ${inventory.memory.usage_percent > 90 ? "text-red-400" : inventory.memory.usage_percent > 80 ? "text-amber-400" : "text-slate-300"}`}>
                          {inventory.memory.usage_percent}% usado
                        </span>
                        <span className="text-slate-500">{(100 - inventory.memory.usage_percent).toFixed(1)}% libre</span>
                      </div>
                      <div className="w-full h-2 bg-slate-800 rounded-full overflow-hidden" role="progressbar" aria-valuenow={inventory.memory.usage_percent} aria-valuemin={0} aria-valuemax={100} aria-label="Uso de memoria RAM">
                        <div
                          className={`h-full rounded-full transition-all duration-500 ${inventory.memory.usage_percent > 90 ? "bg-red-500" : inventory.memory.usage_percent > 80 ? "bg-amber-500" : "bg-blue-500"}`}
                          style={{ width: `${inventory.memory.usage_percent}%` }}
                        />
                      </div>
                    </div>
                    {inventory.memory.usage_percent > 80 && (
                      <p className="text-[11px] text-amber-400 flex items-center gap-1"><AlertTriangle size={11} />Uso de RAM elevado</p>
                    )}
                  </>
                )}
              </div>
            ) : (
              <p className="text-xs text-slate-500">— <span className="text-[11px] text-slate-600">No reportado</span></p>
            )}
          </div>

          <div className="glass-card rounded-3xl p-5 flex flex-col gap-4">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-sky-500/15 border border-sky-500/30 text-sky-400 flex items-center justify-center flex-shrink-0">
                <Globe size={17} />
              </div>
              <span className="text-xs font-bold text-slate-300">Túnel Cloudflare</span>
            </div>
            {tunnels ? (
              <div className="space-y-3">
                {(() => {
                  const mode = tunnelModeLabel(tunnels.mode || "")
                  const status = tunnelStatusLabel(tunnels.status || "")
                  return (
                    <>
                      <div>
                        <p className="text-[11px] text-slate-500 mb-1">Modo de conectividad</p>
                        <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl text-xs font-bold border ${mode.cls}`} title={mode.desc}>
                          <Globe size={11} />{mode.label}
                        </span>
                        <p className="text-[11px] text-slate-500 mt-1 leading-relaxed">{mode.desc}</p>
                      </div>
                      <div>
                        <p className="text-[11px] text-slate-500 mb-1">Estado del servicio</p>
                        <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl text-xs font-bold border ${status.cls}`} title={status.desc}>
                          <Activity size={11} />{status.label}
                        </span>
                        <p className="text-[11px] text-slate-500 mt-1 leading-relaxed">{status.desc}</p>
                      </div>
                      <div className="pt-1 border-t border-white/[0.06] space-y-1">
                        <button onClick={() => doCopy(tunnels.mode || "", "tun-mode", "Modo copiado")} className="flex items-center justify-between w-full text-[11px] hover:bg-white/5 rounded-lg px-2 py-1 transition-colors group">
                          <span className="text-slate-500">Modo crudo</span>
                          <span className="flex items-center gap-1 font-mono text-slate-400 group-hover:text-slate-200 select-text">{tunnels.mode}<span className="opacity-0 group-hover:opacity-100">{copiedKey === "tun-mode" ? <Check size={10} className="text-emerald-400" /> : <Copy size={10} />}</span></span>
                        </button>
                        <button onClick={() => doCopy(tunnels.status || "", "tun-status", "Estado copiado")} className="flex items-center justify-between w-full text-[11px] hover:bg-white/5 rounded-lg px-2 py-1 transition-colors group">
                          <span className="text-slate-500">Estado crudo</span>
                          <span className="flex items-center gap-1 font-mono text-slate-400 group-hover:text-slate-200 select-text">{tunnels.status}<span className="opacity-0 group-hover:opacity-100">{copiedKey === "tun-status" ? <Check size={10} className="text-emerald-400" /> : <Copy size={10} />}</span></span>
                        </button>
                      </div>
                    </>
                  )
                })()}
              </div>
            ) : (
              <div className="flex flex-col items-center justify-center py-4 text-center">
                <Globe size={22} className="text-slate-600 mb-2" />
                <p className="text-xs text-slate-500">No configurado</p>
                <p className="text-[11px] text-slate-600 mt-1">El túnel Cloudflare no está activo en este nodo</p>
              </div>
            )}
          </div>
        </div>
      )}

      {inventory && inventory.disks && inventory.disks.length > 0 && (
        <div className="glass-card rounded-3xl p-5 sm:p-6">
          <div className="flex items-center gap-3 mb-5">
            <div className="w-9 h-9 rounded-xl bg-violet-500/15 border border-violet-500/30 text-violet-400 flex items-center justify-center">
              <HardDrive size={17} />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-100">Volúmenes y pools de almacenamiento</h2>
              <p className="text-xs text-slate-500">
                {inventory.disks.length} disco{inventory.disks.length !== 1 ? "s" : ""} · {fmtGiB(inventory.disks.reduce((a: number, d: any) => a + (d.total_bytes || 0), 0))} GiB total · {fmtGiB(inventory.disks.reduce((a: number, d: any) => a + (d.free_bytes || 0), 0))} GiB libres
              </p>
            </div>
          </div>
          {inventory.disks.some((d: any) => diskSeverity(freePercent(d)) !== "ok") && (
            <div className="mb-4 p-4 bg-amber-950/20 border border-amber-500/25 rounded-2xl flex items-center gap-3">
              <AlertTriangle size={16} className="text-amber-400 flex-shrink-0" />
              <p className="text-xs text-amber-300">Algunos pools tienen poco espacio libre. Considera liberar espacio eliminando backups o instancias innecesarias.</p>
            </div>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {[...inventory.disks].sort((a: any, b: any) => freePercent(a) - freePercent(b)).map((d: any, idx: number) => {
              const fp = freePercent(d)
              const usedP = 100 - fp
              const sev = diskSeverity(fp)
              const barCls = sev === "critical" ? "bg-red-500" : sev === "warn" ? "bg-amber-500" : "bg-blue-500"
              const borderCls = sev === "critical" ? "border-red-500/30 bg-red-950/15" : sev === "warn" ? "border-amber-500/25 bg-amber-950/10" : "border-white/[0.08] bg-slate-900/30"

              return (
                <div key={idx} className={`rounded-2xl border p-4 space-y-3 ${borderCls}`}>
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <div className={`w-7 h-7 rounded-lg flex items-center justify-center flex-shrink-0 ${sev === "critical" ? "bg-red-500/15 text-red-400" : sev === "warn" ? "bg-amber-500/15 text-amber-400" : "bg-violet-500/15 text-violet-400"}`}>
                        <HardDrive size={13} />
                      </div>
                      <button onClick={() => doCopy(d.path || d.name || "", `disk-${idx}`, "Ruta copiada")} className="flex items-center gap-1 group min-w-0" title={d.path || d.name}>
                        <span className="font-mono text-xs font-bold text-slate-200 truncate select-text">{d.path || d.name || `Disco ${idx + 1}`}</span>
                        <span className="opacity-0 group-hover:opacity-100 transition-opacity flex-shrink-0 text-slate-500 hover:text-slate-300">{copiedKey === `disk-${idx}` ? <Check size={11} className="text-emerald-400" /> : <Copy size={11} />}</span>
                      </button>
                    </div>
                    {sev === "critical" && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-red-500/15 text-red-300 border border-red-500/30 flex-shrink-0 animate-pulse">
                        <AlertTriangle size={9} />Espacio crítico
                      </span>
                    )}
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex justify-between text-xs font-semibold">
                      <span className={sev === "critical" ? "text-red-400" : sev === "warn" ? "text-amber-400" : "text-slate-300"}>
                        {fp.toFixed(1)}% libre
                      </span>
                      <span className="text-slate-500">{usedP.toFixed(1)}% usado</span>
                    </div>
                    <div className="w-full h-2 bg-slate-800 rounded-full overflow-hidden" role="progressbar" aria-valuenow={usedP} aria-valuemin={0} aria-valuemax={100} aria-label={`Uso de ${d.path || d.name}`}>
                      <div className={`h-full rounded-full transition-all duration-700 ${barCls}`} style={{ width: `${usedP}%` }} />
                    </div>
                  </div>

                  <div className="grid grid-cols-3 gap-2 text-[11px]">
                    <div>
                      <p className="text-slate-500 mb-0.5">Libre</p>
                      <p className="font-bold text-slate-200 tabular-nums">{fmtGiB(d.free_bytes)} GiB</p>
                    </div>
                    <div>
                      <p className="text-slate-500 mb-0.5">Usado</p>
                      <p className="font-bold text-slate-400 tabular-nums">{fmtGiB(d.used_bytes)} GiB</p>
                    </div>
                    <div>
                      <p className="text-slate-500 mb-0.5">Total</p>
                      <p className="font-bold text-slate-300 tabular-nums">{fmtGiB(d.total_bytes)} GiB</p>
                    </div>
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      )}

      {showTestModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-md animate-in fade-in duration-200" onClick={e => { if (e.target === e.currentTarget) setShowTestModal(false) }}>
          <div className="w-full max-w-md glass-card rounded-3xl p-6 border border-white/[0.12] shadow-2xl animate-in zoom-in-95 duration-150 space-y-5">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-2xl bg-indigo-500/15 border border-indigo-500/30 text-indigo-400 flex items-center justify-center flex-shrink-0">
                <PlayCircle size={20} />
              </div>
              <div>
                <h3 className="text-base font-bold text-slate-100">Ejecutar VM de prueba KVM</h3>
                <p className="text-xs text-slate-400">Verificación funcional del hipervisor</p>
              </div>
            </div>
            <div className="p-4 bg-slate-950/50 rounded-2xl border border-white/[0.06] space-y-2 text-xs text-slate-400 leading-relaxed">
              <p>Esta acción crea y ejecuta una microVM mínima para verificar que KVM funciona correctamente. La VM se destruye automáticamente al terminar.</p>
              <p className="text-slate-500">Recursos utilizados: mínimos (sin impacto significativo en el nodo).</p>
            </div>
            <div className="flex gap-3">
              <button onClick={() => setShowTestModal(false)} className="flex-1 py-3 rounded-2xl text-sm font-semibold text-slate-400 bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.08] transition-all">Cancelar</button>
              <button onClick={handleTestVm} disabled={testingVm} className="flex-1 py-3 rounded-2xl text-sm font-bold text-white bg-gradient-to-r from-indigo-600 to-blue-600 hover:from-indigo-500 hover:to-blue-500 shadow-lg shadow-indigo-600/30 transition-all flex items-center justify-center gap-2 disabled:opacity-50 btn-shine-sweep active:scale-95">
                {testingVm ? <RefreshCw size={14} className="animate-spin" /> : <PlayCircle size={14} />}
                {testingVm ? "Ejecutando…" : "Confirmar"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}