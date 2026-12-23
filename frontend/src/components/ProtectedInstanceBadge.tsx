import React from "react"
import { ShieldAlert, ShieldCheck } from "lucide-react"

interface Props {
  isProtected: boolean
  className?: string
}

export const ProtectedInstanceBadge: React.FC<Props> = ({ isProtected, className = "" }) => {
  if (!isProtected) return null

  return (
    <div
      className={`inline-flex items-center gap-1.5 px-2.5 py-1 bg-purple-500/15 border border-purple-500/30 text-purple-300 rounded-lg text-xs font-semibold select-none ${className}`}
      title="Instancia protegida: no se puede borrar ni reconstruir accidentalmente"
    >
      <ShieldAlert size={14} className="text-purple-400" />
      <span>VPS Protegido</span>
    </div>
  )
}