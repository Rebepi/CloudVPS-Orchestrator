import React, { useState, useEffect } from "react"
import { api, User } from "../lib/api"
import { Key, Mail, Lock, ArrowLeft, ArrowRight, Eye, EyeOff, ShieldCheck, AlertCircle } from "lucide-react"

interface Props {
  onRegisterSuccess: (user: User) => void
  onBackToLogin: () => void
}

export const InvitationPage: React.FC<Props> = ({ onRegisterSuccess, onBackToLogin }) => {
  const [token, setToken] = useState("")
  const [email, setEmail] = useState("")
  const [password, setPassword] = useState("")
  const [confirmPassword, setConfirmPassword] = useState("")
  const [showPassword, setShowPassword] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    const searchParams = new URLSearchParams(window.location.search)
    let tokenParam = searchParams.get("token")
    let emailParam = searchParams.get("email")

    if (!tokenParam && window.location.hash.includes("token=")) {
      const hashQuery = window.location.hash.includes("?")
        ? window.location.hash.split("?")[1]
        : window.location.hash.replace(/^#\/?/, "")
      const hashParams = new URLSearchParams(hashQuery)
      tokenParam = hashParams.get("token")
      emailParam = hashParams.get("email")
    }

    if (tokenParam) setToken(tokenParam.trim())
    if (emailParam) setEmail(decodeURIComponent(emailParam.trim().toLowerCase()))
  }, [])

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)

    if (!token.trim()) {
      setError("Debes ingresar el token de invitación")
      return
    }

    if (!email.trim()) {
      setError("Debes ingresar el correo electrónico autorizado")
      return
    }

    if (password.length < 8) {
      setError("La contraseña debe tener al menos 8 caracteres")
      return
    }

    if (password !== confirmPassword) {
      setError("Las contraseñas no coinciden")
      return
    }

    setLoading(true)
    try {
      const res = await api.auth.register({
        email: email.trim().toLowerCase(),
        password,
        invitation_token: token.trim()
      })
      onRegisterSuccess(res.user)
    } catch (err: any) {
      setError(err.message || "Error al completar el registro con invitación")
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center p-4 bg-[#050816]">
      <div className="w-full max-w-md">
        <button
          onClick={onBackToLogin}
          type="button"
          className="flex items-center gap-1.5 text-xs text-slate-400 hover:text-slate-200 mb-6 transition-colors"
        >
          <ArrowLeft size={16} />
          <span>Volver al inicio de sesión</span>
        </button>

        <div className="bg-[#0c1222]/95 border border-white/[0.08] rounded-3xl p-8 backdrop-blur-2xl shadow-2xl shadow-black/80">
          <div className="flex items-center gap-3.5 mb-6">
            <div className="p-3 bg-gradient-to-br from-indigo-500/20 to-purple-500/20 text-indigo-400 border border-indigo-500/30 rounded-2xl">
              <Key size={22} />
            </div>
            <div>
              <h1 className="text-xl font-bold text-slate-100">Aceptar Invitación</h1>
              <p className="text-xs text-slate-400">Configura tu acceso a la plataforma Servirtua</p>
            </div>
          </div>

          {email && (
            <div className="mb-5 p-3 bg-indigo-500/10 border border-indigo-500/25 rounded-2xl flex items-center gap-2.5">
              <ShieldCheck size={18} className="text-indigo-400 flex-shrink-0" />
              <div className="min-w-0 flex-1">
                <span className="text-[10px] uppercase font-bold tracking-wider text-indigo-400 block">Correo Autorizado</span>
                <span className="text-xs font-semibold text-slate-200 truncate block">{email}</span>
              </div>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            {error && (
              <div className="p-3.5 bg-red-950/60 border border-red-800/80 rounded-2xl text-red-200 text-xs flex items-center gap-2">
                <AlertCircle size={16} className="text-red-400 flex-shrink-0" />
                <span>{error}</span>
              </div>
            )}

            {!token && (
              <div>
                <label className="text-xs font-semibold text-slate-300 block mb-1.5">Token de Invitación</label>
                <div className="relative">
                  <Key className="absolute left-3.5 top-3 text-slate-500" size={16} />
                  <input
                    type="text"
                    required
                    value={token}
                    onChange={(e) => setToken(e.target.value)}
                    placeholder="Pega el token recibido"
                    className="w-full bg-[#050816] border border-white/[0.08] rounded-xl pl-10 pr-4 py-2.5 text-sm text-slate-100 font-mono placeholder:text-slate-600 focus:outline-none focus:border-indigo-500 transition-colors"
                  />
                </div>
              </div>
            )}

            {!email && (
              <div>
                <label className="text-xs font-semibold text-slate-300 block mb-1.5">Correo Electrónico Autorizado</label>
                <div className="relative">
                  <Mail className="absolute left-3.5 top-3 text-slate-500" size={16} />
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="cliente@ejemplo.com"
                    className="w-full bg-[#050816] border border-white/[0.08] rounded-xl pl-10 pr-4 py-2.5 text-sm text-slate-100 placeholder:text-slate-600 focus:outline-none focus:border-indigo-500 transition-colors"
                  />
                </div>
              </div>
            )}

            <div>
              <label className="text-xs font-semibold text-slate-300 block mb-1.5">Crea tu Contraseña</label>
              <div className="relative">
                <Lock className="absolute left-3.5 top-3 text-slate-500" size={16} />
                <input
                  type={showPassword ? "text" : "password"}
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Mínimo 8 caracteres"
                  className="w-full bg-[#050816] border border-white/[0.08] rounded-xl pl-10 pr-10 py-2.5 text-sm text-slate-100 placeholder:text-slate-600 focus:outline-none focus:border-indigo-500 transition-colors"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute right-3.5 top-3 text-slate-500 hover:text-slate-300 transition-colors"
                >
                  {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </div>
            </div>

            <div>
              <label className="text-xs font-semibold text-slate-300 block mb-1.5">Confirma tu Contraseña</label>
              <div className="relative">
                <Lock className="absolute left-3.5 top-3 text-slate-500" size={16} />
                <input
                  type={showPassword ? "text" : "password"}
                  required
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Repite la contraseña"
                  className="w-full bg-[#050816] border border-white/[0.08] rounded-xl pl-10 pr-4 py-2.5 text-sm text-slate-100 placeholder:text-slate-600 focus:outline-none focus:border-indigo-500 transition-colors"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full py-3 bg-gradient-to-r from-indigo-600 to-purple-600 hover:from-indigo-500 hover:to-purple-500 text-white rounded-xl text-sm font-semibold transition-all shadow-lg shadow-indigo-600/30 flex items-center justify-center gap-2 disabled:opacity-50 mt-4 active:scale-95"
            >
              <span>{loading ? "Activando cuenta..." : "Confirmar y Activar Cuenta"}</span>
              <ArrowRight size={16} />
            </button>
          </form>
        </div>
      </div>
    </div>
  )
}