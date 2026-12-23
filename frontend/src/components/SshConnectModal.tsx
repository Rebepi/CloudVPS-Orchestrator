import React, { useState } from "react"
import { Terminal, Copy, Check, X, Shield, ExternalLink } from "lucide-react"

interface Props {
  isOpen: boolean
  onClose: () => void
  instanceName: string
  sshPort: number | null
  sshUser?: string
  ipAddress?: string
}

export const SshConnectModal: React.FC<Props> = ({
  isOpen,
  onClose,
  instanceName,
  sshPort,
  sshUser = "vpsuser",
  ipAddress = "127.0.0.1"
}) => {
  const [activeTab, setActiveTab] = useState<"terminal" | "putty" | "keys">("terminal")
  const [copied, setCopied] = useState<string | null>(null)

  if (!isOpen) return null

  const sshCommand = sshPort ? `ssh -p ${sshPort} ${sshUser}@${ipAddress}` : ""

  const handleCopy = (text: string, id: string) => {
    navigator.clipboard.writeText(text)
    setCopied(id)
    setTimeout(() => setCopied(null), 2000)
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/75 backdrop-blur-md animate-in fade-in duration-200"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg glass-card rounded-3xl overflow-hidden shadow-2xl border border-white/[0.12] animate-in zoom-in-95 duration-200"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="p-6 border-b border-white/[0.08] flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-indigo-500/15 border border-indigo-500/30 text-indigo-400 flex items-center justify-center shadow-lg shadow-indigo-500/10">
              <Terminal size={20} />
            </div>
            <div>
              <h3 className="text-base font-bold text-slate-100">Conectar por SSH</h3>
              <p className="text-xs text-slate-400 font-mono mt-0.5">{instanceName}</p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:text-white rounded-xl hover:bg-slate-800 transition-colors"
          >
            <X size={18} />
          </button>
        </div>

        <div className="p-6 space-y-5">
          <div className="flex p-1 rounded-2xl bg-slate-950/70 border border-white/[0.08]">
            <button
              onClick={() => setActiveTab("terminal")}
              className={`flex-1 py-1.5 rounded-xl text-xs font-semibold transition-all ${
                activeTab === "terminal"
                  ? "bg-indigo-600/30 text-indigo-300 border border-indigo-500/30 shadow-sm"
                  : "text-slate-400 hover:text-slate-200"
              }`}
            >
              Linux / macOS / PowerShell
            </button>
            <button
              onClick={() => setActiveTab("putty")}
              className={`flex-1 py-1.5 rounded-xl text-xs font-semibold transition-all ${
                activeTab === "putty"
                  ? "bg-indigo-600/30 text-indigo-300 border border-indigo-500/30 shadow-sm"
                  : "text-slate-400 hover:text-slate-200"
              }`}
            >
              PuTTY / Windows
            </button>
            <button
              onClick={() => setActiveTab("keys")}
              className={`flex-1 py-1.5 rounded-xl text-xs font-semibold transition-all ${
                activeTab === "keys"
                  ? "bg-indigo-600/30 text-indigo-300 border border-indigo-500/30 shadow-sm"
                  : "text-slate-400 hover:text-slate-200"
              }`}
            >
              Autenticación
            </button>
          </div>

          {activeTab === "terminal" && (
            <div className="space-y-4">
              <div>
                <label className="text-xs font-semibold text-slate-300 block mb-1.5">
                  Comando SSH directo:
                </label>
                <div className="p-3 bg-slate-950/90 border border-white/[0.08] rounded-2xl flex items-center justify-between font-mono text-xs text-emerald-400">
                  <span className="truncate mr-2">{sshCommand || "Puerto no asignado aún"}</span>
                  {sshCommand && (
                    <button
                      onClick={() => handleCopy(sshCommand, "cmd")}
                      className="p-1.5 hover:text-white text-slate-400 hover:bg-slate-800 rounded-lg transition-colors flex-shrink-0"
                      title="Copiar comando"
                    >
                      {copied === "cmd" ? <Check size={16} className="text-emerald-400" /> : <Copy size={16} />}
                    </button>
                  )}
                </div>
              </div>

              <div className="p-4 rounded-2xl bg-indigo-500/10 border border-indigo-500/20 text-xs text-slate-300 space-y-1.5">
                <p className="font-semibold text-indigo-200 flex items-center gap-1.5">
                  <Shield size={14} className="text-indigo-400" />
                  Instrucciones de conexión:
                </p>
                <p className="text-slate-400 leading-relaxed text-[11px]">
                  Pega el comando en tu terminal (Linux, macOS, WSL o PowerShell en Windows 10/11). Si configuraste llaves SSH al crear la instancia, el acceso se realizará sin contraseña.
                </p>
              </div>
            </div>
          )}

          {activeTab === "putty" && (
            <div className="space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div className="p-3 bg-slate-950/80 rounded-2xl border border-white/[0.08]">
                  <span className="text-slate-500 block mb-1 text-[11px]">Host Name / IP</span>
                  <span className="font-mono font-bold text-slate-200">{ipAddress}</span>
                </div>
                <div className="p-3 bg-slate-950/80 rounded-2xl border border-white/[0.08]">
                  <span className="text-slate-500 block mb-1 text-[11px]">Port (Puerto)</span>
                  <span className="font-mono font-bold text-indigo-400">{sshPort || "Pendiente"}</span>
                </div>
              </div>
              <div className="p-3 bg-slate-950/80 rounded-2xl border border-white/[0.08]">
                <span className="text-slate-500 block mb-1 text-[11px]">Usuario por defecto</span>
                <span className="font-mono font-bold text-slate-200">{sshUser}</span>
              </div>
            </div>
          )}

          {activeTab === "keys" && (
            <div className="space-y-3 text-xs text-slate-300">
              <p className="text-slate-400 leading-relaxed text-[11px]">
                La autenticación se realiza de manera segura mediante las llaves públicas inyectadas vía cloud-init al momento del aprovisionamiento.
              </p>
              <div className="p-3 rounded-2xl bg-slate-950/80 border border-white/[0.08] flex items-center justify-between font-mono text-[11px]">
                <span>Usuario SSH:</span>
                <span className="text-indigo-300 font-bold">{sshUser}</span>
              </div>
              <div className="p-3 rounded-2xl bg-slate-950/80 border border-white/[0.08] flex items-center justify-between font-mono text-[11px]">
                <span>Puerto asignado:</span>
                <span className="text-emerald-400 font-bold">{sshPort ? `${sshPort} (TCP)` : "Sin puerto"}</span>
              </div>
            </div>
          )}
        </div>

        <div className="p-4 bg-slate-950/60 border-t border-white/[0.06] flex items-center justify-end">
          <button
            onClick={onClose}
            className="px-5 py-2 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-xl text-xs font-semibold transition-colors"
          >
            Cerrar
          </button>
        </div>
      </div>
    </div>
  )
}