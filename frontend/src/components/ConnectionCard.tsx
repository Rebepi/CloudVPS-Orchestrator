import React, { useState } from "react"
import { ConnectionInfo } from "../lib/api"
import { Terminal, Copy, Check, ShieldCheck, Globe, Server, Key, Lock } from "lucide-react"

interface Props {
  info: ConnectionInfo
  instanceId?: number
}

export const ConnectionCard: React.FC<Props> = ({ info, instanceId }) => {
  const [copiedKey, setCopiedKey] = useState<string | null>(null)
  const [platformTab, setPlatformTab] = useState<"powershell" | "cmd" | "linux">("powershell")

  const copyToClipboard = (text: string, key: string) => {
    navigator.clipboard.writeText(text)
    setCopiedKey(key)
    setTimeout(() => setCopiedKey(null), 2000)
  }

  const host = info.host_ip || (typeof window !== "undefined" ? window.location.hostname : "localhost")
  const port = info.ssh_port || 22
  const user = info.ssh_user || "vpsuser"

  const psCommand = `ssh -i "$HOME\\Downloads\\tu-llave-private.pem" -p ${port} ${user}@${host}`
  const cmdCommand = `ssh -i "%USERPROFILE%\\Downloads\\tu-llave-private.pem" -p ${port} ${user}@${host}`
  const linuxCommand = `ssh -i ~/Downloads/tu-llave-private.pem -p ${port} ${user}@${host}`

  const currentPemCmd = platformTab === "powershell" ? psCommand : platformTab === "cmd" ? cmdCommand : linuxCommand

  return (
    <div className="bg-slate-900/80 border border-slate-800 rounded-2xl p-6 backdrop-blur-md space-y-6">
      <div className="flex items-center justify-between border-b border-slate-800 pb-4">
        <div className="flex items-center gap-3">
          <div className="p-2.5 bg-indigo-500/10 text-indigo-400 rounded-xl">
            <Terminal size={22} />
          </div>
          <div>
            <h2 className="text-lg font-bold text-slate-100">Acceso y Conexión SSH</h2>
            <p className="text-xs text-slate-400">Modalidades verificadas para terminal</p>
          </div>
        </div>
        {info.host_fingerprint && (
          <div className="flex items-center gap-1.5 px-3 py-1 bg-emerald-500/10 border border-emerald-500/20 text-emerald-400 rounded-full text-xs font-mono">
            <ShieldCheck size={14} />
            <span>Huella verificada</span>
          </div>
        )}
      </div>

      {instanceId && (
        <div className="p-4 bg-gradient-to-r from-indigo-950/40 via-purple-950/20 to-slate-900 border border-indigo-500/30 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-lg">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <span className="flex h-2 w-2 relative">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500"></span>
              </span>
              <h3 className="text-sm font-bold text-slate-100">Consola Web SSH Interactiva</h3>
              <span className="px-2 py-0.5 rounded-full text-[10px] bg-emerald-500/20 text-emerald-300 font-semibold border border-emerald-500/30">
                Sin descargas ni puertos
              </span>
            </div>
            <p className="text-xs text-slate-400">
              Conéctate directamente desde cualquier navegador en pantalla completa con soporte total de comandos Linux.
            </p>
          </div>
          <button
            onClick={() => window.open(`/?tab=terminal&id=${instanceId}`, "_blank", "noopener,noreferrer")}
            className="flex items-center justify-center gap-2 px-4 py-2.5 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl text-xs font-bold shadow-lg shadow-indigo-600/30 transition-all border border-indigo-400/40 shrink-0 cursor-pointer"
          >
            <Terminal size={15} />
            <span>Abrir Terminal Web</span>
          </button>
        </div>
      )}

      <div className="space-y-4">
        <div className="p-4 bg-indigo-950/30 border border-indigo-500/30 rounded-xl space-y-3 shadow-lg shadow-indigo-950/20">
          <div className="flex flex-wrap justify-between items-center gap-2">
            <div className="flex items-center gap-2">
              <Key size={15} className="text-indigo-400" />
              <span className="text-xs font-bold text-indigo-200">Comando Listo para Terminal</span>
              <span className="px-2 py-0.5 rounded-full text-[10px] bg-indigo-500/20 text-indigo-300 font-semibold border border-indigo-500/30">
                Con Llave .pem
              </span>
            </div>

            <div className="flex items-center bg-slate-950 p-0.5 rounded-lg border border-slate-800 text-[11px]">
              <button
                type="button"
                onClick={() => setPlatformTab("powershell")}
                className={`px-2.5 py-1 rounded-md font-medium transition-all ${
                  platformTab === "powershell"
                    ? "bg-indigo-600 text-white shadow-sm"
                    : "text-slate-400 hover:text-slate-200"
                }`}
              >
                PowerShell (Windows)
              </button>
              <button
                type="button"
                onClick={() => setPlatformTab("cmd")}
                className={`px-2.5 py-1 rounded-md font-medium transition-all ${
                  platformTab === "cmd"
                    ? "bg-indigo-600 text-white shadow-sm"
                    : "text-slate-400 hover:text-slate-200"
                }`}
              >
                CMD
              </button>
              <button
                type="button"
                onClick={() => setPlatformTab("linux")}
                className={`px-2.5 py-1 rounded-md font-medium transition-all ${
                  platformTab === "linux"
                    ? "bg-indigo-600 text-white shadow-sm"
                    : "text-slate-400 hover:text-slate-200"
                }`}
              >
                Mac / Linux
              </button>
            </div>
          </div>

          <div className="relative group">
            <div className="bg-slate-950/95 border border-slate-800 rounded-xl p-3 font-mono text-xs sm:text-sm text-emerald-400 select-all overflow-x-auto pr-24">
              <code>{currentPemCmd}</code>
            </div>
            <button
              onClick={() => copyToClipboard(currentPemCmd, "pem")}
              className="absolute right-2 top-1/2 -translate-y-1/2 px-3 py-1.5 bg-indigo-600 hover:bg-indigo-500 text-white rounded-lg text-xs font-semibold shadow-md shadow-indigo-600/30 flex items-center gap-1.5 transition-all active:scale-95"
            >
              {copiedKey === "pem" ? <Check size={13} className="text-emerald-300" /> : <Copy size={13} />}
              <span>{copiedKey === "pem" ? "¡Copiado!" : "Copiar"}</span>
            </button>
          </div>

          <p className="text-[11px] text-slate-400 leading-relaxed">
            Solo abre tu terminal, pega el comando y presiona Enter. Si tu archivo .pem tiene otro nombre, cambia solo <span className="font-mono text-indigo-300">tu-llave-private.pem</span>.
          </p>
        </div>

        <div>
          <div className="flex justify-between items-center mb-1.5">
            <span className="text-xs font-semibold text-slate-300 flex items-center gap-1.5">
              <Server size={14} className="text-indigo-400" /> Opción 1: Conexión Directa / LAN (Puerto {info.ssh_port})
            </span>
            <button
              onClick={() => copyToClipboard(info.direct_ssh_command, "direct")}
              className="text-xs text-slate-400 hover:text-indigo-400 flex items-center gap-1 transition-colors"
            >
              {copiedKey === "direct" ? <Check size={14} className="text-emerald-400" /> : <Copy size={14} />}
              <span>{copiedKey === "direct" ? "Copiado" : "Copiar"}</span>
            </button>
          </div>
          <div className="bg-slate-950 border border-slate-800 rounded-xl p-3 font-mono text-sm text-emerald-400 flex justify-between items-center select-all">
            <code>{info.direct_ssh_command}</code>
          </div>
        </div>

        {info.cloudflare_ssh_command && (
          <div>
            <div className="flex justify-between items-center mb-1.5">
              <span className="text-xs font-semibold text-slate-300 flex items-center gap-1.5">
                <Globe size={14} className="text-sky-400" /> Opción 2: Cloudflare Access SSH (Sin exponer IP/Puerto)
              </span>
              <button
                onClick={() => copyToClipboard(info.cloudflare_ssh_command!, "cf")}
                className="text-xs text-slate-400 hover:text-sky-400 flex items-center gap-1 transition-colors"
              >
                {copiedKey === "cf" ? <Check size={14} className="text-emerald-400" /> : <Copy size={14} />}
                <span>{copiedKey === "cf" ? "Copiado" : "Copiar"}</span>
              </button>
            </div>
            <div className="bg-slate-950 border border-slate-800 rounded-xl p-3 font-mono text-sm text-sky-400 flex justify-between items-center select-all">
              <code>{info.cloudflare_ssh_command}</code>
            </div>
          </div>
        )}

        <div>
          <div className="flex justify-between items-center mb-1.5">
            <span className="text-xs font-semibold text-slate-300">
              Configuración recomendada ~/.ssh/config:
            </span>
            <button
              onClick={() => copyToClipboard(info.ssh_config_snippet, "config")}
              className="text-xs text-slate-400 hover:text-indigo-400 flex items-center gap-1 transition-colors"
            >
              {copiedKey === "config" ? <Check size={14} className="text-emerald-400" /> : <Copy size={14} />}
              <span>{copiedKey === "config" ? "Copiado" : "Copiar bloque"}</span>
            </button>
          </div>
          <pre className="bg-slate-950 border border-slate-800 rounded-xl p-3.5 font-mono text-xs text-slate-300 overflow-x-auto select-all leading-relaxed">
            {info.ssh_config_snippet}
          </pre>
        </div>

        {info.host_fingerprint && (
          <div className="p-3 bg-slate-950/60 border border-slate-800/80 rounded-xl text-xs space-y-1">
            <span className="text-slate-400 block font-semibold">Huella SHA256 del servidor Linux:</span>
            <code className="text-slate-300 font-mono select-all block text-xs">{info.host_fingerprint}</code>
          </div>
        )}
      </div>
    </div>
  )
}