import React, { useState, useRef, useEffect } from "react"
import { createPortal } from "react-dom"
import { Play, Square, Power, RefreshCw, Trash2, Maximize2, ShieldCheck, MoreVertical, Shield } from "lucide-react"
import { ConfirmDestructiveDialog } from "./ConfirmDestructiveDialog"

interface Props {
  instanceId: number
  instanceName: string
  status: string
  isProtected: boolean
  onAction: (action: string, options?: any) => Promise<void>
  onDelete: () => Promise<void>
  onResizeOpen?: () => void
}

export const InstanceActions: React.FC<Props> = ({
  instanceId,
  instanceName,
  status,
  isProtected,
  onAction,
  onDelete,
  onResizeOpen
}) => {
  const [loadingAction, setLoadingAction] = useState<string | null>(null)
  const [isDeleteDialogOpen, setIsDeleteDialogOpen] = useState(false)
  const [isForceStopOpen, setIsForceStopOpen] = useState(false)
  const [menuOpen, setMenuOpen] = useState(false)
  const [menuPos, setMenuPos] = useState<{ top: number; right: number } | null>(null)
  const buttonRef = useRef<HTMLButtonElement | null>(null)

  const toggleMenu = (e: React.MouseEvent) => {
    e.stopPropagation()
    if (!menuOpen && buttonRef.current) {
      const rect = buttonRef.current.getBoundingClientRect()
      const spaceBelow = window.innerHeight - rect.bottom
      const menuHeight = 150
      const openUpwards = spaceBelow < menuHeight && rect.top > menuHeight

      setMenuPos({
        top: openUpwards ? rect.top - menuHeight : rect.bottom + 6,
        right: Math.max(12, window.innerWidth - rect.right)
      })
      setMenuOpen(true)
    } else {
      setMenuOpen(false)
    }
  }

  useEffect(() => {
    if (!menuOpen) return
    const handleClose = () => setMenuOpen(false)
    window.addEventListener("scroll", handleClose, true)
    window.addEventListener("resize", handleClose)
    return () => {
      window.removeEventListener("scroll", handleClose, true)
      window.removeEventListener("resize", handleClose)
    }
  }, [menuOpen])

  const handleActionClick = async (action: string, options?: any) => {
    setLoadingAction(action)
    setMenuOpen(false)
    try {
      await onAction(action, options)
    } finally {
      setLoadingAction(null)
    }
  }

  const handleDeleteConfirm = async () => {
    setIsDeleteDialogOpen(false)
    setLoadingAction("delete")
    try {
      await onDelete()
    } finally {
      setLoadingAction(null)
    }
  }

  const handleForceStopConfirm = async () => {
    setIsForceStopOpen(false)
    await handleActionClick("force_stop", { force: true })
  }

  if (isProtected) {
    return (
      <div
        className="flex items-center gap-1.5 px-3 py-1.5 bg-purple-500/10 border border-purple-500/30 text-purple-300 rounded-xl text-xs font-semibold shadow-sm"
        title="Instancia o anfitrión protegido: las acciones destructivas o de control están restringidas."
      >
        <ShieldCheck size={14} className="text-purple-400" />
        <span>Protegido</span>
      </div>
    )
  }

  const isRunning = status === "running"
  const isStopped = status === "stopped"
  const isProvisioning = status === "provisioning" || status === "deleting"

  return (
    <>
      <div className="flex items-center gap-1.5 relative">
        {isStopped && (
          <button
            disabled={loadingAction !== null || isProvisioning}
            onClick={() => handleActionClick("start")}
            className="flex items-center gap-1.5 px-3 py-1.5 bg-emerald-600/90 hover:bg-emerald-500 text-white rounded-xl text-xs font-bold transition-all shadow-md shadow-emerald-600/25 active:scale-95 disabled:opacity-50"
            title="Encender esta máquina virtual"
          >
            {loadingAction === "start" ? (
              <RefreshCw size={13} className="animate-spin" />
            ) : (
              <Play size={13} className="fill-white" />
            )}
            <span>Iniciar</span>
          </button>
        )}

        {isRunning && (
          <>
            <button
              disabled={loadingAction !== null}
              onClick={() => handleActionClick("shutdown", { force: false })}
              className="flex items-center gap-1.5 px-3 py-1.5 bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border border-amber-500/30 rounded-xl text-xs font-semibold transition-all active:scale-95 disabled:opacity-50"
              title="Apagado ordenado ACPI"
            >
              {loadingAction === "shutdown" ? (
                <RefreshCw size={13} className="animate-spin text-amber-400" />
              ) : (
                <Power size={13} />
              )}
              <span className="hidden sm:inline">Apagar</span>
            </button>

            <button
              disabled={loadingAction !== null}
              onClick={() => handleActionClick("reboot")}
              className="p-1.5 bg-slate-800/80 hover:bg-slate-700/80 text-slate-300 hover:text-white border border-white/[0.08] rounded-xl transition-all active:scale-95 disabled:opacity-50"
              title="Reiniciar servidor"
            >
              <RefreshCw size={14} className={loadingAction === "reboot" ? "animate-spin text-indigo-400" : ""} />
            </button>
          </>
        )}

        <div className="relative">
          <button
            ref={buttonRef}
            onClick={toggleMenu}
            className={`p-1.5 border rounded-xl transition-colors ${menuOpen
                ? "bg-slate-700 text-white border-indigo-500/50"
                : "bg-slate-800/60 hover:bg-slate-700/80 text-slate-400 hover:text-white border-white/[0.08]"
              }`}
            title="Más opciones"
          >
            <MoreVertical size={15} />
          </button>

          {menuOpen && menuPos && createPortal(
            <>
              <div
                className="fixed inset-0 z-[9998] bg-transparent"
                onClick={() => setMenuOpen(false)}
              />
              <div
                style={{
                  position: "fixed",
                  top: `${menuPos.top}px`,
                  right: `${menuPos.right}px`,
                  zIndex: 9999,
                }}
                className="w-48 glass-card border border-white/10 bg-slate-900/95 backdrop-blur-2xl rounded-2xl p-1.5 shadow-2xl animate-in fade-in zoom-in-95 duration-150"
                onClick={(e) => e.stopPropagation()}
              >
                {onResizeOpen && (
                  <button
                    onClick={() => {
                      setMenuOpen(false)
                      onResizeOpen()
                    }}
                    className="w-full text-left px-3 py-2 rounded-xl text-xs text-slate-300 hover:bg-slate-800/70 hover:text-white flex items-center gap-2 transition-colors"
                  >
                    <Maximize2 size={13} className="text-indigo-400" />
                    <span>Redimensionar</span>
                  </button>
                )}

                {isRunning && (
                  <button
                    onClick={() => {
                      setMenuOpen(false)
                      setIsForceStopOpen(true)
                    }}
                    className="w-full text-left px-3 py-2 rounded-xl text-xs text-amber-300 hover:bg-amber-500/15 flex items-center gap-2 transition-colors"
                  >
                    <Square size={13} className="text-amber-400" />
                    <span>Forzar Parada</span>
                  </button>
                )}

                {!isProtected && (
                  <>
                    <div className="my-1 border-t border-white/[0.08]" />
                    <button
                      onClick={() => {
                        setMenuOpen(false)
                        setIsDeleteDialogOpen(true)
                      }}
                      className="w-full text-left px-3 py-2 rounded-xl text-xs text-red-300 hover:bg-red-500/15 flex items-center gap-2 transition-colors"
                    >
                      <Trash2 size={13} className="text-red-400" />
                      <span>Eliminar VM</span>
                    </button>
                  </>
                )}
              </div>
            </>,
            document.body
          )}
        </div>
      </div>

      <ConfirmDestructiveDialog
        isOpen={isDeleteDialogOpen}
        title="Eliminar Instancia VPS"
        description="Esta acción detendrá la VM, destruirá su disco virtual y liberará las reservas asignadas. Los datos no se podrán recuperar."
        expectedInstanceName={instanceName}
        confirmButtonText="Eliminar Definitivamente"
        onConfirm={handleDeleteConfirm}
        onClose={() => setIsDeleteDialogOpen(false)}
      />

      <ConfirmDestructiveDialog
        isOpen={isForceStopOpen}
        title="Confirmar Parada Forzada"
        description="Forzar la parada interrumpe el proceso QEMU inmediatamente. Úsalo si el sistema operativo no responde al apagado ordenado. Puede generar inconsistencias en disco."
        expectedInstanceName={instanceName}
        confirmButtonText="Forzar Parada Inmediata"
        onConfirm={handleForceStopConfirm}
        onClose={() => setIsForceStopOpen(false)}
      />
    </>
  )
}