import React, { useEffect, useRef, useState, useCallback } from "react"
import { Terminal } from "@xterm/xterm"
import { FitAddon } from "@xterm/addon-fit"
import "@xterm/xterm/css/xterm.css"
import {
  Terminal as TerminalIcon,
  Maximize2,
  Minimize2,
  RefreshCw,
  Trash2,
  X,
  Upload,
  Key,
  Shield,
  AlertCircle
} from "lucide-react"
import { api, Instance } from "../lib/api"

interface WebTerminalProps {
  instanceId: number
  onBack?: () => void
}

export const WebTerminalPage: React.FC<WebTerminalProps> = ({ instanceId, onBack }) => {
  const terminalRef = useRef<HTMLDivElement | null>(null)
  const xtermInstance = useRef<Terminal | null>(null)
  const fitAddonRef = useRef<FitAddon | null>(null)
  const wsRef = useRef<WebSocket | null>(null)

  const [instance, setInstance] = useState<Instance | null>(null)
  const [connStatus, setConnStatus] = useState<"connecting" | "connected" | "disconnected" | "error" | "key_required">("connecting")
  const [statusMsg, setStatusMsg] = useState<string>("Iniciando conexión SSH...")
  const [isFullscreen, setIsFullscreen] = useState(false)
  const [manualPemKey, setManualPemKey] = useState<string>("")
  const [keyInputVisible, setKeyInputVisible] = useState(false)

  const sendResize = useCallback((cols: number, rows: number) => {
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: "resize", cols, rows }))
    }
  }, [])

  const connectWebSocket = useCallback((customPem?: string) => {
    if (wsRef.current) {
      wsRef.current.close()
      wsRef.current = null
    }

    setConnStatus("connecting")
    setStatusMsg("Estableciendo túnel seguro...")

    const protocol = window.location.protocol === "https:" ? "wss:" : "ws:"
    const cols = xtermInstance.current ? xtermInstance.current.cols : 100
    const rows = xtermInstance.current ? xtermInstance.current.rows : 30
    const host = window.location.host
    const wsUrl = `${protocol}//${host}/api/v1/instances/${instanceId}/terminal/ws?cols=${cols}&rows=${rows}`

    const ws = new WebSocket(wsUrl)
    ws.binaryType = "arraybuffer"
    wsRef.current = ws

    ws.onopen = () => {
      setStatusMsg("Autenticando sesión SSH...")
      const term = xtermInstance.current
      if (term) {
        term.focus()
      }
      const storedKey = customPem || localStorage.getItem(`vps_pem_${instanceId}`) || localStorage.getItem("vps_last_generated_pem")
      if (storedKey) {
        ws.send(JSON.stringify({ type: "key", pem: storedKey }))
      }
    }

    ws.onmessage = (event) => {
      const term = xtermInstance.current
      if (event.data instanceof ArrayBuffer) {
        if (term) {
          term.write(new Uint8Array(event.data))
        }
        return
      }

      if (typeof event.data === "string") {
        if (event.data.startsWith("{") && event.data.endsWith("}")) {
          try {
            const data = JSON.parse(event.data)
            if (data.type === "connected") {
              setConnStatus("connected")
              setStatusMsg(`Conectado como ${data.ssh_user || "vpsuser"}`)
              setKeyInputVisible(false)
              if (term) {
                term.focus()
              }
              return
            }
            if (data.type === "key_required") {
              setConnStatus("key_required")
              setStatusMsg("Se requiere llave privada .pem para esta máquina.")
              setKeyInputVisible(true)
              return
            }
            if (data.type === "error") {
              setStatusMsg(data.message || "Error en la terminal")
              setConnStatus("error")
              if (term) {
                term.writeln(`\r\n\x1b[31m[Error] ${data.message}\x1b[0m\r\n`)
              }
              return
            }
            if (data.type === "status") {
              setStatusMsg(data.message || "Conectando...")
              return
            }
          } catch {
          }
        }

        if (term) {
          term.write(event.data)
        }
      }
    }

    ws.onclose = () => {
      setConnStatus("disconnected")
      setStatusMsg("Sesión terminada.")
      const term = xtermInstance.current
      if (term) {
        term.writeln("\r\n\x1b[33m[Conexión cerrada por el servidor]\x1b[0m\r\n")
      }
    }

    ws.onerror = () => {
      setConnStatus("error")
      setStatusMsg("Fallo al conectar con el servidor.")
    }
  }, [instanceId])

  useEffect(() => {
    let isMounted = true

    api.instances.get(instanceId)
      .then((data) => {
        if (isMounted) setInstance(data)
      })
      .catch(() => {})

    return () => {
      isMounted = false
    }
  }, [instanceId])

  useEffect(() => {
    if (!terminalRef.current) return

    const term = new Terminal({
      cursorBlink: true,
      cursorStyle: "block",
      fontFamily: "'JetBrains Mono', 'Fira Code', Menlo, Monaco, Consolas, monospace",
      fontSize: 14,
      lineHeight: 1.25,
      theme: {
        background: "#080c1e",
        foreground: "#f8fafc",
        cursor: "#6366f1",
        cursorAccent: "#ffffff",
        selectionBackground: "rgba(99, 102, 241, 0.4)",
        black: "#050816",
        red: "#ef4444",
        green: "#10b981",
        yellow: "#f59e0b",
        blue: "#3b82f6",
        magenta: "#ec4899",
        cyan: "#06b6d4",
        white: "#e2e8f0",
        brightBlack: "#475569",
        brightRed: "#f87171",
        brightGreen: "#34d399",
        brightYellow: "#fbbf24",
        brightBlue: "#60a5fa",
        brightMagenta: "#f472b6",
        brightCyan: "#22d3ee",
        brightWhite: "#ffffff",
      }
    })

    const fitAddon = new FitAddon()
    term.loadAddon(fitAddon)
    term.open(terminalRef.current)
    fitAddon.fit()

    xtermInstance.current = term
    fitAddonRef.current = fitAddon

    term.onData((data) => {
      if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
        wsRef.current.send(data)
      }
    })

    term.onBinary((data) => {
      if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
        const buffer = new Uint8Array(data.length)
        for (let i = 0; i < data.length; i++) {
          buffer[i] = data.charCodeAt(i) & 255
        }
        wsRef.current.send(buffer.buffer)
      }
    })

    const handleResize = () => {
      try {
        fitAddon.fit()
        sendResize(term.cols, term.rows)
      } catch {}
    }

    window.addEventListener("resize", handleResize)
    connectWebSocket()

    return () => {
      window.removeEventListener("resize", handleResize)
      if (wsRef.current) {
        wsRef.current.close()
        wsRef.current = null
      }
      term.dispose()
      xtermInstance.current = null
      fitAddonRef.current = null
    }
  }, [connectWebSocket, sendResize])

  const toggleFullscreen = () => {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen().then(() => {
        setIsFullscreen(true)
        setTimeout(() => fitAddonRef.current?.fit(), 150)
      }).catch(() => {})
    } else {
      document.exitFullscreen().then(() => {
        setIsFullscreen(false)
        setTimeout(() => fitAddonRef.current?.fit(), 150)
      }).catch(() => {})
    }
  }

  const handleClearScreen = () => {
    if (xtermInstance.current) {
      xtermInstance.current.clear()
      xtermInstance.current.focus()
    }
  }

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    const reader = new FileReader()
    reader.onload = (event) => {
      const content = event.target?.result as string
      if (content) {
        setManualPemKey(content)
        try {
          localStorage.setItem(`vps_pem_${instanceId}`, content)
        } catch {}
      }
    }
    reader.readAsText(file)
  }

  const handleConnectWithKey = (e: React.FormEvent) => {
    e.preventDefault()
    if (!manualPemKey.trim()) return
    try {
      localStorage.setItem(`vps_pem_${instanceId}`, manualPemKey.trim())
    } catch {}
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: "key", pem: manualPemKey.trim() }))
    } else {
      connectWebSocket(manualPemKey.trim())
    }
  }

  return (
    <div className="flex flex-col h-screen w-screen bg-[#060919] text-slate-100 overflow-hidden font-sans select-none">
      <header className="h-12 bg-slate-900/90 border-b border-slate-800/80 px-4 flex items-center justify-between z-10 backdrop-blur-md">
        <div className="flex items-center gap-3">
          <div className="p-1.5 bg-indigo-500/10 text-indigo-400 rounded-lg border border-indigo-500/20">
            <TerminalIcon size={16} />
          </div>
          <div className="flex items-center gap-2">
            <span className="font-semibold text-sm text-slate-200">
              {instance?.name || `VPS #${instanceId}`}
            </span>
            <span className="text-xs text-slate-500 font-mono">
              ({instance?.ssh_user || "vpsuser"}:22)
            </span>
          </div>

          <div className="flex items-center gap-2 ml-3 px-2.5 py-1 bg-slate-950/60 rounded-full border border-slate-800 text-xs">
            <span className={`w-2 h-2 rounded-full ${
              connStatus === "connected" ? "bg-emerald-400 animate-pulse" :
              connStatus === "connecting" ? "bg-amber-400 animate-ping" :
              connStatus === "key_required" ? "bg-indigo-400" :
              "bg-red-400"
            }`} />
            <span className="text-[11px] text-slate-400">{statusMsg}</span>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {connStatus === "key_required" && !keyInputVisible && (
            <button
              onClick={() => setKeyInputVisible(true)}
              className="flex items-center gap-1.5 px-2.5 py-1 bg-indigo-600/30 hover:bg-indigo-600/50 text-indigo-300 border border-indigo-500/40 rounded-lg text-xs font-medium transition-colors"
            >
              <Key size={13} />
              <span>Proporcionar Llave</span>
            </button>
          )}

          <button
            onClick={() => connectWebSocket()}
            className="p-1.5 text-slate-400 hover:text-slate-200 hover:bg-slate-800 rounded-lg transition-colors"
            title="Reconectar"
          >
            <RefreshCw size={15} className={connStatus === "connecting" ? "animate-spin" : ""} />
          </button>

          <button
            onClick={handleClearScreen}
            className="p-1.5 text-slate-400 hover:text-slate-200 hover:bg-slate-800 rounded-lg transition-colors"
            title="Limpiar pantalla"
          >
            <Trash2 size={15} />
          </button>

          <button
            onClick={toggleFullscreen}
            className="p-1.5 text-slate-400 hover:text-slate-200 hover:bg-slate-800 rounded-lg transition-colors"
            title={isFullscreen ? "Salir de pantalla completa" : "Pantalla completa"}
          >
            {isFullscreen ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
          </button>

          <button
            onClick={() => {
              if (onBack) {
                onBack()
              } else if (window.opener) {
                window.close()
              } else {
                window.location.href = `/?tab=instance-detail&id=${instanceId}`
              }
            }}
            className="p-1.5 text-slate-400 hover:text-red-400 hover:bg-slate-800 rounded-lg transition-colors ml-1"
            title="Cerrar terminal"
          >
            <X size={16} />
          </button>
        </div>
      </header>

      {keyInputVisible && (
        <div className="absolute inset-0 bg-slate-950/80 backdrop-blur-md z-30 flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-800 rounded-2xl max-w-lg w-full p-6 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between pb-3 border-b border-slate-800">
              <div className="flex items-center gap-2 text-indigo-400">
                <Key size={18} />
                <h3 className="font-bold text-slate-100 text-sm">Autenticación SSH con Llave Privada</h3>
              </div>
              <button
                onClick={() => setKeyInputVisible(false)}
                className="text-slate-400 hover:text-slate-200"
              >
                <X size={16} />
              </button>
            </div>

            <p className="text-xs text-slate-400 leading-relaxed">
              Sube o arrastra el archivo <span className="font-mono text-indigo-300">.pem</span> que descargaste al crear tu instancia para autenticar la consola de terminal.
            </p>

            <form onSubmit={handleConnectWithKey} className="space-y-4">
              <label className="border-2 border-dashed border-slate-700 hover:border-indigo-500 rounded-xl p-4 flex flex-col items-center justify-center gap-2 cursor-pointer transition-colors bg-slate-950/40">
                <Upload size={24} className="text-slate-400" />
                <span className="text-xs text-slate-300 font-medium">Seleccionar archivo .pem</span>
                <span className="text-[10px] text-slate-500 font-mono">o arrástralo aquí</span>
                <input
                  type="file"
                  accept=".pem,.key,text/plain"
                  onChange={handleFileUpload}
                  className="hidden"
                />
              </label>

              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">
                  O pega el contenido de la clave privada:
                </label>
                <textarea
                  value={manualPemKey}
                  onChange={(e) => setManualPemKey(e.target.value)}
                  placeholder="-----BEGIN OPENSSH PRIVATE KEY-----..."
                  rows={4}
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl p-3 text-xs font-mono text-slate-200 focus:outline-none focus:border-indigo-500 resize-none"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setKeyInputVisible(false)}
                  className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-xl text-xs font-semibold"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={!manualPemKey.trim()}
                  className="px-4 py-2 bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white rounded-xl text-xs font-semibold shadow-lg shadow-indigo-600/20"
                >
                  Conectar Terminal
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <div className="flex-1 w-full h-[calc(100vh-3rem)] p-2 relative bg-[#080c1e]">
        <div ref={terminalRef} className="w-full h-full select-text" />
      </div>
    </div>
  )
}