import React, { useState } from "react"
import { AlertTriangle, X } from "lucide-react"

interface Props {
  isOpen: boolean
  title: string
  description: string
  expectedInstanceName: string
  confirmButtonText: string
  onConfirm: () => void
  onClose: () => void
}

export const ConfirmDestructiveDialog: React.FC<Props> = ({
  isOpen,
  title,
  description,
  expectedInstanceName,
  confirmButtonText,
  onConfirm,
  onClose
}) => {
  const [typedName, setTypedName] = useState("")

  if (!isOpen) return null

  const isMatch = typedName.trim() === expectedInstanceName.trim()

  const handleConfirm = () => {
    if (isMatch) {
      onConfirm()
      setTypedName("")
    }
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-slate-900 border border-red-500/30 rounded-2xl max-w-md w-full p-6 shadow-2xl relative">
        <button
          onClick={onClose}
          className="absolute top-4 right-4 text-slate-400 hover:text-slate-200 transition-colors"
        >
          <X size={20} />
        </button>

        <div className="flex items-center gap-3 text-red-400 mb-4">
          <div className="p-2.5 bg-red-500/10 rounded-xl">
            <AlertTriangle size={24} />
          </div>
          <h2 className="text-lg font-bold text-slate-100">{title}</h2>
        </div>

        <p className="text-sm text-slate-300 mb-4 leading-relaxed">
          {description}
        </p>

        <div className="bg-slate-950 border border-slate-800 rounded-xl p-3 mb-4">
          <span className="text-xs text-slate-400 block mb-1">Para confirmar, escribe el nombre exacto de la instancia:</span>
          <span className="font-mono font-bold text-sm text-slate-100 select-all">{expectedInstanceName}</span>
        </div>

        <input
          type="text"
          value={typedName}
          onChange={(e) => setTypedName(e.target.value)}
          placeholder={`Escribe "${expectedInstanceName}"`}
          className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-sm text-slate-100 mb-6 font-mono focus:outline-none focus:border-red-500 focus:ring-1 focus:ring-red-500"
        />

        <div className="flex justify-end gap-3">
          <button
            onClick={onClose}
            className="px-4 py-2 rounded-xl text-sm font-semibold text-slate-300 hover:bg-slate-800 transition-colors"
          >
            Cancelar
          </button>
          <button
            disabled={!isMatch}
            onClick={handleConfirm}
            className={`px-4 py-2 rounded-xl text-sm font-semibold transition-all ${
              isMatch
                ? "bg-red-600 hover:bg-red-500 text-white shadow-lg shadow-red-600/30"
                : "bg-slate-800 text-slate-500 cursor-not-allowed"
            }`}
          >
            {confirmButtonText}
          </button>
        </div>
      </div>
    </div>
  )
}