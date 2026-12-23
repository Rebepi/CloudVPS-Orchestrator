import React, { useState, useEffect } from "react"
import { Instance, api } from "../lib/api"
import { X, AlertTriangle, CheckCircle2, Cpu, MemoryStick, HardDrive } from "lucide-react"

interface Props {
  isOpen: boolean
  instance: Instance
  onClose: () => void
  onSuccess: () => void
}

export const ResizeModal: React.FC<Props> = ({ isOpen, instance, onClose, onSuccess }) => {
  const currentMemGib = Math.round(instance.memory_bytes / (1024 ** 3))
  const currentDiskGib = Math.round(instance.disk_bytes / (1024 ** 3))

  const [vcpu, setVcpu] = useState(instance.vcpu)
  const [memoryGib, setMemoryGib] = useState(currentMemGib)
  const [diskGib, setDiskGib] = useState(currentDiskGib)
  const [loading, setLoading] = useState(false)
  const [checking, setChecking] = useState(false)
  const [fits, setFits] = useState<boolean | null>(null)
  const [reasons, setReasons] = useState<string[]>([])
  const [error, setError] = useState<string | null>(null)
  const [maxLimits, setMaxLimits] = useState({ vcpu: Math.max(4, instance.vcpu), ramGib: Math.max(4, currentMemGib), diskGib: Math.max(50, currentDiskGib) })

  useEffect(() => {
    if (isOpen) {
      setVcpu(instance.vcpu)
      setMemoryGib(currentMemGib)
      setDiskGib(currentDiskGib)
      setError(null)
      api.capacity
        .get(instance.node_id, instance.storage_pool_id || undefined)
        .then(cap => {
          const maxVcpu = Math.max(instance.vcpu, cap.cpu.pool_total_vcpu || (cap.cpu.available_vcpu + instance.vcpu) || 4)
          const maxRam = Math.max(currentMemGib, Math.floor(((cap.memory.pool_total_bytes || cap.memory.available_bytes) / (1024 ** 3))) || 4)
          const maxDisk = Math.max(currentDiskGib, Math.min(500, currentDiskGib + Math.floor(cap.disk.available_bytes / (1024 ** 3))))
          setMaxLimits({ vcpu: maxVcpu, ramGib: maxRam, diskGib: maxDisk })
        })
        .catch(() => {})
    }
  }, [isOpen, instance])

  useEffect(() => {
    if (!isOpen) return
    const deltaVcpu = Math.max(0, vcpu - instance.vcpu)
    const deltaMem = Math.max(0, memoryGib - currentMemGib)
    const deltaDisk = Math.max(0, diskGib - currentDiskGib)

    if (deltaVcpu === 0 && deltaMem === 0 && deltaDisk === 0) {
      setFits(true)
      setReasons([])
      return
    }

    if (diskGib < currentDiskGib) {
      setFits(false)
      setReasons(["No se permite reducir el tamaño de disco"])
      return
    }

    const timer = setTimeout(async () => {
      setChecking(true)
      try {
        const quote = await api.capacity.quote({
          node_id: instance.node_id,
          storage_pool_id: instance.storage_pool_id || undefined,
          vcpu: deltaVcpu || 1,
          memory_gib: deltaMem || 0.5,
          disk_gib: deltaDisk || 5.0
        })
        setFits(quote.fits)
        setReasons(quote.reasons)
      } catch (err: any) {
        setFits(false)
        setReasons([err.message || "Error al verificar capacidad"])
      } finally {
        setChecking(false)
      }
    }, 400)

    return () => clearTimeout(timer)
  }, [vcpu, memoryGib, diskGib, isOpen])

  if (!isOpen) return null

  const isStopped = instance.status === "stopped"

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!isStopped) {
      setError("La instancia debe estar apagada para aplicar cambios de recursos.")
      return
    }
    if (diskGib < currentDiskGib) {
      setError("No se puede reducir el tamaño del disco.")
      return
    }

    setLoading(true)
    setError(null)
    try {
      await api.instances.resize(instance.id, {
        new_vcpu: vcpu,
        new_memory_gib: memoryGib,
        new_disk_gib: diskGib
      })
      onSuccess()
      onClose()
    } catch (err: any) {
      setError(err.message || "Error al redimensionar la instancia")
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-sm">
      <div className="w-full max-w-lg bg-slate-900 border border-slate-800 rounded-3xl shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-200">
        <div className="px-6 py-5 border-b border-slate-800 flex items-center justify-between">
          <div>
            <h2 className="text-lg font-bold text-slate-100">Redimensionar Instancia: {instance.name}</h2>
            <p className="text-xs text-slate-400">Modifica la asignación de vCPU, memoria RAM o amplía el disco virtual.</p>
          </div>
          <button onClick={onClose} className="p-2 text-slate-400 hover:text-slate-200 hover:bg-slate-800 rounded-xl transition-colors">
            <X size={18} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-5">
          {!isStopped && (
            <div className="p-4 bg-amber-500/10 border border-amber-500/30 rounded-2xl flex items-start gap-3">
              <AlertTriangle className="text-amber-400 shrink-0 mt-0.5" size={18} />
              <div className="text-xs text-amber-200">
                <span className="font-bold block mb-0.5">La VM debe estar apagada</span>
                El redimensionamiento requiere que la máquina virtual esté apagada ordenadamente para modificar su configuración e imagen de disco sin corrupción.
              </div>
            </div>
          )}

          {error && (
            <div className="p-4 bg-red-500/10 border border-red-500/30 rounded-2xl text-xs text-red-300">
              {error}
            </div>
          )}

          <div className="space-y-4">
            <div>
              <div className="flex justify-between items-center mb-1.5">
                <label className="text-xs font-semibold text-slate-300 flex items-center gap-1.5">
                  <Cpu size={14} className="text-indigo-400" />
                  <span>Procesadores vCPU</span>
                </label>
                <span className="text-xs font-mono text-indigo-400">{vcpu} vCPU</span>
              </div>
              <input
                type="range"
                min={1}
                max={maxLimits.vcpu}
                value={vcpu}
                onChange={e => setVcpu(parseInt(e.target.value))}
                className="w-full accent-indigo-500 bg-slate-800 h-2 rounded-lg cursor-pointer"
              />
              <div className="flex justify-between text-[11px] text-slate-500 mt-1">
                <span>1 vCPU</span>
                <span>Actual: {instance.vcpu} vCPU</span>
                <span>{maxLimits.vcpu} vCPU</span>
              </div>
            </div>

            <div>
              <div className="flex justify-between items-center mb-1.5">
                <label className="text-xs font-semibold text-slate-300 flex items-center gap-1.5">
                  <MemoryStick size={14} className="text-emerald-400" />
                  <span>Memoria RAM (GiB)</span>
                </label>
                <span className="text-xs font-mono text-emerald-400">{memoryGib} GiB</span>
              </div>
              <input
                type="range"
                min={1}
                max={maxLimits.ramGib}
                value={memoryGib}
                onChange={e => setMemoryGib(parseInt(e.target.value))}
                className="w-full accent-emerald-500 bg-slate-800 h-2 rounded-lg cursor-pointer"
              />
              <div className="flex justify-between text-[11px] text-slate-500 mt-1">
                <span>1 GiB</span>
                <span>Actual: {currentMemGib} GiB</span>
                <span>{maxLimits.ramGib} GiB</span>
              </div>
            </div>

            <div>
              <div className="flex justify-between items-center mb-1.5">
                <label className="text-xs font-semibold text-slate-300 flex items-center gap-1.5">
                  <HardDrive size={14} className="text-blue-400" />
                  <span>Disco Principal (GiB)</span>
                </label>
                <span className="text-xs font-mono text-blue-400">{diskGib} GiB</span>
              </div>
              <input
                type="range"
                min={currentDiskGib}
                max={maxLimits.diskGib}
                value={diskGib}
                onChange={e => setDiskGib(parseInt(e.target.value))}
                className="w-full accent-blue-500 bg-slate-800 h-2 rounded-lg cursor-pointer"
              />
              <div className="flex justify-between text-[11px] text-slate-500 mt-1">
                <span>Actual: {currentDiskGib} GiB (mínimo)</span>
                <span>{maxLimits.diskGib} GiB</span>
              </div>
            </div>
          </div>

          <div className="p-3.5 bg-slate-950/60 border border-slate-800 rounded-2xl text-xs space-y-1.5">
            <span className="font-semibold text-slate-400 block">Comprobación de Capacidad:</span>
            {checking ? (
              <span className="text-slate-400">Verificando capacidad en el nodo...</span>
            ) : fits ? (
              <div className="flex items-center gap-1.5 text-emerald-400 font-medium">
                <CheckCircle2 size={14} />
                <span>Los recursos seleccionados están disponibles en el anfitrión.</span>
              </div>
            ) : (
              <div className="text-red-400">
                <span>Capacidad insuficiente: {reasons.join(", ")}</span>
              </div>
            )}
          </div>

          <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-800">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-xl text-xs font-semibold transition-colors"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={loading || !isStopped || fits === false || checking}
              className="px-5 py-2 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl text-xs font-bold transition-all shadow-md shadow-indigo-600/30 disabled:opacity-50"
            >
              {loading ? "Aplicando cambios..." : "Guardar y Redimensionar"}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}