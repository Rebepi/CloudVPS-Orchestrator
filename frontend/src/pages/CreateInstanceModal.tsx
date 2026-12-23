import React, { useState, useEffect, useRef, useMemo } from "react"
import { api, Image, SshKey, CapacityQuote, CapacityBreakdown, ConnectionInfo } from "../lib/api"
import { generateOpenSshKeyPair } from "../lib/sshUtils"
import { InfoTooltip } from "../components/InfoTooltip"
import {
  Server, ArrowRight, ArrowLeft, Check, AlertCircle, Key, Plus, RefreshCw,
  HardDrive, Cpu, MemoryStick, ShieldCheck, Dices, Copy, CheckCircle2,
  Clock, Sparkles, Layers, SlidersHorizontal, Terminal, X,
  Info, AlertTriangle, Shield, CheckCheck, Laptop, Lock, ExternalLink, Mail
} from "lucide-react"

interface NodeOption {
  id: number
  hostname: string
  status: string
}

interface PoolOption {
  id: number
  name: string
  path: string
}

interface Props {
  onSuccess: (instanceId: number) => void
  onCancel: () => void
  onNavigateTab?: (tab: string) => void
}

interface ToastMessage {
  id: string
  text: string
  type: "success" | "info" | "warning"
}

export const CreateInstanceModal: React.FC<Props> = ({ onSuccess, onCancel, onNavigateTab }) => {
  const [step, setStep] = useState(1)
  const [name, setName] = useState("vps-" + Math.random().toString(36).substring(2, 7))
  const [images, setImages] = useState<Image[]>([])
  const [selectedImageId, setSelectedImageId] = useState<number>(1)
  const [nodes, setNodes] = useState<NodeOption[]>([])
  const [selectedNodeId, setSelectedNodeId] = useState<number | null>(null)
  const [pools, setPools] = useState<PoolOption[]>([])
  const [selectedPoolId, setSelectedPoolId] = useState<number | null>(null)
  const [nodeCapacity, setNodeCapacity] = useState<CapacityBreakdown | null>(null)

  const [selectedPreset, setSelectedPreset] = useState<"starter" | "standard" | "pro" | "custom">("standard")
  const [vcpu, setVcpu] = useState<number>(2)
  const [memoryGib, setMemoryGib] = useState<number>(4)
  const [diskGib, setDiskGib] = useState<number>(40)

  const [sshKeys, setSshKeys] = useState<SshKey[]>([])
  const [selectedKeyId, setSelectedKeyId] = useState<number | null>(null)
  const [quote, setQuote] = useState<CapacityQuote | null>(null)
  const [loadingQuote, setLoadingQuote] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [deploymentPhase, setDeploymentPhase] = useState<number>(0)
  const [createdInstanceId, setCreatedInstanceId] = useState<number | null>(null)
  const [error, setError] = useState<string | null>(null)

  const [newKeyName, setNewKeyName] = useState("")
  const [newKeyPublic, setNewKeyPublic] = useState("")
  const [showAddKey, setShowAddKey] = useState(false)
  const [showCancelConfirm, setShowCancelConfirm] = useState(false)
  const [copiedField, setCopiedField] = useState<string | null>(null)
  const [toasts, setToasts] = useState<ToastMessage[]>([])
  const [generatingKey, setGeneratingKey] = useState(false)
  const [sendKeyByEmail, setSendKeyByEmail] = useState(true)
  const [lastGeneratedPem, setLastGeneratedPem] = useState<string | null>(null)
  const [emailRecipient, setEmailRecipient] = useState<string | null>(null)
  const [sendingEmail, setSendingEmail] = useState(false)
  const [createdConnection, setCreatedConnection] = useState<ConnectionInfo | null>(null)
  const [connTab, setConnTab] = useState<"powershell" | "cmd" | "linux">("powershell")
  const [copiedCommand, setCopiedCommand] = useState(false)

  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const addToast = (text: string, type: "success" | "info" | "warning" = "info") => {
    const id = Math.random().toString(36).substring(2, 9)
    setToasts(prev => [...prev, { id, text, type }])
    setTimeout(() => {
      setToasts(prev => prev.filter(t => t.id !== id))
    }, 3200)
  }

  const handleCopy = (text: string, id: string, message = "Copiado al portapapeles") => {
    navigator.clipboard.writeText(text)
    setCopiedField(id)
    addToast(message, "info")
    setTimeout(() => setCopiedField(null), 2000)
  }

  const generateRandomName = () => {
    const prefixes = ["vps", "server", "vm", "node", "core", "cloud"]
    const randPrefix = prefixes[Math.floor(Math.random() * prefixes.length)]
    const randSuffix = Math.random().toString(36).substring(2, 7)
    const newName = `${randPrefix}-${randSuffix}`
    setName(newName)
    addToast("Nombre de instancia regenerado", "info")
  }

  const nameValidation = useMemo(() => {
    const clean = name.trim().toLowerCase()
    if (!clean) return { valid: false, message: "El nombre no puede estar vacío" }
    if (clean.length < 3) return { valid: false, message: "Mínimo 3 caracteres" }
    if (clean.length > 40) return { valid: false, message: "Máximo 40 caracteres" }
    if (!/^[a-z0-9][a-z0-9-]*[a-z0-9]$/.test(clean)) {
      return { valid: false, message: "Solo minúsculas, números y guiones (sin guiones al inicio o final)" }
    }
    return { valid: true, message: "Nombre válido y disponible" }
  }, [name])

  useEffect(() => {
    const loadPrerequisites = async () => {
      try {
        const [imgs, keys, nodeList, cap] = await Promise.all([
          api.images.list(),
          api.sshKeys.list(),
          api.nodes.list(),
          api.capacity.get().catch(() => null)
        ])
        setImages(imgs)
        if (imgs.length > 0) setSelectedImageId(imgs[0].id)
        setSshKeys(keys)
        if (keys.length > 0) setSelectedKeyId(keys[0].id)
        if (cap) setNodeCapacity(cap)

        const activeNodes = nodeList.filter((n: any) => n.status !== "offline")
        setNodes(activeNodes)
        if (activeNodes.length > 0) {
          setSelectedNodeId(activeNodes[0].id)
          const pList = await api.nodes.pools(activeNodes[0].id)
          setPools(pList)
          if (pList.length > 0) setSelectedPoolId(pList[0].id)
        }
      } catch (err: any) {
        setError(err.message || "Error al cargar recursos de aprovisionamiento")
      }
    }
    loadPrerequisites()
  }, [])

  useEffect(() => {
    if (!selectedNodeId) return
    const loadPools = async () => {
      try {
        const pList = await api.nodes.pools(selectedNodeId)
        setPools(pList)
        if (pList.length > 0) setSelectedPoolId(pList[0].id)
        else setSelectedPoolId(null)
      } catch {}
    }
    loadPools()
  }, [selectedNodeId])

  useEffect(() => {
    if (!selectedNodeId) return
    if (debounceRef.current) clearTimeout(debounceRef.current)
    debounceRef.current = setTimeout(async () => {
      setLoadingQuote(true)
      try {
        const q = await api.capacity.quote({
          node_id: selectedNodeId,
          storage_pool_id: selectedPoolId ?? undefined,
          vcpu,
          memory_gib: memoryGib,
          disk_gib: diskGib
        })
        setQuote(q)
      } catch {
        setQuote(null)
      } finally {
        setLoadingQuote(false)
      }
    }, 350)
    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current)
    }
  }, [vcpu, memoryGib, diskGib, selectedNodeId, selectedPoolId])

  const applyPreset = (preset: "starter" | "standard" | "pro" | "custom") => {
    setSelectedPreset(preset)
    if (preset === "starter") {
      setVcpu(1)
      setMemoryGib(2)
      setDiskGib(20)
    } else if (preset === "standard") {
      setVcpu(2)
      setMemoryGib(4)
      setDiskGib(40)
    } else if (preset === "pro") {
      setVcpu(4)
      setMemoryGib(8)
      setDiskGib(80)
    }
  }

  const sendPemByEmail = async (pem: string, keyName: string) => {
    setSendingEmail(true)
    try {
      const res = await api.sshKeys.emailBackup({
        key_name: keyName.trim() || "servirtua-key",
        private_key_pem: pem
      })
      if (res.sent) {
        setEmailRecipient(res.recipient)
        addToast(`Copia de respaldo enviada a ${res.recipient}`, "success")
      }
    } catch (err: any) {
      addToast(err.message || "No se pudo enviar el correo de respaldo", "warning")
    } finally {
      setSendingEmail(false)
    }
  }

  const generateSshKeyPair = async () => {
    setGeneratingKey(true)
    try {
      const keyComment = (newKeyName.trim() || "servirtua").replace(/\s+/g, "-")
      const { publicKey, privateKeyPem } = await generateOpenSshKeyPair(keyComment)

      const blob = new Blob([privateKeyPem], { type: "text/plain" })
      const url = URL.createObjectURL(blob)
      const a = document.createElement("a")
      a.href = url
      a.download = `${keyComment}-private.pem`
      document.body.appendChild(a)
      a.click()
      document.body.removeChild(a)
      URL.revokeObjectURL(url)

      setNewKeyPublic(publicKey)
      setLastGeneratedPem(privateKeyPem)
      addToast("Llave generada — clave privada descargada", "success")

      if (sendKeyByEmail) {
        await sendPemByEmail(privateKeyPem, newKeyName)
      }
    } catch {
      addToast("Error al generar la llave SSH", "warning")
    } finally {
      setGeneratingKey(false)
    }
  }

  const handleCreateNewKey = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!newKeyName.trim() || !newKeyPublic.trim()) {
      alert("Por favor completa el nombre y la clave pública")
      return
    }
    try {
      const created = await api.sshKeys.create({
        name: newKeyName.trim(),
        public_key: newKeyPublic.trim()
      })
      setSshKeys([...sshKeys, created])
      setSelectedKeyId(created.id)
      setShowAddKey(false)
      setNewKeyName("")
      setNewKeyPublic("")
      addToast("Llave SSH agregada exitosamente", "success")
    } catch (err: any) {
      alert(err.message || "Error al agregar llave SSH")
    }
  }

  const handleSubmit = async () => {
    if (!nameValidation.valid) {
      setError(nameValidation.message)
      setStep(1)
      return
    }
    if (!selectedKeyId) {
      setError("Debes seleccionar una llave pública SSH para el acceso")
      setStep(3)
      return
    }
    if (!selectedNodeId) {
      setError("Debes seleccionar un nodo hipervisor activo")
      setStep(1)
      return
    }

    setSubmitting(true)
    setError(null)
    setDeploymentPhase(1)

    const timer1 = setTimeout(() => setDeploymentPhase(2), 700)
    const timer2 = setTimeout(() => setDeploymentPhase(3), 1500)
    const timer3 = setTimeout(() => setDeploymentPhase(4), 2600)

    try {
      const res = await api.instances.create({
        name: name.trim().toLowerCase(),
        image_id: selectedImageId,
        node_id: selectedNodeId,
        storage_pool_id: selectedPoolId ?? undefined,
        vcpu,
        memory_gib: memoryGib,
        disk_gib: diskGib,
        ssh_key_id: selectedKeyId
      })
      clearTimeout(timer1)
      clearTimeout(timer2)
      clearTimeout(timer3)
      setDeploymentPhase(5)
      setCreatedInstanceId(res.instance_id)
      try {
        const conn = await api.instances.connection(res.instance_id)
        setCreatedConnection(conn)
      } catch {}
      addToast("Servidor VPS aprovisionado y encendido", "success")
    } catch (err: any) {
      clearTimeout(timer1)
      clearTimeout(timer2)
      clearTimeout(timer3)
      setDeploymentPhase(0)
      setSubmitting(false)
      const msg = err.message || "Error al crear la instancia"
      if (msg.toLowerCase().includes("insufficient") || msg.toLowerCase().includes("capacity") || msg.toLowerCase().includes("quota")) {
        setError("Capacidad insuficiente en el hipervisor: " + msg)
      } else {
        setError(msg)
      }
    }
  }

  const selectedImage = images.find(img => img.id === selectedImageId)
  const selectedNode = nodes.find(n => n.id === selectedNodeId)
  const selectedPool = pools.find(p => p.id === selectedPoolId)
  const selectedKey = sshKeys.find(k => k.id === selectedKeyId)

  const stepsMeta = [
    { num: 1, title: "Base y Entorno", desc: "Identificador, nodo y sistema" },
    { num: 2, title: "Recursos de Cómputo", desc: "vCPU, RAM y almacenamiento" },
    { num: 3, title: "Acceso y Despliegue", desc: "Llaves SSH y revisión" },
  ]

  const handleCancelClick = () => {
    if (step > 1 || name !== "mi-servidor-linux") {
      setShowCancelConfirm(true)
    } else {
      onCancel()
    }
  }

  if (deploymentPhase === 5 && createdInstanceId) {
    const safeKeyFilename = `${((selectedKey?.name || newKeyName || "servirtua").trim().replace(/\s+/g, "-"))}-private.pem`
    const port = createdConnection?.ssh_port || 22001
    const rawHost = createdConnection?.host_ip || window.location.hostname || "localhost"
    const host = rawHost || "localhost"
    const user = createdConnection?.ssh_user || "vpsuser"

    const powershellCommand = `ssh -i "$HOME\\Downloads\\${safeKeyFilename}" -p ${port} ${user}@${host}`
    const cmdCommand = `ssh -i "%USERPROFILE%\\Downloads\\${safeKeyFilename}" -p ${port} ${user}@${host}`
    const linuxCommand = `ssh -i ~/Downloads/${safeKeyFilename} -p ${port} ${user}@${host}`

    const currentCommand = connTab === "powershell" ? powershellCommand : connTab === "cmd" ? cmdCommand : linuxCommand

    return (
      <div className="max-w-2xl mx-auto px-4 py-8 animate-in zoom-in-95 duration-300">
        <div className="glass-card rounded-3xl p-6 sm:p-10 text-center relative overflow-hidden border border-emerald-500/30 bg-gradient-to-b from-emerald-950/20 via-slate-900/60 to-slate-950/80 shadow-2xl">
          <div className="w-16 h-16 mx-auto rounded-3xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-400 mb-4 shadow-xl shadow-emerald-500/20 animate-float-slow">
            <CheckCheck size={36} />
          </div>

          <h2 className="text-2xl font-bold text-slate-100 tracking-tight">
            ¡Servidor VPS Desplegado con Éxito!
          </h2>
          <p className="text-xs sm:text-sm text-slate-400 mt-1 max-w-md mx-auto">
            La máquina virtual <span className="text-slate-200 font-bold font-mono">{name}</span> ya se encuentra encendida y lista para usarse.
          </p>

          <div className="mt-6 p-4 sm:p-5 bg-indigo-950/40 border border-indigo-500/30 rounded-2xl text-left space-y-3.5 shadow-xl shadow-indigo-950/40">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Terminal size={16} className="text-indigo-400" />
                <span className="text-xs font-bold text-slate-100">Comando Listo para Conectarte</span>
                <span className="px-2 py-0.5 rounded-full text-[10px] bg-emerald-500/20 text-emerald-300 font-semibold border border-emerald-500/30">
                  Sin rellenar nada
                </span>
              </div>

              <div className="flex items-center bg-slate-900/90 p-0.5 rounded-xl border border-white/10 text-[11px]">
                <button
                  type="button"
                  onClick={() => setConnTab("powershell")}
                  className={`px-2.5 py-1 rounded-lg font-medium transition-all ${
                    connTab === "powershell"
                      ? "bg-indigo-600 text-white shadow-sm"
                      : "text-slate-400 hover:text-slate-200"
                  }`}
                >
                  PowerShell (Windows)
                </button>
                <button
                  type="button"
                  onClick={() => setConnTab("cmd")}
                  className={`px-2.5 py-1 rounded-lg font-medium transition-all ${
                    connTab === "cmd"
                      ? "bg-indigo-600 text-white shadow-sm"
                      : "text-slate-400 hover:text-slate-200"
                  }`}
                >
                  CMD
                </button>
                <button
                  type="button"
                  onClick={() => setConnTab("linux")}
                  className={`px-2.5 py-1 rounded-lg font-medium transition-all ${
                    connTab === "linux"
                      ? "bg-indigo-600 text-white shadow-sm"
                      : "text-slate-400 hover:text-slate-200"
                  }`}
                >
                  Mac / Linux
                </button>
              </div>
            </div>

            <div className="relative group">
              <div className="p-3 sm:p-3.5 bg-slate-950 border border-indigo-500/30 rounded-xl font-mono text-xs text-emerald-400 select-all overflow-x-auto pr-24">
                <code>{currentCommand}</code>
              </div>
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard.writeText(currentCommand)
                  setCopiedCommand(true)
                  addToast("Comando copiado al portapapeles", "success")
                  setTimeout(() => setCopiedCommand(false), 2500)
                }}
                className="absolute right-2 top-1/2 -translate-y-1/2 px-3 py-1.5 bg-indigo-600 hover:bg-indigo-500 text-white rounded-lg text-xs font-semibold shadow-md shadow-indigo-600/30 flex items-center gap-1.5 transition-all active:scale-95"
              >
                {copiedCommand ? <Check size={13} className="text-emerald-300" /> : <Copy size={13} />}
                <span>{copiedCommand ? "¡Copiado!" : "Copiar"}</span>
              </button>
            </div>

            <div className="space-y-1.5 pt-1 text-[11px] text-slate-300">
              <p className="flex items-center gap-1.5">
                <Sparkles size={12} className="text-indigo-400 shrink-0" />
                <span>Solo abre <strong>PowerShell</strong> en tu PC, presiona <strong>Ctrl + V</strong> y dale <strong>Enter</strong>.</span>
              </p>
              <p className="text-[10px] text-slate-400 pl-4">
                Usa el archivo <code className="text-indigo-300">{safeKeyFilename}</code> que descargaste a tu carpeta de Descargas (o recibido en tu correo).
              </p>
            </div>
          </div>

          <div className="mt-5 p-4 bg-slate-950/80 border border-white/[0.08] rounded-2xl text-left space-y-2 font-mono text-xs">
            <div className="flex items-center justify-between pb-2 border-b border-white/[0.06]">
              <span className="text-slate-400">Instancia:</span>
              <span className="text-indigo-300 font-bold">#{createdInstanceId} · {name}</span>
            </div>
            <div className="flex items-center justify-between pb-2 border-b border-white/[0.06]">
              <span className="text-slate-400">Recursos:</span>
              <span className="text-slate-200">{vcpu} vCPU · {memoryGib} GiB RAM · {diskGib} GiB SSD</span>
            </div>
            <div className="flex items-center justify-between pb-2 border-b border-white/[0.06]">
              <span className="text-slate-400">Puerto SSH asignado:</span>
              <span className="text-emerald-400 font-semibold">{port} (Host: {host})</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-slate-400">Llave SSH:</span>
              <span className="text-slate-300 truncate max-w-[200px]">{safeKeyFilename}</span>
            </div>
          </div>

          <div className="mt-6 flex flex-col sm:flex-row items-center justify-center gap-3">
            <button
              onClick={() => onSuccess(createdInstanceId)}
              className="w-full sm:w-auto px-6 py-2.5 bg-gradient-to-r from-indigo-600 to-purple-600 hover:from-indigo-500 hover:to-purple-500 text-white rounded-2xl text-xs font-bold transition-all shadow-xl shadow-indigo-600/30 flex items-center justify-center gap-2"
            >
              <span>Ir al Panel del Servidor</span>
              <ArrowRight size={15} />
            </button>
            <button
              onClick={onCancel}
              className="w-full sm:w-auto px-5 py-2.5 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-2xl text-xs font-semibold transition-colors"
            >
              Volver al Catálogo
            </button>
          </div>
        </div>
      </div>
    )
  }

  if (submitting) {
    const phases = [
      { id: 1, label: "Validando cuotas y capacidad del nodo KVM" },
      { id: 2, label: "Reservando núcleos vCPU y memoria RAM garantizada" },
      { id: 3, label: "Clonando imagen base cloud-init a volumen qcow2" },
      { id: 4, label: "Inyectando llaves SSH e iniciando máquina virtual" },
    ]

    return (
      <div className="max-w-xl mx-auto px-4 py-16 animate-in zoom-in-95 duration-200 text-center">
        <div className="glass-card rounded-3xl p-8 sm:p-10 border border-white/[0.12] shadow-2xl">
          <div className="w-16 h-16 mx-auto rounded-3xl bg-indigo-500/15 border border-indigo-500/30 flex items-center justify-center text-indigo-400 mb-6 shadow-xl shadow-indigo-500/15 animate-pulse-glow">
            <Server size={30} className="animate-pulse" />
          </div>

          <h2 className="text-xl font-bold text-slate-100 tracking-tight">
            Aprovisionando Servidor VPS
          </h2>
          <p className="text-xs text-slate-400 mt-1 font-mono">
            {name} · KVM Hypervisor
          </p>

          <div className="mt-8 space-y-3 text-left">
            {phases.map((ph) => {
              const isDone = deploymentPhase > ph.id
              const isCurrent = deploymentPhase === ph.id
              return (
                <div
                  key={ph.id}
                  className={`p-3.5 rounded-2xl border transition-all flex items-center gap-3 ${
                    isDone
                      ? "bg-emerald-500/10 border-emerald-500/30 text-emerald-300"
                      : isCurrent
                      ? "bg-indigo-500/10 border-indigo-500/40 text-indigo-200 shadow-md shadow-indigo-500/10"
                      : "bg-slate-950/40 border-white/[0.04] text-slate-500 opacity-60"
                  }`}
                >
                  <div className="w-6 h-6 rounded-full flex items-center justify-center flex-shrink-0 text-xs font-bold font-mono">
                    {isDone ? (
                      <Check size={14} className="text-emerald-400" />
                    ) : isCurrent ? (
                      <RefreshCw size={13} className="animate-spin text-indigo-400" />
                    ) : (
                      ph.id
                    )}
                  </div>
                  <span className="text-xs font-medium">{ph.label}</span>
                </div>
              )
            })}
          </div>

          <p className="text-[11px] text-slate-500 mt-6">
            Este proceso toma aproximadamente 10 a 20 segundos. No cierres esta ventana.
          </p>
        </div>
      </div>
    )
  }

  return (
    <div className="max-w-[1400px] mx-auto space-y-6 animate-in fade-in duration-300 pb-16">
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

        <div className="relative z-10 mb-6">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <div className="flex items-center gap-3 mb-1.5">
                <h1 className="text-2xl sm:text-3xl font-bold text-slate-100 tracking-tight bg-gradient-to-r from-white via-slate-100 to-slate-300 bg-clip-text">
                  Crear Nueva Instancia VPS
                </h1>
                <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-indigo-500/15 text-indigo-300 border border-indigo-500/30 flex items-center gap-1">
                  <ShieldCheck size={12} />
                  KVM Aislado
                </span>
              </div>
              <p className="text-xs sm:text-sm text-slate-400 max-w-xl">
                Configura, valida y despliega tu servidor virtual privado con recursos garantizados y acceso SSH.
              </p>
            </div>

            <div className="flex items-center gap-2">
              <span className="text-xs font-mono text-slate-400">
                Paso {step} de 3 · {step === 1 ? "33%" : step === 2 ? "66%" : "100%"}
              </span>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-4 border-t border-white/[0.08]">
          {stepsMeta.map((s) => {
            const isActive = step === s.num
            const isCompleted = step > s.num
            return (
              <button
                key={s.num}
                onClick={() => {
                  if (isCompleted) setStep(s.num)
                }}
                disabled={!isCompleted && !isActive}
                className={`p-3.5 rounded-2xl border text-left transition-all flex items-center gap-3 ${
                  isActive
                    ? "bg-indigo-600/15 border-indigo-500 text-slate-100 shadow-md shadow-indigo-500/10"
                    : isCompleted
                    ? "bg-slate-900/60 border-emerald-500/30 text-slate-300 hover:border-emerald-500/50 cursor-pointer"
                    : "bg-slate-950/40 border-white/[0.04] text-slate-500 opacity-60 cursor-not-allowed"
                }`}
              >
                <div
                  className={`w-8 h-8 rounded-xl flex items-center justify-center text-xs font-bold font-mono flex-shrink-0 transition-transform ${
                    isActive
                      ? "bg-indigo-600 text-white shadow-md shadow-indigo-600/30 scale-105"
                      : isCompleted
                      ? "bg-emerald-500/20 text-emerald-400 border border-emerald-500/30"
                      : "bg-slate-800 text-slate-500"
                  }`}
                >
                  {isCompleted ? <Check size={15} /> : s.num}
                </div>
                <div>
                  <span className="text-xs font-bold block">{s.title}</span>
                  <span className="text-[10px] text-slate-400">{s.desc}</span>
                </div>
              </button>
            )
          })}
        </div>
      </div>

      {error && (
        <div className="p-4 bg-red-950/50 border border-red-500/40 rounded-2xl text-red-200 text-xs flex items-start justify-between gap-3 animate-in slide-in-from-top duration-200">
          <div className="flex items-center gap-2.5">
            <AlertCircle size={16} className="text-red-400 flex-shrink-0" />
            <span>{error}</span>
          </div>
          <button onClick={() => setError(null)} className="text-red-400 hover:text-red-200">
            <X size={14} />
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-8 space-y-6">
          <div className="glass-card rounded-3xl p-6 sm:p-8 space-y-8">
            {step === 1 && (
              <div className="space-y-7 animate-in fade-in duration-200">
                <div>
                  <div className="flex items-center justify-between mb-2">
                    <label className="text-xs font-bold text-slate-200 flex items-center gap-1.5">
                      Nombre de la Instancia (Hostname)
                    </label>
                    <span className="text-[11px] font-mono text-slate-500">
                      {name.length}/40 caracteres
                    </span>
                  </div>

                  <div className="flex items-center gap-2">
                    <div className="relative flex-1">
                      <Server className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-500" size={16} />
                      <input
                        type="text"
                        value={name}
                        onChange={(e) => setName(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ""))}
                        placeholder="mi-servidor-linux"
                        className={`w-full bg-slate-950/90 border rounded-2xl pl-10 pr-10 py-3 text-xs sm:text-sm text-slate-100 font-mono focus:outline-none transition-colors ${
                          nameValidation.valid
                            ? "border-white/[0.08] focus:border-indigo-500"
                            : "border-red-500/50 focus:border-red-500"
                        }`}
                      />
                      <button
                        onClick={() => handleCopy(name, "name-copy", "Nombre copiado")}
                        className="absolute right-3.5 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-300 transition-colors"
                        title="Copiar nombre"
                      >
                        {copiedField === "name-copy" ? <Check size={14} className="text-emerald-400" /> : <Copy size={14} />}
                      </button>
                    </div>

                    <button
                      type="button"
                      onClick={generateRandomName}
                      className="px-4 py-3 bg-slate-800/80 hover:bg-slate-700/80 border border-white/[0.08] text-slate-200 rounded-2xl text-xs font-semibold flex items-center gap-2 transition-all active:scale-95 flex-shrink-0"
                      title="Generar nombre aleatorio"
                    >
                      <Dices size={16} className="text-indigo-400" />
                      <span className="hidden sm:inline">Regenerar</span>
                    </button>
                  </div>

                  <p className={`text-[11px] mt-1.5 flex items-center gap-1 ${
                    nameValidation.valid ? "text-emerald-400" : "text-red-400"
                  }`}>
                    {nameValidation.valid ? <Check size={12} /> : <AlertCircle size={12} />}
                    <span>{nameValidation.message}</span>
                  </p>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-3">
                    <label className="text-xs font-bold text-slate-200 flex items-center gap-1.5">
                      Nodo Anfitrión (Hipervisor KVM)
                    </label>
                    <span className="text-[11px] text-slate-400 font-mono">
                      {nodes.length} {nodes.length === 1 ? "nodo activo" : "nodos activos"}
                    </span>
                  </div>

                  {nodes.length === 0 ? (
                    <div className="p-4 bg-amber-500/10 border border-amber-500/30 rounded-2xl text-amber-300 text-xs flex items-center gap-2">
                      <AlertTriangle size={16} />
                      <span>No se detectaron hipervisores activos. Verifica que el agente esté en línea.</span>
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      {nodes.map(n => {
                        const isSelected = selectedNodeId === n.id
                        return (
                          <div
                            key={n.id}
                            onClick={() => setSelectedNodeId(n.id)}
                            className={`p-4 rounded-2xl border cursor-pointer transition-all duration-200 flex items-center justify-between group ${
                              isSelected
                                ? "bg-indigo-600/15 border-indigo-500 text-slate-100 shadow-lg shadow-indigo-500/10"
                                : "bg-slate-950/60 border-white/[0.08] hover:border-white/20 text-slate-300"
                            }`}
                          >
                            <div className="flex items-center gap-3">
                              <div className={`w-10 h-10 rounded-xl flex items-center justify-center ${
                                isSelected ? "bg-indigo-600/20 text-indigo-400" : "bg-slate-900 text-slate-400"
                              }`}>
                                <Server size={20} />
                              </div>
                              <div>
                                <span className="font-bold text-sm block">{n.hostname}</span>
                                <div className="flex items-center gap-2 mt-0.5">
                                  <span className="flex items-center gap-1 text-[11px] text-emerald-400 font-mono">
                                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                                    ONLINE
                                  </span>
                                  <span className="text-slate-600">·</span>
                                  <span className="text-[10px] text-slate-400">Hipervisor local</span>
                                </div>
                              </div>
                            </div>

                            <div className="flex items-center gap-2">
                              {nodes.length === 1 && (
                                <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-indigo-500/15 text-indigo-300 border border-indigo-500/30">
                                  Recomendado
                                </span>
                              )}
                              <div className={`w-5 h-5 rounded-full border flex items-center justify-center ${
                                isSelected ? "border-indigo-500 bg-indigo-600 text-white" : "border-slate-700 bg-slate-900"
                              }`}>
                                {isSelected && <Check size={12} />}
                              </div>
                            </div>
                          </div>
                        )
                      })}
                    </div>
                  )}
                </div>

                {selectedNodeId && pools.length > 0 && (
                  <div>
                    <div className="flex items-center justify-between mb-3">
                      <label className="text-xs font-bold text-slate-200 flex items-center gap-1.5">
                        Pool de Almacenamiento Local
                      </label>
                      <span className="text-[11px] text-slate-400 font-mono">
                        {pools.length} {pools.length === 1 ? "pool detectado" : "pools detectados"}
                      </span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      {pools.map(p => {
                        const isSelected = selectedPoolId === p.id
                        const matchedDisk = nodeCapacity?.disk.disks?.find(d => d.name.toLowerCase().includes("ssd 1") || d.path.includes(p.path))
                        const isCritical = p.name.includes("Secundario") || p.name.includes("D:")

                        return (
                          <div
                            key={p.id}
                            onClick={() => setSelectedPoolId(p.id)}
                            className={`p-4 rounded-2xl border cursor-pointer transition-all duration-200 flex flex-col justify-between group ${
                              isSelected
                                ? "bg-indigo-600/15 border-indigo-500 text-slate-100 shadow-lg shadow-indigo-500/10"
                                : "bg-slate-950/60 border-white/[0.08] hover:border-white/20 text-slate-300"
                            }`}
                          >
                            <div className="flex items-start justify-between gap-2 mb-2">
                              <div className="flex items-center gap-2.5">
                                <HardDrive size={18} className={isSelected ? "text-indigo-400" : "text-slate-400"} />
                                <div>
                                  <span className="font-bold text-xs block">{p.name}</span>
                                  <span className="font-mono text-[10px] text-slate-500">{p.path}</span>
                                </div>
                              </div>
                              <div className={`w-5 h-5 rounded-full border flex items-center justify-center flex-shrink-0 ${
                                isSelected ? "border-indigo-500 bg-indigo-600 text-white" : "border-slate-700 bg-slate-900"
                              }`}>
                                {isSelected && <Check size={12} />}
                              </div>
                            </div>

                            <div className="mt-2 pt-2 border-t border-white/[0.06] flex items-center justify-between text-[11px]">
                              <span className="px-1.5 py-0.2 rounded text-[10px] font-mono bg-blue-500/10 text-blue-300 border border-blue-500/20">
                                NVMe SSD
                              </span>
                              {isCritical ? (
                                <span className="text-red-400 font-semibold font-mono text-[10px]">
                                  Espacio reducido
                                </span>
                              ) : (
                                <span className="text-emerald-400 font-semibold font-mono text-[10px]">
                                  Recomendado
                                </span>
                              )}
                            </div>
                          </div>
                        )
                      })}
                    </div>
                  </div>
                )}

                <div>
                  <div className="flex items-center justify-between mb-3">
                    <label className="text-xs font-bold text-slate-200 flex items-center gap-1.5">
                      Imagen de Sistema Operativo
                    </label>
                    <span className="text-[11px] text-slate-400 font-mono">
                      {images.length} {images.length === 1 ? "imagen verificada" : "imágenes disponibles"}
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    {images.map(img => {
                      const isSelected = selectedImageId === img.id
                      return (
                        <div
                          key={img.id}
                          onClick={() => setSelectedImageId(img.id)}
                          className={`p-4 rounded-2xl border cursor-pointer transition-all duration-200 flex flex-col justify-between group ${
                            isSelected
                              ? "bg-indigo-600/15 border-indigo-500 text-slate-100 shadow-lg shadow-indigo-500/10"
                              : "bg-slate-950/60 border-white/[0.08] hover:border-white/20 text-slate-300"
                          }`}
                        >
                          <div>
                            <div className="flex items-center justify-between mb-2">
                              <div className="flex items-center gap-2.5">
                                <div className="w-8 h-8 rounded-xl bg-purple-500/15 text-purple-300 flex items-center justify-center font-bold text-xs">
                                  {img.distro.slice(0, 2).toUpperCase()}
                                </div>
                                <div>
                                  <span className="font-bold text-sm block">{img.name}</span>
                                  <span className="text-[10px] text-slate-400">Distribución {img.distro} v{img.version}</span>
                                </div>
                              </div>
                              <div className={`w-5 h-5 rounded-full border flex items-center justify-center ${
                                isSelected ? "border-indigo-500 bg-indigo-600 text-white" : "border-slate-700 bg-slate-900"
                              }`}>
                                {isSelected && <Check size={12} />}
                              </div>
                            </div>
                            <p className="text-xs text-slate-400 mt-2 leading-relaxed">
                              Imagen cloud oficial con soporte para inicialización rápida vía cloud-init e inyección SSH.
                            </p>
                          </div>

                          <div className="mt-3 pt-2.5 border-t border-white/[0.06] flex items-center justify-between text-[11px]">
                            <span className="px-2 py-0.5 rounded font-mono text-[10px] uppercase bg-slate-900 text-slate-300 border border-white/[0.08]">
                              {img.architecture}
                            </span>
                            <span className="text-emerald-400 font-medium flex items-center gap-1 text-[11px]">
                              <ShieldCheck size={12} />
                              Cloud-Init Listo
                            </span>
                          </div>
                        </div>
                      )
                    })}
                  </div>
                </div>
              </div>
            )}

            {step === 2 && (
              <div className="space-y-7 animate-in fade-in duration-200">
                <div>
                  <div className="flex items-center justify-between mb-3">
                    <label className="text-xs font-bold text-slate-200">
                      Planes Rápidos de Recursos
                    </label>
                    <span className="text-[11px] text-slate-400">Elige un perfil predefinido o ajusta a medida</span>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    <button
                      type="button"
                      onClick={() => applyPreset("starter")}
                      className={`p-3.5 rounded-2xl border text-left transition-all ${
                        selectedPreset === "starter"
                          ? "bg-indigo-600/20 border-indigo-500 text-white shadow-md shadow-indigo-500/10"
                          : "bg-slate-950/60 border-white/[0.08] text-slate-300 hover:border-slate-700"
                      }`}
                    >
                      <span className="text-xs font-bold block">Starter</span>
                      <span className="text-[11px] font-mono text-indigo-400 mt-1 block">1 vCPU · 2G RAM</span>
                      <span className="text-[10px] text-slate-400">20 GiB Disco</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => applyPreset("standard")}
                      className={`p-3.5 rounded-2xl border text-left transition-all relative ${
                        selectedPreset === "standard"
                          ? "bg-indigo-600/20 border-indigo-500 text-white shadow-md shadow-indigo-500/10"
                          : "bg-slate-950/60 border-white/[0.08] text-slate-300 hover:border-slate-700"
                      }`}
                    >
                      <span className="absolute -top-2 right-2 px-1.5 py-0.2 rounded text-[9px] font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-500/40">
                        Popular
                      </span>
                      <span className="text-xs font-bold block">Estándar</span>
                      <span className="text-[11px] font-mono text-indigo-400 mt-1 block">2 vCPU · 4G RAM</span>
                      <span className="text-[10px] text-slate-400">40 GiB Disco</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => applyPreset("pro")}
                      className={`p-3.5 rounded-2xl border text-left transition-all ${
                        selectedPreset === "pro"
                          ? "bg-indigo-600/20 border-indigo-500 text-white shadow-md shadow-indigo-500/10"
                          : "bg-slate-950/60 border-white/[0.08] text-slate-300 hover:border-slate-700"
                      }`}
                    >
                      <span className="text-xs font-bold block">Pro</span>
                      <span className="text-[11px] font-mono text-indigo-400 mt-1 block">4 vCPU · 8G RAM</span>
                      <span className="text-[10px] text-slate-400">80 GiB Disco</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => applyPreset("custom")}
                      className={`p-3.5 rounded-2xl border text-left transition-all ${
                        selectedPreset === "custom"
                          ? "bg-indigo-600/20 border-indigo-500 text-white shadow-md shadow-indigo-500/10"
                          : "bg-slate-950/60 border-white/[0.08] text-slate-300 hover:border-slate-700"
                      }`}
                    >
                      <span className="text-xs font-bold block">A Medida</span>
                      <span className="text-[11px] font-mono text-indigo-400 mt-1 block">Personalizado</span>
                      <span className="text-[10px] text-slate-400">Ajuste libre</span>
                    </button>
                  </div>
                </div>

                <div className="space-y-4 pt-2">
                  <div className="p-4 rounded-2xl bg-slate-950/80 border border-white/[0.08]">
                    <div className="flex justify-between items-center mb-2">
                      <div className="flex items-center gap-2">
                        <Cpu size={16} className="text-purple-400" />
                        <label className="text-xs font-bold text-slate-200">
                          Procesadores Virtuales (vCPU)
                        </label>
                        <InfoTooltip title="vCPU Dedicadas" text="Número de núcleos virtuales dedicados para ejecutar hilos de cómputo en la máquina virtual." position="top" />
                      </div>
                      <span className="text-xs font-mono font-bold text-purple-300 bg-purple-500/15 px-2.5 py-0.5 rounded-lg border border-purple-500/30">
                        {vcpu} vCPU
                      </span>
                    </div>
                    <input
                      type="range"
                      min={1}
                      max={Math.max(2, quote?.breakdown?.cpu?.pool_total_vcpu || 16)}
                      step={1}
                      value={vcpu}
                      onChange={(e) => {
                        setVcpu(parseInt(e.target.value))
                        setSelectedPreset("custom")
                      }}
                      className="w-full accent-indigo-500 cursor-pointer h-2 bg-slate-900 rounded-lg appearance-none"
                    />
                    <div className="flex justify-between text-[11px] text-slate-500 font-mono mt-1">
                      <span>1 vCPU (Mínimo)</span>
                      <span>{Math.max(2, quote?.breakdown?.cpu?.pool_total_vcpu || 16)} vCPU (Pool del host)</span>
                    </div>
                  </div>

                  <div className="p-4 rounded-2xl bg-slate-950/80 border border-white/[0.08]">
                    <div className="flex justify-between items-center mb-2">
                      <div className="flex items-center gap-2">
                        <MemoryStick size={16} className="text-emerald-400" />
                        <label className="text-xs font-bold text-slate-200">
                          Memoria RAM Asignada
                        </label>
                        <InfoTooltip title="Memoria RAM" text="Cantidad de RAM física del host garantizada y reservada exclusivamente para esta máquina." position="top" />
                      </div>
                      <span className="text-xs font-mono font-bold text-emerald-300 bg-emerald-500/15 px-2.5 py-0.5 rounded-lg border border-emerald-500/30">
                        {memoryGib} GiB RAM
                      </span>
                    </div>
                    <input
                      type="range"
                      min={1}
                      max={Math.max(2, Math.floor(((quote?.breakdown?.memory?.pool_total_bytes || (16 * 1024 ** 3)) / (1024 ** 3))))}
                      step={1}
                      value={memoryGib}
                      onChange={(e) => {
                        setMemoryGib(parseInt(e.target.value))
                        setSelectedPreset("custom")
                      }}
                      className="w-full accent-emerald-500 cursor-pointer h-2 bg-slate-900 rounded-lg appearance-none"
                    />
                    <div className="flex justify-between text-[11px] text-slate-500 font-mono mt-1">
                      <span>1 GiB</span>
                      <span>{Math.max(2, Math.floor(((quote?.breakdown?.memory?.pool_total_bytes || (16 * 1024 ** 3)) / (1024 ** 3))))} GiB (Pool real)</span>
                    </div>
                  </div>

                  <div className="p-4 rounded-2xl bg-slate-950/80 border border-white/[0.08]">
                    <div className="flex justify-between items-center mb-2">
                      <div className="flex items-center gap-2">
                        <HardDrive size={16} className="text-blue-400" />
                        <label className="text-xs font-bold text-slate-200">
                          Disco Virtual Privado (qcow2 COW)
                        </label>
                        <InfoTooltip title="Almacenamiento qcow2" text="Disco virtual con copy-on-write adaptado al espacio libre real de tu equipo." position="top" />
                      </div>
                      <span className="text-xs font-mono font-bold text-blue-300 bg-blue-500/15 px-2.5 py-0.5 rounded-lg border border-blue-500/30">
                        {diskGib} GiB Disco
                      </span>
                    </div>
                    <input
                      type="range"
                      min={10}
                      max={Math.max(20, Math.min(500, Math.floor(((quote?.breakdown?.disk?.available_bytes || (100 * 1024 ** 3)) / (1024 ** 3)))))}
                      step={5}
                      value={diskGib}
                      onChange={(e) => {
                        setDiskGib(parseInt(e.target.value))
                        setSelectedPreset("custom")
                      }}
                      className="w-full accent-blue-500 cursor-pointer h-2 bg-slate-900 rounded-lg appearance-none"
                    />
                    <div className="flex justify-between text-[11px] text-slate-500 font-mono mt-1">
                      <span>10 GiB (Mínimo)</span>
                      <span>{Math.max(20, Math.min(500, Math.floor(((quote?.breakdown?.disk?.available_bytes || (100 * 1024 ** 3)) / (1024 ** 3)))))} GiB (Disponible)</span>
                    </div>
                  </div>
                </div>

                {loadingQuote && (
                  <div className="flex items-center gap-2 text-slate-400 text-xs p-3 rounded-2xl bg-slate-950/60 border border-white/[0.06]">
                    <RefreshCw size={14} className="animate-spin text-indigo-400" />
                    <span>Verificando disponibilidad en el hipervisor en tiempo real...</span>
                  </div>
                )}

                {quote && !loadingQuote && (
                  <div className={`p-4 rounded-2xl border text-xs space-y-2 ${
                    quote.fits
                      ? "bg-emerald-950/20 border-emerald-500/30 text-emerald-300"
                      : "bg-red-950/20 border-red-500/30 text-red-300"
                  }`}>
                    <div className="flex items-center gap-2 font-bold">
                      {quote.fits ? <Check size={16} /> : <AlertCircle size={16} />}
                      <span>{quote.fits ? "Capacidad física garantizada en el anfitrión" : "Capacidad insuficiente para esta configuración"}</span>
                    </div>
                    {!quote.fits && (
                      <ul className="list-disc pl-5 space-y-0.5 font-mono text-[11px]">
                        {quote.reasons.map((r, i) => (
                          <li key={i}>{r}</li>
                        ))}
                      </ul>
                    )}
                    {quote.fits && (
                      <p className="text-slate-400 text-[11px]">
                        Tras este despliegue, el pool dispondrá de {quote.available_after.vcpu} vCPU, {Math.round(quote.available_after.memory_bytes / (1024**3))} GiB RAM y {Math.round(quote.available_after.disk_bytes / (1024**3))} GiB de disco libre.
                      </p>
                    )}
                  </div>
                )}
              </div>
            )}

            {step === 3 && (
              <div className="space-y-7 animate-in fade-in duration-200">
                <div>
                  <div className="flex justify-between items-center mb-3">
                    <div>
                      <label className="text-xs font-bold text-slate-200 block">
                        Llave Pública SSH para Acceso Seguro
                      </label>
                      <p className="text-[11px] text-slate-400">
                        Inyectada en <span className="font-mono">/home/vpsuser/.ssh/authorized_keys</span>
                      </p>
                    </div>

                    <button
                      type="button"
                      onClick={() => setShowAddKey(!showAddKey)}
                      className="px-3 py-1.5 rounded-xl bg-indigo-600/15 hover:bg-indigo-600/25 text-indigo-300 border border-indigo-500/30 text-xs font-semibold flex items-center gap-1.5 transition-colors"
                    >
                      <Plus size={13} />
                      <span>{showAddKey ? "Cancelar" : "Nueva Llave"}</span>
                    </button>
                  </div>

                  {showAddKey && (
                    <form onSubmit={handleCreateNewKey} className="bg-slate-950 border border-white/[0.12] rounded-2xl p-4 mb-4 space-y-3 animate-in zoom-in-95 duration-150">
                      <h4 className="text-xs font-bold text-slate-200 flex items-center gap-2">
                        <Key size={14} className="text-indigo-400" />
                        Registrar Nueva Llave SSH
                      </h4>
                      <input
                        type="text"
                        placeholder="Nombre descriptivo (ej. Laptop Personal, Windows PuTTY)"
                        value={newKeyName}
                        onChange={(e) => setNewKeyName(e.target.value)}
                        className="w-full bg-slate-900 border border-white/[0.08] focus:border-indigo-500 rounded-xl px-3 py-2 text-xs text-slate-100 focus:outline-none"
                      />

                      <div className="relative">
                        <textarea
                          rows={3}
                          placeholder="ssh-ed25519 AAAAC3NzaC1lZDI1NTE5... o ssh-rsa AAAAB3NzaC1yc2E..."
                          value={newKeyPublic}
                          onChange={(e) => setNewKeyPublic(e.target.value)}
                          className="w-full bg-slate-900 border border-white/[0.08] focus:border-indigo-500 rounded-xl p-3 text-xs text-slate-100 font-mono focus:outline-none resize-none"
                        />
                        {newKeyPublic && (
                          <button
                            type="button"
                            onClick={() => handleCopy(newKeyPublic, "gen-pub", "Clave pública copiada")}
                            className="absolute top-2 right-2 p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-400 hover:text-slate-200 transition-colors"
                            title="Copiar clave pública"
                          >
                            {copiedField === "gen-pub" ? <CheckCircle2 size={12} className="text-emerald-400" /> : <Copy size={12} />}
                          </button>
                        )}
                      </div>

                      <button
                        type="button"
                        onClick={generateSshKeyPair}
                        disabled={generatingKey || sendingEmail}
                        className="w-full flex items-center justify-center gap-2 py-2.5 rounded-xl border border-dashed border-indigo-500/50 bg-indigo-600/10 hover:bg-indigo-600/20 text-indigo-300 hover:text-indigo-200 text-xs font-semibold transition-all disabled:opacity-60 disabled:cursor-not-allowed group"
                      >
                        {generatingKey ? (
                          <>
                            <RefreshCw size={13} className="animate-spin" />
                            <span>Generando par de llaves Ed25519...</span>
                          </>
                        ) : (
                          <>
                            <Sparkles size={13} className="group-hover:scale-110 transition-transform" />
                            <span>Generar llave automáticamente</span>
                            <span className="ml-1 text-[10px] text-indigo-400/70 font-normal">(descarga la clave privada)</span>
                          </>
                        )}
                      </button>

                      <div className="pt-0.5 space-y-2">
                        <label className="flex items-center gap-2 cursor-pointer select-none px-1">
                          <input
                            type="checkbox"
                            checked={sendKeyByEmail}
                            onChange={(e) => setSendKeyByEmail(e.target.checked)}
                            className="w-3.5 h-3.5 rounded text-indigo-600 bg-slate-900 border-white/20 focus:ring-indigo-500"
                          />
                          <span className="text-[11px] text-slate-300 flex items-center gap-1.5">
                            <Mail size={12} className="text-indigo-400" />
                            Enviar copia de respaldo del archivo (.pem) a mi correo electrónico
                          </span>
                        </label>

                        {emailRecipient && (
                          <div className="flex items-center justify-between p-2.5 rounded-xl bg-emerald-500/10 border border-emerald-500/25 text-emerald-300 text-[11px] animate-in fade-in duration-200">
                            <div className="flex items-center gap-2">
                              <CheckCircle2 size={13} className="text-emerald-400 shrink-0" />
                              <span>Respaldo enviado a <strong className="font-mono text-white">{emailRecipient}</strong></span>
                            </div>
                            {lastGeneratedPem && (
                              <button
                                type="button"
                                onClick={() => sendPemByEmail(lastGeneratedPem, newKeyName)}
                                disabled={sendingEmail}
                                className="text-[10px] text-emerald-400 hover:text-emerald-200 underline font-medium disabled:opacity-50 ml-2"
                              >
                                {sendingEmail ? "Enviando..." : "Reenviar"}
                              </button>
                            )}
                          </div>
                        )}

                        {lastGeneratedPem && !emailRecipient && (
                          <button
                            type="button"
                            onClick={() => sendPemByEmail(lastGeneratedPem, newKeyName)}
                            disabled={sendingEmail}
                            className="w-full flex items-center justify-center gap-1.5 py-1.5 rounded-xl bg-indigo-600/15 hover:bg-indigo-600/25 text-indigo-300 text-[11px] font-medium border border-indigo-500/30 transition-colors"
                          >
                            <Mail size={12} />
                            <span>{sendingEmail ? "Enviando correo..." : "Enviar archivo .pem a mi correo ahora"}</span>
                          </button>
                        )}
                      </div>

                      <div className="flex items-start gap-2 p-2.5 rounded-xl bg-slate-900/80 border border-white/[0.08]">
                        <Lock size={12} className="text-indigo-400 mt-0.5 shrink-0" />
                        <p className="text-[10px] text-slate-400 leading-relaxed">
                          La clave privada se descarga en este equipo y se envía como adjunto a tu correo para que puedas descargarla cuando quieras desde cualquier PC. Servirtua no almacena la clave en la base de datos para garantizar tu seguridad.
                        </p>
                      </div>

                      <div className="flex justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setShowAddKey(false)}
                          className="px-3 py-1.5 bg-slate-800 text-slate-300 rounded-xl text-xs font-semibold hover:bg-slate-700"
                        >
                          Cancelar
                        </button>
                        <button
                          type="submit"
                          className="px-4 py-1.5 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl text-xs font-semibold shadow-md shadow-indigo-600/30"
                        >
                          Guardar y Seleccionar
                        </button>
                      </div>
                    </form>
                  )}

                  {sshKeys.length === 0 ? (
                    <div className="p-4 bg-amber-500/10 border border-amber-500/30 rounded-2xl text-amber-300 text-xs flex items-center gap-2">
                      <AlertTriangle size={16} />
                      <span>No tienes llaves SSH registradas. Agrega una para poder acceder al VPS.</span>
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {sshKeys.map(k => {
                        const isSelected = selectedKeyId === k.id
                        return (
                          <div
                            key={k.id}
                            onClick={() => setSelectedKeyId(k.id)}
                            className={`p-3.5 rounded-2xl border cursor-pointer transition-all flex items-center justify-between ${
                              isSelected
                                ? "bg-indigo-600/15 border-indigo-500 text-slate-100 shadow-md shadow-indigo-500/10"
                                : "bg-slate-950/60 border-white/[0.08] hover:border-white/20 text-slate-300"
                            }`}
                          >
                            <div className="flex items-center gap-3">
                              <Key size={18} className={isSelected ? "text-indigo-400" : "text-slate-500"} />
                              <div>
                                <span className="font-bold text-xs block">{k.name}</span>
                                <span className="font-mono text-[10px] text-slate-500">{k.fingerprint}</span>
                              </div>
                            </div>
                            <div className={`w-5 h-5 rounded-full border flex items-center justify-center ${
                              isSelected ? "border-indigo-500 bg-indigo-600 text-white" : "border-slate-700 bg-slate-900"
                            }`}>
                              {isSelected && <Check size={12} />}
                            </div>
                          </div>
                        )
                      })}
                    </div>
                  )}
                </div>

                <div className="p-4 rounded-2xl bg-slate-950/80 border border-white/[0.08] space-y-3">
                  <div className="flex items-center justify-between">
                    <h4 className="text-xs font-bold text-slate-200">Revisión de Parámetros de Despliegue</h4>
                    <span className="text-[11px] text-emerald-400 font-mono font-semibold">Listo para crear</span>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 text-xs text-slate-300 font-mono">
                    <div className="p-2.5 rounded-xl bg-slate-900 border border-white/[0.04]">
                      <span className="text-slate-500 block text-[10px]">Nombre / Hostname</span>
                      <span className="font-bold text-slate-100 truncate block">{name}</span>
                    </div>
                    <div className="p-2.5 rounded-xl bg-slate-900 border border-white/[0.04]">
                      <span className="text-slate-500 block text-[10px]">Sistema Operativo</span>
                      <span className="font-bold text-slate-100 truncate block">{selectedImage?.name || "Ubuntu"}</span>
                    </div>
                    <div className="p-2.5 rounded-xl bg-slate-900 border border-white/[0.04]">
                      <span className="text-slate-500 block text-[10px]">vCPU</span>
                      <span className="font-bold text-purple-300">{vcpu} vCPU</span>
                    </div>
                    <div className="p-2.5 rounded-xl bg-slate-900 border border-white/[0.04]">
                      <span className="text-slate-500 block text-[10px]">RAM</span>
                      <span className="font-bold text-emerald-300">{memoryGib} GiB</span>
                    </div>
                    <div className="p-2.5 rounded-xl bg-slate-900 border border-white/[0.04]">
                      <span className="text-slate-500 block text-[10px]">Disco</span>
                      <span className="font-bold text-blue-300">{diskGib} GiB SSD</span>
                    </div>
                    <div className="p-2.5 rounded-xl bg-slate-900 border border-white/[0.04]">
                      <span className="text-slate-500 block text-[10px]">Nodo KVM</span>
                      <span className="font-bold text-slate-200">{selectedNode?.hostname || "node-01"}</span>
                    </div>
                  </div>
                </div>
              </div>
            )}

            <div className="flex items-center justify-between pt-6 border-t border-white/[0.08]">
              {step > 1 ? (
                <button
                  type="button"
                  onClick={() => setStep(step - 1)}
                  className="px-4 py-2.5 rounded-2xl text-xs font-semibold text-slate-300 hover:text-white hover:bg-slate-800 transition-colors flex items-center gap-1.5"
                >
                  <ArrowLeft size={16} />
                  <span>Atrás</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleCancelClick}
                  className="px-4 py-2.5 rounded-2xl text-xs font-semibold text-slate-400 hover:text-slate-200 transition-colors"
                >
                  Cancelar
                </button>
              )}

              {step < 3 ? (
                <button
                  type="button"
                  onClick={() => {
                    if (step === 1 && !nameValidation.valid) {
                      setError(nameValidation.message)
                      return
                    }
                    setError(null)
                    setStep(step + 1)
                  }}
                  disabled={step === 1 && (!nameValidation.valid || !selectedNodeId)}
                  className="px-5 py-2.5 bg-gradient-to-r from-indigo-600 to-purple-600 hover:from-indigo-500 hover:to-purple-500 text-white rounded-2xl text-xs font-bold transition-all flex items-center gap-2 shadow-lg shadow-indigo-600/25 disabled:opacity-50"
                >
                  <span>Continuar a {step === 1 ? "Recursos" : "Acceso"}</span>
                  <ArrowRight size={15} />
                </button>
              ) : (
                <button
                  type="button"
                  disabled={submitting || (quote ? !quote.fits : false) || !selectedKeyId}
                  onClick={handleSubmit}
                  className="btn-shine-sweep px-6 py-2.5 bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white rounded-2xl text-xs font-bold transition-all flex items-center gap-2 shadow-xl shadow-emerald-600/30 disabled:opacity-50"
                >
                  <Sparkles size={16} />
                  <span>Desplegar Instancia KVM</span>
                </button>
              )}
            </div>
          </div>
        </div>

        <div className="lg:col-span-4 sticky top-24 space-y-4">
          <div className="glass-card rounded-3xl p-6 border border-white/[0.08] shadow-2xl space-y-5">
            <div className="flex items-center justify-between pb-3 border-b border-white/[0.08]">
              <h3 className="text-sm font-bold text-slate-100 flex items-center gap-2">
                <Layers size={16} className="text-indigo-400" />
                <span>Resumen del Despliegue</span>
              </h3>
              <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
            </div>

            <div className="space-y-3 text-xs">
              <div className="flex items-center justify-between">
                <span className="text-slate-400">Nombre de Instancia:</span>
                <span className="font-mono font-bold text-slate-100 truncate max-w-[150px]">
                  {name}
                </span>
              </div>

              <div className="flex items-center justify-between">
                <span className="text-slate-400">Sistema Operativo:</span>
                <span className="font-semibold text-slate-200">
                  {selectedImage?.name || "Ubuntu Cloud"}
                </span>
              </div>

              <div className="flex items-center justify-between">
                <span className="text-slate-400">Nodo Hipervisor:</span>
                <span className="font-mono text-indigo-300">
                  {selectedNode?.hostname || "node-01"}
                </span>
              </div>

              <div className="flex items-center justify-between">
                <span className="text-slate-400">Pool de Almacenamiento:</span>
                <span className="font-mono text-slate-300 truncate max-w-[130px]">
                  {selectedPool?.name || "NVMe Local"}
                </span>
              </div>
            </div>

            <div className="p-3.5 rounded-2xl bg-slate-950/80 border border-white/[0.08] space-y-2">
              <span className="text-[11px] font-bold text-slate-300 block">Recursos Asignados:</span>
              <div className="flex items-center justify-between font-mono text-xs">
                <span className="text-purple-300">{vcpu} vCPU</span>
                <span className="text-slate-600">·</span>
                <span className="text-emerald-300">{memoryGib} GiB RAM</span>
                <span className="text-slate-600">·</span>
                <span className="text-blue-300">{diskGib} GiB SSD</span>
              </div>
            </div>

            <div className="space-y-2 pt-1 border-t border-white/[0.08]">
              <span className="text-[11px] font-bold text-slate-300 block">Validación en Tiempo Real:</span>
              <div className="space-y-1.5 text-[11px]">
                <div className="flex items-center gap-2 text-slate-300">
                  {nameValidation.valid ? <CheckCircle2 size={13} className="text-emerald-400" /> : <AlertCircle size={13} className="text-red-400" />}
                  <span>Hostname válido</span>
                </div>
                <div className="flex items-center gap-2 text-slate-300">
                  {selectedNodeId ? <CheckCircle2 size={13} className="text-emerald-400" /> : <AlertCircle size={13} className="text-amber-400" />}
                  <span>Hipervisor KVM conectado</span>
                </div>
                <div className="flex items-center gap-2 text-slate-300">
                  {quote ? (quote.fits ? <CheckCircle2 size={13} className="text-emerald-400" /> : <AlertCircle size={13} className="text-red-400" />) : <RefreshCw size={13} className="animate-spin text-indigo-400" />}
                  <span>{quote ? (quote.fits ? "Capacidad libre verificada" : "Excede capacidad del pool") : "Verificando capacidad..."}</span>
                </div>
                <div className="flex items-center gap-2 text-slate-300">
                  {selectedKeyId ? <CheckCircle2 size={13} className="text-emerald-400" /> : <Clock size={13} className="text-slate-500" />}
                  <span>{selectedKeyId ? "Llave SSH seleccionada" : "Llave SSH pendiente (Paso 3)"}</span>
                </div>
              </div>
            </div>

            <div className="pt-2 border-t border-white/[0.08] flex items-center justify-between text-[11px] text-slate-400">
              <span className="flex items-center gap-1.5">
                <Clock size={13} className="text-indigo-400" />
                Tiempo de despliegue:
              </span>
              <span className="font-mono text-slate-200">~15 segundos</span>
            </div>
          </div>
        </div>
      </div>

      {showCancelConfirm && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/75 backdrop-blur-md animate-in fade-in duration-200"
          onClick={() => setShowCancelConfirm(false)}
        >
          <div
            className="w-full max-w-md glass-card rounded-3xl p-6 shadow-2xl border border-white/[0.12] space-y-4 animate-in zoom-in-95 duration-150"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-2xl bg-amber-500/15 border border-amber-500/30 text-amber-400 flex items-center justify-center">
                <AlertTriangle size={20} />
              </div>
              <div>
                <h3 className="text-sm font-bold text-slate-100">¿Descartar configuración?</h3>
                <p className="text-xs text-slate-400">Los parámetros elegidos para esta instancia se perderán.</p>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowCancelConfirm(false)}
                className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-xl text-xs font-semibold"
              >
                Continuar Editando
              </button>
              <button
                type="button"
                onClick={onCancel}
                className="px-4 py-2 bg-red-600 hover:bg-red-500 text-white rounded-xl text-xs font-semibold shadow-md shadow-red-600/30"
              >
                Sí, Descartar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}