import React, { useState, useEffect } from "react"
import { Search, Server, PlusCircle, Archive, Zap, Activity, Users, RefreshCw, X } from "lucide-react"

interface ActionItem {
  id: string
  title: string
  subtitle: string
  icon: React.ElementType
  category: "Navegación" | "Acción Rápida"
  action: () => void
}

interface Props {
  isOpen: boolean
  onClose: () => void
  onNavigateTab: (tab: string) => void
  onTriggerRefresh: () => void
}

export const CommandPalette: React.FC<Props> = ({
  isOpen,
  onClose,
  onNavigateTab,
  onTriggerRefresh
}) => {
  const [query, setQuery] = useState("")

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault()
        if (isOpen) {
          onClose()
        } else {
          setQuery("")
        }
      } else if (e.key === "Escape" && isOpen) {
        onClose()
      }
    }

    window.addEventListener("keydown", handleKeyDown)
    return () => window.removeEventListener("keydown", handleKeyDown)
  }, [isOpen, onClose])

  if (!isOpen) return null

  const items: ActionItem[] = [
    {
      id: "create-vps",
      title: "Crear Nueva Máquina Virtual (VPS)",
      subtitle: "Aprovisionar un nuevo servidor virtual KVM",
      icon: PlusCircle,
      category: "Acción Rápida",
      action: () => {
        onNavigateTab("create")
        onClose()
      }
    },
    {
      id: "refresh-data",
      title: "Refrescar Métricas de Capacidad",
      subtitle: "Actualizar telemetría de CPU, RAM y almacenamiento",
      icon: RefreshCw,
      category: "Acción Rápida",
      action: () => {
        onTriggerRefresh()
        onClose()
      }
    },
    {
      id: "nav-dashboard",
      title: "Ir al Panel Principal",
      subtitle: "Monitoreo en vivo de capacidad del cluster",
      icon: Server,
      category: "Navegación",
      action: () => {
        onNavigateTab("dashboard")
        onClose()
      }
    },
    {
      id: "nav-instances",
      title: "Ver Catálogo de Instancias",
      subtitle: "Listado de todos los servidores creados",
      icon: Server,
      category: "Navegación",
      action: () => {
        onNavigateTab("instances")
        onClose()
      }
    },
    {
      id: "nav-backups",
      title: "Gestionar Backups y Snapshots",
      subtitle: "Copias de seguridad del sistema y políticas de retención",
      icon: Archive,
      category: "Navegación",
      action: () => {
        onNavigateTab("backups")
        onClose()
      }
    },
    {
      id: "nav-node-health",
      title: "Diagnóstico y Salud del Nodo",
      subtitle: "Verificación de libvirt, qemu y virtualización de hardware",
      icon: Activity,
      category: "Navegación",
      action: () => {
        onNavigateTab("node-health")
        onClose()
      }
    },
    {
      id: "nav-users",
      title: "Administración de Usuarios y Cuotas",
      subtitle: "Crear invitaciones, asignar límites de RAM y vCPU",
      icon: Users,
      category: "Navegación",
      action: () => {
        onNavigateTab("admin-users")
        onClose()
      }
    }
  ]

  const filtered = items.filter(
    (item) =>
      item.title.toLowerCase().includes(query.toLowerCase()) ||
      item.subtitle.toLowerCase().includes(query.toLowerCase())
  )

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center pt-24 px-4 bg-slate-950/70 backdrop-blur-md animate-in fade-in duration-200">
      <div
        className="w-full max-w-xl glass-card rounded-3xl overflow-hidden shadow-2xl border border-white/[0.12] animate-in zoom-in-95 duration-200"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="p-4 border-b border-white/[0.08] flex items-center gap-3">
          <Search size={18} className="text-slate-400" />
          <input
            type="text"
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Escribe una acción o sección..."
            className="flex-1 bg-transparent text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none"
          />
          <button
            onClick={onClose}
            className="p-1 text-slate-400 hover:text-white rounded-lg transition-colors"
          >
            <X size={16} />
          </button>
        </div>

        <div className="max-h-80 overflow-y-auto p-2 space-y-1">
          {filtered.length === 0 ? (
            <div className="p-6 text-center text-xs text-slate-400">
              No se encontraron acciones para "{query}"
            </div>
          ) : (
            filtered.map((item) => {
              const Icon = item.icon
              return (
                <button
                  key={item.id}
                  onClick={item.action}
                  className="w-full text-left p-3 rounded-2xl hover:bg-slate-800/60 flex items-center justify-between group transition-colors"
                >
                  <div className="flex items-center gap-3">
                    <div className="w-8 h-8 rounded-xl bg-indigo-500/15 text-indigo-400 flex items-center justify-center border border-indigo-500/20 group-hover:scale-105 transition-transform">
                      <Icon size={16} />
                    </div>
                    <div>
                      <p className="text-xs font-semibold text-slate-200 group-hover:text-white">
                        {item.title}
                      </p>
                      <p className="text-[11px] text-slate-400">{item.subtitle}</p>
                    </div>
                  </div>
                  <span className="text-[10px] font-mono uppercase px-2 py-0.5 rounded bg-slate-800/80 text-slate-400 border border-slate-700/60">
                    {item.category}
                  </span>
                </button>
              )
            })
          )}
        </div>

        <div className="p-3 bg-slate-950/60 border-t border-white/[0.06] flex items-center justify-between text-[11px] text-slate-400">
          <span>Usa las teclas para navegar</span>
          <kbd className="px-2 py-0.5 text-[10px] font-mono bg-slate-800 text-slate-300 rounded border border-slate-700">
            ESC para salir
          </kbd>
        </div>
      </div>
    </div>
  )
}