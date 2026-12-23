import React, { useState, useEffect } from "react"
import { api, User } from "../lib/api"
import {
  Shield, ShieldCheck, ShieldAlert, X, Copy, Check, QrCode, Key,
  Lock, RefreshCw, AlertTriangle, Download, ArrowRight
} from "lucide-react"

interface Props {
  isOpen: boolean
  onClose: () => void
  user: User
  onMfaChange: (enabled: boolean) => void
}

export const MfaSecurityModal: React.FC<Props> = ({
  isOpen,
  onClose,
  user,
  onMfaChange,
}) => {
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [copiedKey, setCopiedKey] = useState(false)
  const [copiedCodes, setCopiedCodes] = useState(false)

  const [setupData, setSetupData] = useState<{ secret: string; otpauth_url: string } | null>(null)
  const [verifyCode, setVerifyCode] = useState("")
  const [recoveryCodes, setRecoveryCodes] = useState<string[] | null>(null)

  const [showDisableForm, setShowDisableForm] = useState(false)
  const [currentPassword, setCurrentPassword] = useState("")
  const [disableCode, setDisableCode] = useState("")

  useEffect(() => {
    if (isOpen) {
      setError(null)
      setVerifyCode("")
      setDisableCode("")
      setCurrentPassword("")
      setShowDisableForm(false)
      setRecoveryCodes(null)
      if (!user.mfa_enabled) {
        initiateSetup()
      } else {
        setSetupData(null)
      }
    }
  }, [isOpen, user.mfa_enabled])

  const initiateSetup = async () => {
    setLoading(true)
    setError(null)
    try {
      const res = await api.auth.setupMfa()
      setSetupData(res)
    } catch (err: any) {
      setError(err?.message || "No se pudo iniciar la configuración de 2FA")
    } finally {
      setLoading(false)
    }
  }

  const handleEnableMfa = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!verifyCode.trim()) {
      setError("Ingresa el código de 6 dígitos generado por tu app autenticadora")
      return
    }
    setLoading(true)
    setError(null)
    try {
      const res = await api.auth.enableMfa(verifyCode.trim())
      setRecoveryCodes(res.recovery_codes)
      onMfaChange(true)
    } catch (err: any) {
      setError(err?.message || "Código inválido o expirado. Asegúrate de que la hora de tu dispositivo esté sincronizada.")
    } finally {
      setLoading(false)
    }
  }

  const handleDisableMfa = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!currentPassword) {
      setError("Ingresa tu contraseña actual")
      return
    }
    if (!disableCode.trim()) {
      setError("Ingresa el código 2FA actual para confirmar")
      return
    }
    setLoading(true)
    setError(null)
    try {
      await api.auth.disableMfa({
        current_password: currentPassword,
        code: disableCode.trim(),
      })
      onMfaChange(false)
      setShowDisableForm(false)
      initiateSetup()
    } catch (err: any) {
      setError(err?.message || "No se pudo desactivar el 2FA. Verifica tu contraseña y código.")
    } finally {
      setLoading(false)
    }
  }

  const handleCopyKey = () => {
    if (setupData?.secret) {
      navigator.clipboard.writeText(setupData.secret)
      setCopiedKey(true)
      setTimeout(() => setCopiedKey(false), 2000)
    }
  }

  const handleCopyCodes = () => {
    if (recoveryCodes) {
      navigator.clipboard.writeText(recoveryCodes.join("\n"))
      setCopiedCodes(true)
      setTimeout(() => setCopiedCodes(false), 2000)
    }
  }

  const handleDownloadCodes = () => {
    if (!recoveryCodes) return
    const content = `Códigos de Recuperación 2FA - Servirtua\nCuenta: ${user.email}\nFecha: ${new Date().toLocaleString()}\n\n${recoveryCodes.join("\n")}\n\nCada código se puede usar una sola vez.`
    const blob = new Blob([content], { type: "text/plain;charset=utf-8" })
    const url = URL.createObjectURL(blob)
    const a = document.createElement("a")
    a.href = url
    a.download = `backup-codes-${user.email.split("@")[0]}.txt`
    a.click()
    URL.revokeObjectURL(url)
  }

  if (!isOpen) return null

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-md animate-in fade-in duration-200">
      <div className="relative w-full max-w-xl glass-card rounded-3xl p-6 sm:p-8 shadow-2xl border border-white/10 overflow-hidden max-h-[90vh] flex flex-col">
        <div className="absolute top-0 right-0 w-80 h-80 bg-gradient-to-br from-indigo-500/15 via-purple-500/10 to-transparent rounded-full blur-3xl pointer-events-none" />

        <div className="flex items-center justify-between pb-4 border-b border-white/[0.08] relative z-10 flex-shrink-0">
          <div className="flex items-center gap-3">
            <div className={`w-10 h-10 rounded-2xl flex items-center justify-center border shadow-lg ${
              user.mfa_enabled
                ? "bg-emerald-500/15 border-emerald-500/30 text-emerald-400 shadow-emerald-500/10"
                : "bg-indigo-500/15 border-indigo-500/30 text-indigo-400 shadow-indigo-500/10"
            }`}>
              <Shield size={20} />
            </div>
            <div>
              <h2 className="text-lg font-bold text-slate-100 tracking-tight">
                Autenticación de Dos Factores (2FA)
              </h2>
              <p className="text-xs text-slate-400">
                {user.mfa_enabled ? "Tu cuenta está protegida" : "Protege tu cuenta con TOTP"}
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-2 rounded-xl text-slate-400 hover:text-white hover:bg-slate-800/60 transition-colors"
          >
            <X size={18} />
          </button>
        </div>

        <div className="overflow-y-auto py-5 space-y-5 relative z-10 flex-1 pr-1">
          {error && (
            <div className="flex items-start gap-3 p-3.5 rounded-2xl bg-red-500/10 border border-red-500/25 text-red-300 text-xs animate-in fade-in duration-150">
              <AlertTriangle size={16} className="text-red-400 flex-shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {recoveryCodes ? (
            <div className="space-y-4 animate-in fade-in zoom-in-95 duration-200">
              <div className="p-4 rounded-2xl bg-emerald-500/10 border border-emerald-500/25 text-emerald-300 text-xs flex items-center gap-3">
                <ShieldCheck size={20} className="text-emerald-400 flex-shrink-0" />
                <div>
                  <p className="font-bold text-emerald-200 text-sm">¡2FA Activado Correctamente!</p>
                  <p className="text-emerald-300/80">Guarda estos códigos de recuperación en un lugar seguro. Solo se mostrarán esta vez.</p>
                </div>
              </div>

              <div className="p-4 rounded-2xl bg-slate-900/90 border border-white/10 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-mono font-bold text-slate-300 uppercase tracking-wider">
                    Códigos de Recuperación de Respaldo
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      onClick={handleCopyCodes}
                      className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-mono flex items-center gap-1.5 transition-colors border border-white/10"
                    >
                      {copiedCodes ? <Check size={12} className="text-emerald-400" /> : <Copy size={12} />}
                      <span>{copiedCodes ? "Copiados" : "Copiar"}</span>
                    </button>
                    <button
                      onClick={handleDownloadCodes}
                      className="px-2.5 py-1 rounded-lg bg-indigo-600/30 hover:bg-indigo-600/50 text-indigo-300 text-xs font-mono flex items-center gap-1.5 transition-colors border border-indigo-500/30"
                    >
                      <Download size={12} />
                      <span>Descargar .txt</span>
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1">
                  {recoveryCodes.map((code, idx) => (
                    <div
                      key={idx}
                      className="px-3 py-2 rounded-xl bg-slate-950/80 border border-white/[0.06] text-center font-mono text-sm text-indigo-300 tracking-wider font-semibold selection:bg-indigo-500 select-all"
                    >
                      {code}
                    </div>
                  ))}
                </div>
              </div>

              <button
                onClick={() => {
                  setRecoveryCodes(null)
                  onClose()
                }}
                className="w-full py-3 rounded-2xl bg-indigo-600 hover:bg-indigo-500 text-white font-semibold text-sm transition-all shadow-lg shadow-indigo-600/25 active:scale-[0.99]"
              >
                Entendido y Guardado
              </button>
            </div>
          ) : user.mfa_enabled ? (
            <div className="space-y-5 animate-in fade-in duration-200">
              <div className="p-4 rounded-2xl bg-emerald-500/10 border border-emerald-500/25 flex items-center gap-3.5">
                <ShieldCheck size={28} className="text-emerald-400 flex-shrink-0" />
                <div>
                  <h3 className="text-sm font-bold text-emerald-200">2FA Activo en esta cuenta</h3>
                  <p className="text-xs text-emerald-300/80 mt-0.5">
                    Se te solicitará un código TOTP de 6 dígitos cada vez que inicies sesión en la plataforma.
                  </p>
                </div>
              </div>

              {!showDisableForm ? (
                <div className="pt-2 flex justify-between items-center">
                  <span className="text-xs text-slate-400">¿Deseas desvincular tu aplicación autenticadora?</span>
                  <button
                    onClick={() => setShowDisableForm(true)}
                    className="px-3.5 py-2 rounded-xl text-xs font-semibold text-red-400 hover:text-red-300 hover:bg-red-500/10 border border-red-500/25 transition-all"
                  >
                    Desactivar 2FA
                  </button>
                </div>
              ) : (
                <form onSubmit={handleDisableMfa} className="p-4 rounded-2xl bg-red-500/5 border border-red-500/20 space-y-3.5 animate-in fade-in duration-150">
                  <div className="flex items-center gap-2 text-xs font-bold text-red-400">
                    <AlertTriangle size={15} />
                    <span>Confirmación de Desactivación de 2FA</span>
                  </div>
                  <div>
                    <label className="block text-xs text-slate-300 mb-1">Contraseña actual</label>
                    <input
                      type="password"
                      value={currentPassword}
                      onChange={(e) => setCurrentPassword(e.target.value)}
                      placeholder="Tu contraseña de inicio de sesión"
                      className="w-full px-3.5 py-2 rounded-xl bg-slate-900 border border-white/10 text-slate-100 text-xs focus:outline-none focus:border-red-400"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-slate-300 mb-1">Código TOTP actual</label>
                    <input
                      type="text"
                      maxLength={6}
                      value={disableCode}
                      onChange={(e) => setDisableCode(e.target.value.replace(/\D/g, ""))}
                      placeholder="6 dígitos de tu app autenticadora"
                      className="w-full px-3.5 py-2 rounded-xl bg-slate-900 border border-white/10 text-slate-100 text-xs font-mono tracking-widest focus:outline-none focus:border-red-400"
                    />
                  </div>
                  <div className="flex items-center justify-end gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => setShowDisableForm(false)}
                      className="px-3 py-1.5 rounded-xl text-xs text-slate-400 hover:text-slate-200"
                    >
                      Cancelar
                    </button>
                    <button
                      type="submit"
                      disabled={loading}
                      className="px-4 py-2 rounded-xl bg-red-600 hover:bg-red-500 text-white font-semibold text-xs transition-all shadow-md shadow-red-600/20 disabled:opacity-50"
                    >
                      {loading ? "Desactivando..." : "Confirmar y Desactivar 2FA"}
                    </button>
                  </div>
                </form>
              )}
            </div>
          ) : (
            <div className="space-y-5 animate-in fade-in duration-200">
              <div className="p-3.5 rounded-2xl bg-indigo-500/10 border border-indigo-500/20 text-xs text-indigo-300 flex items-center gap-3">
                <QrCode size={18} className="text-indigo-400 flex-shrink-0" />
                <span>
                  Escanea el código QR con tu aplicación autenticadora (Google Authenticator, Microsoft Authenticator, 1Password o Aegis).
                </span>
              </div>

              {loading && !setupData ? (
                <div className="flex items-center justify-center py-10 text-slate-400 gap-2">
                  <RefreshCw className="animate-spin text-indigo-400" size={20} />
                  <span className="text-xs">Generando clave de cifrado...</span>
                </div>
              ) : setupData ? (
                <div className="space-y-4">
                  <div className="flex flex-col sm:flex-row items-center gap-5 p-4 rounded-2xl bg-slate-900/80 border border-white/[0.08]">
                    <div className="bg-white p-2.5 rounded-2xl shadow-xl flex-shrink-0">
                      <img
                        src={`https://api.qrserver.com/v1/create-qr-code/?size=160x160&data=${encodeURIComponent(setupData.otpauth_url)}`}
                        alt="Código QR 2FA"
                        className="w-36 h-36 rounded-lg block"
                      />
                    </div>
                    <div className="flex-1 space-y-2 text-center sm:text-left">
                      <span className="text-[11px] font-mono uppercase font-bold text-slate-400 block tracking-wider">
                        Clave de Configuración Manual
                      </span>
                      <p className="text-xs text-slate-400 leading-relaxed">
                        Si no puedes escanear el QR, ingresa este secreto alfabético en tu aplicación:
                      </p>
                      <div className="flex items-center gap-2">
                        <code className="px-3 py-1.5 rounded-xl bg-slate-950 border border-white/10 text-indigo-300 font-mono text-xs font-bold tracking-wider select-all break-all">
                          {setupData.secret}
                        </code>
                        <button
                          type="button"
                          onClick={handleCopyKey}
                          className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 transition-colors flex-shrink-0"
                          title="Copiar clave secreta"
                        >
                          {copiedKey ? <Check size={14} className="text-emerald-400" /> : <Copy size={14} />}
                        </button>
                      </div>
                    </div>
                  </div>

                  <form onSubmit={handleEnableMfa} className="space-y-3 pt-2">
                    <label className="block text-xs font-semibold text-slate-200">
                      Ingresa el código de 6 dígitos para verificar y activar:
                    </label>
                    <div className="flex gap-2">
                      <input
                        type="text"
                        maxLength={6}
                        value={verifyCode}
                        onChange={(e) => setVerifyCode(e.target.value.replace(/\D/g, ""))}
                        placeholder="000000"
                        className="flex-1 px-4 py-3 rounded-2xl bg-slate-900 border border-white/10 text-slate-100 font-mono text-lg tracking-[0.4em] text-center focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-transparent"
                      />
                      <button
                        type="submit"
                        disabled={loading || verifyCode.length !== 6}
                        className="px-6 py-3 rounded-2xl bg-indigo-600 hover:bg-indigo-500 text-white font-semibold text-sm transition-all shadow-lg shadow-indigo-600/25 disabled:opacity-50 flex items-center gap-2"
                      >
                        {loading ? <RefreshCw className="animate-spin" size={16} /> : <ArrowRight size={16} />}
                        <span>Verificar y Activar</span>
                      </button>
                    </div>
                  </form>
                </div>
              ) : null}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}