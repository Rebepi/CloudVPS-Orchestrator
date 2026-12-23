import React, { useState } from "react"
import { api, User } from "../lib/api"
import { Server, Lock, Mail, ArrowRight, ShieldCheck, ShieldAlert } from "lucide-react"

interface Props {
  onLoginSuccess: (user: User) => void
  onGoToInvite: () => void
}

export const Login: React.FC<Props> = ({ onLoginSuccess, onGoToInvite }) => {
  const [email, setEmail] = useState("")
  const [password, setPassword] = useState("")
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const [mfaRequired, setMfaRequired] = useState(false)
  const [mfaCode, setMfaCode] = useState("")
  const [mfaLoading, setMfaLoading] = useState(false)
  const [challengeToken, setChallengeToken] = useState<string | null>(null)

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setLoading(true)
    setError(null)
    try {
      const res = await api.auth.login({ email, password })
      if (res.status === "mfa_required" && res.challenge_token) {
        setChallengeToken(res.challenge_token)
        setMfaRequired(true)
      } else if (res.user) {
        onLoginSuccess(res.user)
      }
    } catch (err: any) {
      setError(err.message || "Error al iniciar sesión")
    } finally {
      setLoading(false)
    }
  }

  const handleMfaSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!challengeToken) return
    setMfaLoading(true)
    setError(null)
    try {
      const res = await api.auth.verifyMfa({ challenge_token: challengeToken, code: mfaCode })
      if (res.user) {
        onLoginSuccess(res.user)
      }
    } catch (err: any) {
      setError(err.message || "Código de verificación incorrecto")
    } finally {
      setMfaLoading(false)
    }
  }


  return (
    <div className="min-h-screen flex items-center justify-center p-4 bg-slate-950">
      <div className="w-full max-w-md">
        <div className="text-center mb-8">
          <div className="inline-flex items-center justify-center w-16 h-16 rounded-2xl bg-gradient-to-tr from-indigo-600 to-indigo-400 shadow-xl shadow-indigo-500/20 mb-4">
            <Server className="text-white" size={32} />
          </div>
          <h1 className="text-2xl font-bold text-slate-100 tracking-tight">Servirtua</h1>
          <p className="text-sm text-slate-400 mt-1">Gestión soberana de infraestructura virtual KVM</p>
        </div>

        <div className="bg-slate-900/80 border border-slate-800 rounded-3xl p-8 backdrop-blur-xl shadow-2xl">
          {!mfaRequired ? (
            <form onSubmit={handleSubmit} className="space-y-4">
              {error && (
                <div className="p-3.5 bg-red-950/50 border border-red-800/80 rounded-xl text-red-200 text-xs">
                  {error}
                </div>
              )}

              <div>
                <label className="text-xs font-semibold text-slate-300 block mb-1.5">Correo Electrónico</label>
                <div className="relative">
                  <Mail className="absolute left-3.5 top-3 text-slate-500" size={18} />
                  <input
                    type="email"
                    id="login-email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="correo@ejemplo.com"
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl pl-10 pr-4 py-2.5 text-sm text-slate-100 placeholder:text-slate-600 focus:outline-none focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500"
                  />
                </div>
              </div>

              <div>
                <label className="text-xs font-semibold text-slate-300 block mb-1.5">Contraseña</label>
                <div className="relative">
                  <Lock className="absolute left-3.5 top-3 text-slate-500" size={18} />
                  <input
                    type="password"
                    id="login-password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••••••"
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl pl-10 pr-4 py-2.5 text-sm text-slate-100 placeholder:text-slate-600 focus:outline-none focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500"
                  />
                </div>
              </div>

              <button
                type="submit"
                id="login-submit"
                disabled={loading}
                className="w-full py-3 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl text-sm font-semibold transition-all shadow-lg shadow-indigo-600/30 flex items-center justify-center gap-2 disabled:opacity-50 mt-2"
              >
                <span>{loading ? "Accediendo..." : "Iniciar Sesión"}</span>
                <ArrowRight size={16} />
              </button>
            </form>
          ) : (
            <form onSubmit={handleMfaSubmit} className="space-y-4">
              <div className="p-4 bg-indigo-950/40 border border-indigo-500/30 rounded-2xl flex items-start gap-3">
                <ShieldAlert className="text-indigo-400 flex-shrink-0 mt-0.5" size={20} />
                <div>
                  <p className="text-sm font-bold text-indigo-200">Verificación en dos pasos requerida</p>
                  <p className="text-xs text-slate-400 mt-1">
                    Abre tu aplicación autenticadora (Google Authenticator, Authy, etc.) y escribe el código de 6 dígitos o un código de recuperación.
                  </p>
                </div>
              </div>

              {error && (
                <div className="p-3.5 bg-red-950/50 border border-red-800/80 rounded-xl text-red-200 text-xs">
                  {error}
                </div>
              )}

              <div>
                <label className="text-xs font-semibold text-slate-300 block mb-1.5">Código de Verificación TOTP</label>
                <input
                  type="text"
                  id="mfa-code-input"
                  inputMode="numeric"
                  pattern="[0-9]*"
                  maxLength={8}
                  required
                  autoFocus
                  value={mfaCode}
                  onChange={(e) => setMfaCode(e.target.value.replace(/\D/g, ""))}
                  placeholder="000000"
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-4 py-3 text-center text-2xl font-mono tracking-[0.4em] text-slate-100 placeholder:text-slate-700 placeholder:tracking-normal focus:outline-none focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500"
                />
              </div>

              <button
                type="submit"
                id="mfa-submit"
                disabled={mfaLoading || mfaCode.length < 6}
                className="w-full py-3 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl text-sm font-semibold transition-all shadow-lg shadow-indigo-600/30 flex items-center justify-center gap-2 disabled:opacity-50"
              >
                <ShieldCheck size={16} />
                <span>{mfaLoading ? "Verificando..." : "Verificar Código"}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setMfaRequired(false)
                  setChallengeToken(null)
                  setMfaCode("")
                  setError(null)
                }}
                className="w-full py-2 text-xs text-slate-500 hover:text-slate-300 transition-colors"
              >
                Volver al inicio de sesión
              </button>
            </form>
          )}

          {!mfaRequired && (
            <div className="mt-6 pt-6 border-t border-slate-800/80">
              <button
                onClick={onGoToInvite}
                type="button"
                id="go-to-invite"
                className="w-full py-2 bg-slate-800/30 hover:bg-slate-800/60 text-xs font-semibold text-slate-400 hover:text-slate-200 rounded-xl transition-colors border border-slate-800"
              >
                Tengo una invitación — Activar cuenta nueva
              </button>
            </div>
          )}

        </div>
      </div>
    </div>
  )
}