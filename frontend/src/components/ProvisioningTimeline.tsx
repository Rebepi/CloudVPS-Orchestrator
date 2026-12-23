import React from "react"
import { CheckCircle2, Clock, AlertTriangle, RefreshCw, XCircle } from "lucide-react"

interface Props {
  state: string
  progress: number
  currentStep: string
  errorMessage?: string
}

export const ProvisioningTimeline: React.FC<Props> = ({
  state,
  progress,
  currentStep,
  errorMessage
}) => {
  const steps = [
    { title: "Reserva de Capacidad", desc: "Validación de cuota y bloqueo determinista de recursos" },
    { title: "Aprovisionamiento de Disco", desc: "Creación de imagen qcow2 privada y semilla cloud-init" },
    { title: "Inicio de Máquina Virtual", desc: "Ejecución acelerada por hardware KVM/QEMU y redirección de red" },
    { title: "Comprobación de Salud", desc: "Heartbeat de hipervisor y finalización de cloud-init" },
    { title: "Publicación de Acceso", desc: "Extracción de huella SSH y configuración de endpoints" }
  ]

  const getStepStatus = (index: number) => {
    const stepThreshold = (index + 1) * 20
    if (state === "succeeded") return "completed"
    if (state === "failed" && progress < stepThreshold && progress >= index * 20) return "error"
    if (progress >= stepThreshold) return "completed"
    if (progress >= index * 20) return "in_progress"
    return "pending"
  }

  return (
    <div className="bg-slate-900/80 border border-slate-800 rounded-2xl p-6 backdrop-blur-md">
      <div className="flex justify-between items-center mb-6">
        <div>
          <h2 className="text-lg font-bold text-slate-100">Línea de Tiempo de Aprovisionamiento</h2>
          <p className="text-xs text-slate-400">Etapas persistentes con seguimiento real</p>
        </div>
        <div className="flex items-center gap-2">
          {state === "running" && (
            <span className="flex items-center gap-1.5 px-3 py-1 bg-indigo-500/10 text-indigo-400 border border-indigo-500/20 rounded-full text-xs font-semibold animate-pulse">
              <RefreshCw size={14} className="animate-spin" /> En progreso ({progress}%)
            </span>
          )}
          {state === "succeeded" && (
            <span className="flex items-center gap-1.5 px-3 py-1 bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 rounded-full text-xs font-semibold">
              <CheckCircle2 size={14} /> Listo (100%)
            </span>
          )}
          {state === "failed" && (
            <span className="flex items-center gap-1.5 px-3 py-1 bg-red-500/10 text-red-400 border border-red-500/20 rounded-full text-xs font-semibold">
              <XCircle size={14} /> Fallido
            </span>
          )}
          {state === "compensating" && (
            <span className="flex items-center gap-1.5 px-3 py-1 bg-amber-500/10 text-amber-400 border border-amber-500/20 rounded-full text-xs font-semibold">
              <AlertTriangle size={14} /> Reversión en curso
            </span>
          )}
        </div>
      </div>

      <div className="w-full bg-slate-950 h-2 rounded-full overflow-hidden mb-8 border border-slate-800">
        <div
          className={`h-full transition-all duration-500 ${
            state === "failed" ? "bg-red-500" : state === "succeeded" ? "bg-emerald-500" : "bg-indigo-500"
          }`}
          style={{ width: `${progress}%` }}
        />
      </div>

      <div className="space-y-6">
        {steps.map((st, idx) => {
          const status = getStepStatus(idx)
          return (
            <div key={idx} className="flex items-start gap-4">
              <div className="mt-0.5">
                {status === "completed" && <CheckCircle2 className="text-emerald-400" size={20} />}
                {status === "in_progress" && <RefreshCw className="text-indigo-400 animate-spin" size={20} />}
                {status === "error" && <XCircle className="text-red-400" size={20} />}
                {status === "pending" && <Clock className="text-slate-600" size={20} />}
              </div>
              <div className="flex-1">
                <div className="flex justify-between items-center">
                  <h3 className={`text-sm font-semibold ${
                    status === "completed" ? "text-slate-100" : status === "in_progress" ? "text-indigo-300" : status === "error" ? "text-red-400" : "text-slate-500"
                  }`}>
                    {st.title}
                  </h3>
                  {status === "in_progress" && (
                    <span className="text-xs text-indigo-400 font-mono">{currentStep}</span>
                  )}
                </div>
                <p className="text-xs text-slate-400 mt-0.5">{st.desc}</p>
              </div>
            </div>
          )
        })}
      </div>

      {errorMessage && (
        <div className="mt-6 p-4 bg-red-950/40 border border-red-800/80 rounded-xl text-red-200 text-xs space-y-1">
          <span className="font-semibold flex items-center gap-1.5">
            <AlertTriangle size={15} /> Detalle del error:
          </span>
          <p className="font-mono">{errorMessage}</p>
        </div>
      )}
    </div>
  )
}