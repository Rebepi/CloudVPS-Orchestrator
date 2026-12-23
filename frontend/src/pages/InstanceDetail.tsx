import React, { useState, useEffect } from "react"
import { api, Instance, ConnectionInfo, LiveMetrics, Snapshot, Backup, PortForwarding, FirewallRule } from "../lib/api"
import { ConnectionCard } from "../components/ConnectionCard"
import { ProtectedInstanceBadge } from "../components/ProtectedInstanceBadge"
import { InstanceActions } from "../components/InstanceActions"
import { ProvisioningTimeline } from "../components/ProvisioningTimeline"
import { InfoTooltip } from "../components/InfoTooltip"
import { ResizeModal } from "../components/ResizeModal"
import { CustomSelect } from "../components/CustomSelect"
import {
  ArrowLeft, Activity, HardDrive, Cpu, MemoryStick,
  RefreshCw, Terminal, Shield, Camera, Archive, Network, Maximize2, Plus, Trash2, RotateCcw
} from "lucide-react"

interface Props {
  instanceId: number
  onBack: () => void
}

export const InstanceDetail: React.FC<Props> = ({ instanceId, onBack }) => {
  const [instance, setInstance] = useState<Instance | null>(null)
  const [connection, setConnection] = useState<ConnectionInfo | null>(null)
  const [metrics, setMetrics] = useState<LiveMetrics | null>(null)
  const [snapshots, setSnapshots] = useState<Snapshot[]>([])
  const [backups, setBackups] = useState<Backup[]>([])
  const [ports, setPorts] = useState<PortForwarding[]>([])
  const [firewallRules, setFirewallRules] = useState<FirewallRule[]>([])
  const [activeTab, setActiveTab] = useState<"general" | "connection" | "telemetry" | "snapshots" | "backups" | "network">("general")
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [resizeOpen, setResizeOpen] = useState(false)

  const [snapName, setSnapName] = useState("")
  const [snapDesc, setSnapDesc] = useState("")
  const [creatingSnap, setCreatingSnap] = useState(false)

  const [newHostPort, setNewHostPort] = useState(8080)
  const [newGuestPort, setNewGuestPort] = useState(80)
  const [newPortProto, setNewPortProto] = useState<"tcp" | "udp">("tcp")
  const [addingPort, setAddingPort] = useState(false)

  const [fwDirection, setFwDirection] = useState<"inbound" | "outbound">("inbound")
  const [fwAction, setFwAction] = useState<"allow" | "drop">("allow")
  const [fwProto, setFwProto] = useState<"tcp" | "udp" | "icmp" | "all">("tcp")
  const [fwPortRange, setFwPortRange] = useState("80")
  const [fwCidr, setFwCidr] = useState("0.0.0.0/0")
  const [addingFw, setAddingFw] = useState(false)

  const fetchData = async () => {
    try {
      const [inst, conn] = await Promise.all([
        api.instances.get(instanceId),
        api.instances.connection(instanceId)
      ])
      setInstance(inst)
      setConnection(conn)

      try {
        const m = await api.instances.metrics(instanceId)
        setMetrics(m)
      } catch {}

      try {
        const snaps = await api.instances.snapshots(instanceId)
        setSnapshots(snaps)
      } catch {}

      try {
        const bks = await api.backups.list(instanceId)
        setBackups(bks)
      } catch {}

      try {
        const pts = await api.network.listPorts(instanceId)
        setPorts(pts)
      } catch {}

      try {
        const fws = await api.network.listFirewall(instanceId)
        setFirewallRules(fws)
      } catch {}
    } catch (err: any) {
      setError(err.message || "Error al cargar detalles de la instancia")
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    fetchData()
    const interval = setInterval(fetchData, 4000)
    return () => clearInterval(interval)
  }, [instanceId])

  const handleAction = async (action: string, options?: any) => {
    try {
      await api.instances.action(instanceId, { action, ...options })
      await fetchData()
    } catch (err: any) {
      alert(err.message || "Error al ejecutar acción")
    }
  }

  const handleDelete = async () => {
    try {
      await api.instances.delete(instanceId)
      onBack()
    } catch (err: any) {
      alert(err.message || "Error al eliminar")
    }
  }

  const handleCreateSnapshot = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!snapName) return
    setCreatingSnap(true)
    try {
      await api.instances.createSnapshot(instanceId, { name: snapName, description: snapDesc })
      setSnapName("")
      setSnapDesc("")
      await fetchData()
    } catch (err: any) {
      alert(err.message || "Error al crear snapshot")
    } finally {
      setCreatingSnap(false)
    }
  }

  const handleTriggerBackup = async () => {
    try {
      await api.instances.backup(instanceId)
      alert("Copia de seguridad encolada con éxito")
      await fetchData()
    } catch (err: any) {
      alert(err.message || "Error al solicitar backup")
    }
  }

  const handleRestoreBackup = async (backupId: number) => {
    if (!confirm("¿Deseas restaurar esta copia de seguridad? Se creará una nueva instancia restaurada.")) return
    try {
      const res = await api.backups.restore(backupId)
      alert("Restauración iniciada. Operación ID: " + res.operation_id)
      await fetchData()
    } catch (err: any) {
      alert(err.message || "Error al restaurar backup")
    }
  }

  const handleDeleteBackup = async (backupId: number) => {
    if (!confirm("¿Eliminar este backup definitivamente?")) return
    try {
      await api.backups.delete(backupId)
      await fetchData()
    } catch (err: any) {
      alert(err.message || "Error al eliminar backup")
    }
  }

  const handleAddPort = async (e: React.FormEvent) => {
    e.preventDefault()
    setAddingPort(true)
    try {
      await api.network.createPort(instanceId, {
        protocol: newPortProto,
        host_port: Number(newHostPort),
        guest_port: Number(newGuestPort)
      })
      await fetchData()
    } catch (err: any) {
      alert(err.message || "Error al agregar regla de puerto")
    } finally {
      setAddingPort(false)
    }
  }

  const handleDeletePort = async (portId: number) => {
    try {
      await api.network.deletePort(instanceId, portId)
      await fetchData()
    } catch (err: any) {
      alert(err.message || "Error al eliminar puerto")
    }
  }

  const handleAddFirewall = async (e: React.FormEvent) => {
    e.preventDefault()
    setAddingFw(true)
    try {
      await api.network.createFirewall(instanceId, {
        direction: fwDirection,
        action: fwAction,
        protocol: fwProto,
        port_range: fwPortRange,
        source_cidr: fwCidr,
        priority: 100
      })
      await fetchData()
    } catch (err: any) {
      alert(err.message || "Error al agregar regla de firewall")
    } finally {
      setAddingFw(false)
    }
  }

  const handleDeleteFirewall = async (ruleId: number) => {
    try {
      await api.network.deleteFirewall(instanceId, ruleId)
      await fetchData()
    } catch (err: any) {
      alert(err.message || "Error al eliminar regla de firewall")
    }
  }

  if (loading && !instance) {
    return (
      <div className="flex items-center justify-center min-h-[60vh]">
        <div className="flex items-center gap-3 text-slate-400">
          <RefreshCw className="animate-spin text-indigo-500" size={24} />
          <span>Cargando detalles de la máquina virtual...</span>
        </div>
      </div>
    )
  }

  if (!instance) {
    return (
      <div className="max-w-4xl mx-auto py-12 text-center space-y-4">
        <p className="text-slate-400">Instancia no encontrada</p>
        <button onClick={onBack} className="text-indigo-400 text-sm font-semibold">Volver</button>
      </div>
    )
  }

  return (
    <div className="w-full px-4 sm:px-6 py-6 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <button
            onClick={onBack}
            className="p-2.5 bg-slate-900 border border-slate-800 text-slate-400 hover:text-slate-200 rounded-xl transition-colors"
            title="Volver al panel"
          >
            <ArrowLeft size={18} />
          </button>
          <div>
            <div className="flex items-center gap-2.5">
              <h1 className="text-2xl font-bold text-slate-100">{instance.name}</h1>
              <ProtectedInstanceBadge isProtected={instance.is_protected} />
              <span className={`px-2.5 py-0.5 rounded-full text-xs font-semibold ${
                instance.status === "running" ? "bg-emerald-500/15 text-emerald-400 border border-emerald-500/25" :
                instance.status === "provisioning" ? "bg-indigo-500/15 text-indigo-400 border border-indigo-500/25 animate-pulse" :
                instance.status === "stopped" ? "bg-slate-800 text-slate-400" : "bg-red-500/15 text-red-400"
              }`}>
                {instance.status}
              </span>
            </div>
            <p className="text-xs text-slate-500 font-mono mt-1">UUID: {instance.uuid}</p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {instance.status === "running" && (
            <button
              onClick={() => window.open(`/?tab=terminal&id=${instance.id}`, "_blank", "noopener,noreferrer")}
              className="flex items-center gap-1.5 px-3 py-2 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl text-xs font-semibold shadow-lg shadow-indigo-600/20 transition-all border border-indigo-400/30"
              title="Abrir terminal SSH interactiva en pestaña completa"
            >
              <Terminal size={14} className="text-white" />
              <span>Terminal Web</span>
            </button>
          )}

          <button
            onClick={() => setResizeOpen(true)}
            className="flex items-center gap-1.5 px-3 py-2 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-xl text-xs font-semibold transition-colors border border-slate-700/60"
            title="Modificar asignación de vCPU, RAM o Disco"
          >
            <Maximize2 size={14} className="text-indigo-400" />
            <span>Redimensionar</span>
          </button>

          <InstanceActions
            instanceId={instance.id}
            instanceName={instance.name}
            status={instance.status}
            isProtected={instance.is_protected}
            onAction={handleAction}
            onDelete={handleDelete}
          />
        </div>
      </div>

      <div className="flex items-center gap-1 border-b border-slate-800 overflow-x-auto pb-1 text-xs font-semibold">
        <button
          onClick={() => setActiveTab("general")}
          className={`flex items-center gap-2 px-3.5 py-2 rounded-lg transition-colors ${
            activeTab === "general" ? "bg-indigo-600/20 text-indigo-400 border border-indigo-500/30" : "text-slate-400 hover:text-slate-200"
          }`}
        >
          <Cpu size={14} />
          <span>General</span>
        </button>

        <button
          onClick={() => setActiveTab("connection")}
          className={`flex items-center gap-2 px-3.5 py-2 rounded-lg transition-colors ${
            activeTab === "connection" ? "bg-indigo-600/20 text-indigo-400 border border-indigo-500/30" : "text-slate-400 hover:text-slate-200"
          }`}
        >
          <Terminal size={14} />
          <span>Conexión SSH</span>
        </button>

        <button
          onClick={() => setActiveTab("telemetry")}
          className={`flex items-center gap-2 px-3.5 py-2 rounded-lg transition-colors ${
            activeTab === "telemetry" ? "bg-indigo-600/20 text-indigo-400 border border-indigo-500/30" : "text-slate-400 hover:text-slate-200"
          }`}
        >
          <Activity size={14} />
          <span>Telemetría KVM</span>
        </button>

        <button
          onClick={() => setActiveTab("snapshots")}
          className={`flex items-center gap-2 px-3.5 py-2 rounded-lg transition-colors ${
            activeTab === "snapshots" ? "bg-indigo-600/20 text-indigo-400 border border-indigo-500/30" : "text-slate-400 hover:text-slate-200"
          }`}
        >
          <Camera size={14} />
          <span>Instantáneas ({snapshots.length})</span>
        </button>

        <button
          onClick={() => setActiveTab("backups")}
          className={`flex items-center gap-2 px-3.5 py-2 rounded-lg transition-colors ${
            activeTab === "backups" ? "bg-indigo-600/20 text-indigo-400 border border-indigo-500/30" : "text-slate-400 hover:text-slate-200"
          }`}
        >
          <Archive size={14} />
          <span>Backups ({backups.length})</span>
        </button>

        <button
          onClick={() => setActiveTab("network")}
          className={`flex items-center gap-2 px-3.5 py-2 rounded-lg transition-colors ${
            activeTab === "network" ? "bg-indigo-600/20 text-indigo-400 border border-indigo-500/30" : "text-slate-400 hover:text-slate-200"
          }`}
        >
          <Network size={14} />
          <span>Red & Firewall</span>
        </button>
      </div>

      {activeTab === "general" && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
            <div className="bg-slate-900/70 border border-slate-800 rounded-2xl p-4">
              <div className="flex items-center gap-2 text-indigo-400 text-xs font-semibold mb-2">
                <Cpu size={16} />
                <span>vCPU Asignada</span>
                <InfoTooltip title="vCPU Asignada" text="Número de núcleos virtuales dedicados para ejecutar hilos en esta máquina virtual." position="bottom" />
              </div>
              <span className="text-xl font-bold text-slate-100 font-mono">{instance.vcpu} Cores</span>
              <span className="text-[11px] text-slate-500 block mt-1">{instance.is_dedicated_cpu ? "Perfil Dedicado" : "Planificación Compartida"}</span>
            </div>

            <div className="bg-slate-900/70 border border-slate-800 rounded-2xl p-4">
              <div className="flex items-center gap-2 text-emerald-400 text-xs font-semibold mb-2">
                <MemoryStick size={16} />
                <span>Memoria RAM</span>
                <InfoTooltip title="Memoria RAM" text="RAM garantizada para esta VM en el nodo anfitrión sin sobreasignación." position="bottom" />
              </div>
              <span className="text-xl font-bold text-slate-100 font-mono">{Math.round(instance.memory_bytes / (1024**3))} GiB</span>
              <span className="text-[11px] text-slate-500 block mt-1">Reserva fija garantizada</span>
            </div>

            <div className="bg-slate-900/70 border border-slate-800 rounded-2xl p-4">
              <div className="flex items-center gap-2 text-blue-400 text-xs font-semibold mb-2">
                <HardDrive size={16} />
                <span>Disco Virtual (qcow2)</span>
                <InfoTooltip title="Disco Virtual" text="Disco virtual en formato qcow2 con soporte para snapshots e imágenes clonadas rápidas." position="bottom" />
              </div>
              <span className="text-xl font-bold text-slate-100 font-mono">{Math.round(instance.disk_bytes / (1024**3))} GiB</span>
              <span className="text-[11px] text-slate-500 block mt-1">Expandible sin pérdida</span>
            </div>

            <div className="bg-slate-900/70 border border-slate-800 rounded-2xl p-4">
              <div className="flex items-center gap-2 text-amber-400 text-xs font-semibold mb-2">
                <Terminal size={16} />
                <span>Puerto SSH</span>
                <InfoTooltip title="Puerto SSH" text="Puerto TCP expuesto en el host para conectarte a esta máquina virtual por consola SSH." position="bottom" />
              </div>
              <span className="text-xl font-bold text-slate-100 font-mono">{instance.ssh_port || "Asignando..."}</span>
              <span className="text-[11px] text-slate-500 block mt-1">Usuario: {instance.ssh_user}</span>
            </div>
          </div>

          <div className="bg-slate-900/70 border border-slate-800 rounded-2xl p-5 text-xs space-y-2">
            <div className="flex items-center gap-1.5">
              <h3 className="font-bold text-slate-200">Metadatos de la Instancia</h3>
              <InfoTooltip title="Metadatos" text="Identificadores del hipervisor, pool de almacenamiento asignado y configuración de red interna." position="top" />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 pt-2 text-slate-400 font-mono">
              <div>
                <span className="text-slate-500 block text-[10px] uppercase">Nodo Anfitrión</span>
                <span className="text-slate-200">ID #{instance.node_id}</span>
              </div>
              <div>
                <span className="text-slate-500 block text-[10px] uppercase">Storage Pool</span>
                <span className="text-slate-200">Pool #{instance.storage_pool_id || 1}</span>
              </div>
              <div>
                <span className="text-slate-500 block text-[10px] uppercase">IP Asignada</span>
                <span className="text-slate-200">{instance.ip_address || "10.0.2.15"}</span>
              </div>
              <div>
                <span className="text-slate-500 block text-[10px] uppercase">Creado en</span>
                <span className="text-slate-200">{new Date(instance.created_at).toLocaleString()}</span>
              </div>
            </div>
          </div>
        </div>
      )}

      {activeTab === "connection" && connection && (
        <ConnectionCard info={connection} instanceId={instance.id} />
      )}

      {activeTab === "telemetry" && (
        <div className="bg-slate-900/80 border border-slate-800 rounded-2xl p-6 backdrop-blur-md space-y-6">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <Activity className="text-indigo-400" size={20} />
              <h2 className="text-base font-bold text-slate-100">Telemetría en Vivo del Hipervisor</h2>
            </div>
            <span className="text-xs text-slate-500 font-mono">Muestreo cada 4s</span>
          </div>

          {metrics && metrics.is_active ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
              <div>
                <div className="flex justify-between text-xs font-mono mb-1.5">
                  <span className="text-slate-400">Consumo de CPU:</span>
                  <span className="text-slate-200 font-bold">{metrics.cpu_percent}%</span>
                </div>
                <div className="w-full bg-slate-950 h-2.5 rounded-full overflow-hidden border border-slate-800">
                  <div
                    className="bg-indigo-500 h-full transition-all duration-300"
                    style={{ width: `${Math.min(100, metrics.cpu_percent)}%` }}
                  />
                </div>
              </div>

              <div>
                <div className="flex justify-between text-xs font-mono mb-1.5">
                  <span className="text-slate-400">Memoria Resident Set (RSS):</span>
                  <span className="text-slate-200 font-bold">
                    {(metrics.memory_used_bytes / (1024**2)).toFixed(1)} MiB / {Math.round(metrics.memory_total_bytes / (1024**3))} GiB
                  </span>
                </div>
                <div className="w-full bg-slate-950 h-2.5 rounded-full overflow-hidden border border-slate-800">
                  <div
                    className="bg-emerald-500 h-full transition-all duration-300"
                    style={{ width: `${Math.min(100, (metrics.memory_used_bytes / metrics.memory_total_bytes) * 100)}%` }}
                  />
                </div>
              </div>
            </div>
          ) : (
            <p className="text-xs text-slate-500">La telemetría está inactiva porque la máquina virtual no está en ejecución.</p>
          )}
        </div>
      )}

      {activeTab === "snapshots" && (
        <div className="space-y-6">
          <div className="bg-slate-900/80 border border-slate-800 rounded-2xl p-6">
            <h2 className="text-sm font-semibold text-slate-200 uppercase tracking-wider mb-4 flex items-center gap-2">
              <Camera size={16} className="text-indigo-400" />
              <span>Crear Nueva Instantánea (qcow2)</span>
            </h2>
            <form onSubmit={handleCreateSnapshot} className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <input
                type="text"
                placeholder="Nombre de la instantánea"
                required
                value={snapName}
                onChange={(e) => setSnapName(e.target.value)}
                className="bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-100 focus:outline-none focus:border-indigo-500"
              />
              <input
                type="text"
                placeholder="Descripción (opcional)"
                value={snapDesc}
                onChange={(e) => setSnapDesc(e.target.value)}
                className="bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-100 focus:outline-none focus:border-indigo-500"
              />
              <button
                type="submit"
                disabled={creatingSnap}
                className="flex items-center justify-center gap-2 px-4 py-2 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl text-xs font-semibold disabled:opacity-50 transition-all shadow-md shadow-indigo-600/20"
              >
                <Plus size={14} />
                <span>{creatingSnap ? "Creando..." : "Crear Instantánea"}</span>
              </button>
            </form>
          </div>

          <div className="bg-slate-900/80 border border-slate-800 rounded-2xl p-6">
            <h2 className="text-sm font-semibold text-slate-200 uppercase tracking-wider mb-4">Instantáneas Guardadas</h2>
            {snapshots.length === 0 ? (
              <p className="text-xs text-slate-500">No hay instantáneas creadas para esta instancia.</p>
            ) : (
              <div className="space-y-3">
                {snapshots.map((snap) => (
                  <div key={snap.id} className="p-4 bg-slate-950 border border-slate-800/80 rounded-xl flex items-center justify-between">
                    <div>
                      <span className="font-bold text-slate-200 text-xs block">{snap.name}</span>
                      <span className="text-slate-500 text-[11px] block">{snap.description || "Sin descripción"}</span>
                      <span className="text-slate-600 text-[10px] font-mono">{new Date(snap.created_at).toLocaleString()}</span>
                    </div>
                    <span className="text-xs font-mono text-slate-400">ID #{snap.id}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {activeTab === "backups" && (
        <div className="space-y-6">
          <div className="bg-slate-900/80 border border-slate-800 rounded-2xl p-6 flex items-center justify-between">
            <div>
              <h2 className="text-sm font-semibold text-slate-200 uppercase tracking-wider flex items-center gap-2">
                <Archive size={16} className="text-indigo-400" />
                <span>Copias de Seguridad (Backups)</span>
              </h2>
              <p className="text-xs text-slate-400 mt-1">Generación de archivos standalone qcow2 con verificación SHA-256</p>
            </div>
            <button
              onClick={handleTriggerBackup}
              className="flex items-center gap-2 px-4 py-2.5 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl text-xs font-semibold shadow-md shadow-indigo-600/20 transition-all"
            >
              <Archive size={14} />
              <span>Realizar Backup Ahora</span>
            </button>
          </div>

          <div className="bg-slate-900/80 border border-slate-800 rounded-2xl p-6">
            <h2 className="text-sm font-semibold text-slate-200 uppercase tracking-wider mb-4">Historial de Backups</h2>
            {backups.length === 0 ? (
              <p className="text-xs text-slate-500">No hay copias de seguridad registradas para esta instancia.</p>
            ) : (
              <div className="space-y-3">
                {backups.map((b) => (
                  <div key={b.id} className="p-4 bg-slate-950 border border-slate-800/80 rounded-xl flex items-center justify-between">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-slate-200 text-xs">{b.name}</span>
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
                          {b.status}
                        </span>
                      </div>
                      <span className="text-slate-500 text-[11px] block mt-1 font-mono">
                        Tamaño: {(b.size_bytes / (1024**3)).toFixed(2)} GiB | SHA-256: {b.checksum_sha256 ? b.checksum_sha256.substring(0, 16) + "..." : "calculando"}
                      </span>
                      <span className="text-slate-600 text-[10px] font-mono">{new Date(b.created_at).toLocaleString()}</span>
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        onClick={() => handleRestoreBackup(b.id)}
                        className="flex items-center gap-1 px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-lg text-xs font-semibold transition-colors"
                        title="Restaurar copia como nueva máquina virtual"
                      >
                        <RotateCcw size={13} className="text-indigo-400" />
                        <span>Restaurar</span>
                      </button>
                      <button
                        onClick={() => handleDeleteBackup(b.id)}
                        className="p-2 text-slate-500 hover:text-red-400 hover:bg-red-500/10 rounded-lg transition-colors"
                        title="Eliminar archivo de backup"
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {activeTab === "network" && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="space-y-6">
            <div className="bg-slate-900/80 border border-slate-800 rounded-2xl p-6">
              <h2 className="text-sm font-semibold text-slate-200 uppercase tracking-wider mb-4 flex items-center gap-2">
                <Network size={16} className="text-indigo-400" />
                <span>Reenvío de Puertos (Port Forwarding)</span>
              </h2>

              <form onSubmit={handleAddPort} className="grid grid-cols-4 gap-2 mb-4">
                <CustomSelect
                  value={newPortProto}
                  onChange={(val) => setNewPortProto(val as any)}
                  options={[
                    { value: "tcp", label: "TCP" },
                    { value: "udp", label: "UDP" },
                  ]}
                  size="sm"
                />
                <input
                  type="number"
                  placeholder="Host Port"
                  value={newHostPort}
                  onChange={(e) => setNewHostPort(Number(e.target.value))}
                  className="bg-slate-950 border border-slate-800 rounded-xl px-2 py-2 text-xs text-slate-100"
                />
                <input
                  type="number"
                  placeholder="Guest Port"
                  value={newGuestPort}
                  onChange={(e) => setNewGuestPort(Number(e.target.value))}
                  className="bg-slate-950 border border-slate-800 rounded-xl px-2 py-2 text-xs text-slate-100"
                />
                <button
                  type="submit"
                  disabled={addingPort}
                  className="px-3 py-2 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl text-xs font-semibold disabled:opacity-50"
                >
                  {addingPort ? "..." : "Mapear"}
                </button>
              </form>

              <div className="space-y-2">
                {ports.map((p) => (
                  <div key={p.id} className="p-3 bg-slate-950 border border-slate-800/80 rounded-xl flex items-center justify-between text-xs font-mono">
                    <span className="text-slate-300">
                      {p.protocol.toUpperCase()} {p.host_port} -&gt; {p.guest_port}
                    </span>
                    <button
                      onClick={() => handleDeletePort(p.id)}
                      className="text-slate-500 hover:text-red-400 p-1"
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div className="space-y-6">
            <div className="bg-slate-900/80 border border-slate-800 rounded-2xl p-6">
              <h2 className="text-sm font-semibold text-slate-200 uppercase tracking-wider mb-4 flex items-center gap-2">
                <Shield size={16} className="text-indigo-400" />
                <span>Reglas de Firewall</span>
              </h2>

              <form onSubmit={handleAddFirewall} className="grid grid-cols-3 gap-2 mb-4">
                <CustomSelect
                  value={fwAction}
                  onChange={(val) => setFwAction(val as any)}
                  options={[
                    { value: "allow", label: "ALLOW" },
                    { value: "drop", label: "DROP" },
                  ]}
                  size="sm"
                />
                <CustomSelect
                  value={fwProto}
                  onChange={(val) => setFwProto(val as any)}
                  options={[
                    { value: "tcp", label: "TCP" },
                    { value: "udp", label: "UDP" },
                    { value: "icmp", label: "ICMP" },
                    { value: "all", label: "ALL" },
                  ]}
                  size="sm"
                />
                <input
                  type="text"
                  placeholder="Puerto (ej. 80)"
                  value={fwPortRange}
                  onChange={(e) => setFwPortRange(e.target.value)}
                  className="bg-slate-950 border border-slate-800 rounded-xl px-2 py-2 text-xs text-slate-100"
                />
                <input
                  type="text"
                  placeholder="CIDR (ej. 0.0.0.0/0)"
                  value={fwCidr}
                  onChange={(e) => setFwCidr(e.target.value)}
                  className="col-span-2 bg-slate-950 border border-slate-800 rounded-xl px-2 py-2 text-xs text-slate-100"
                />
                <button
                  type="submit"
                  disabled={addingFw}
                  className="px-3 py-2 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl text-xs font-semibold disabled:opacity-50"
                >
                  {addingFw ? "..." : "Regla"}
                </button>
              </form>

              <div className="space-y-2">
                {firewallRules.map((r) => (
                  <div key={r.id} className="p-3 bg-slate-950 border border-slate-800/80 rounded-xl flex items-center justify-between text-xs font-mono">
                    <span className={r.action === "allow" ? "text-emerald-400" : "text-red-400"}>
                      [{r.action.toUpperCase()}] {r.direction.toUpperCase()} {r.protocol.toUpperCase()} {r.port_range} ({r.source_cidr})
                    </span>
                    <button
                      onClick={() => handleDeleteFirewall(r.id)}
                      className="text-slate-500 hover:text-red-400 p-1"
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {instance.status === "provisioning" && (
        <ProvisioningTimeline
          state="running"
          progress={50}
          currentStep="Inicializando kernel y cloud-init en el anfitrión"
        />
      )}

      <ResizeModal
        isOpen={resizeOpen}
        instance={instance}
        onClose={() => setResizeOpen(false)}
        onSuccess={() => {
          setResizeOpen(false)
          fetchData()
        }}
      />
    </div>
  )
}