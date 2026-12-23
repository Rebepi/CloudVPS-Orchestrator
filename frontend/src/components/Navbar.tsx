import React, { useState, useEffect, useRef, useCallback, useLayoutEffect } from "react"
import { User } from "../lib/api"
import {
  Server, LayoutDashboard, PlusCircle, Activity, Users, LogOut,
  Archive, Zap, Menu, X, Shield, ShieldCheck, ShieldAlert, Sun, Moon
} from "lucide-react"
import { CustomSelect } from "./CustomSelect"

export interface ButtonRect {
  top: number
  left: number
  right: number
  bottom: number
  width: number
  height: number
}

interface Props {
  user: User
  activeTab: string
  onTabChange: (tab: string, rect?: ButtonRect | null) => void
  onLogout: () => void
  onOpenCommandPalette?: () => void
  onOpenMfaModal?: () => void
  motion: "system" | "genie" | "reduced"
  onMotionChange: (value: "system" | "genie" | "reduced") => void
  isTransitioning?: boolean
  theme: "dark" | "light"
  onThemeChange: (theme: "dark" | "light") => void
}

interface Ripple {
  id: number
  x: number
  y: number
}

const SHORTCUT_KEYS: Record<string, string> = {
  dashboard: "1",
  instances: "2",
  create: "3",
  backups: "4",
  automation: "5",
  "node-health": "6",
  "admin-users": "7",
}

export const Navbar: React.FC<Props> = ({
  user,
  activeTab,
  onTabChange,
  onLogout,
  onOpenCommandPalette,
  onOpenMfaModal,
  isTransitioning = false,
  motion,
  onMotionChange,
  theme,
  onThemeChange,
}) => {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false)
  const [userDropdownOpen, setUserDropdownOpen] = useState(false)
  const [ripples, setRipples] = useState<Record<string, Ripple | null>>({})
  const [bouncingTab, setBouncingTab] = useState<string | null>(null)
  const [hoveredTab, setHoveredTab] = useState<string | null>(null)
  const [mousePos, setMousePos] = useState<number | null>(null)
  const effectiveTab = activeTab === "instance-detail" ? "instances" : activeTab

  const [pillStyle, setPillStyle] = useState<{
    left: number
    top: number
    width: number
    height: number
    opacity: number
    stretch: number
  }>({
    left: 0,
    top: 0,
    width: 0,
    height: 0,
    opacity: 0,
    stretch: 1,
  })

  const navContainerRef = useRef<HTMLDivElement>(null)
  const userDropdownRef = useRef<HTMLDivElement>(null)
  const itemRefs = useRef<Record<string, HTMLButtonElement | null>>({})

  useEffect(() => {
    if (!userDropdownOpen) return

    const handleClickOutside = (event: MouseEvent | TouchEvent) => {
      if (userDropdownRef.current && !userDropdownRef.current.contains(event.target as Node)) {
        setUserDropdownOpen(false)
      }
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setUserDropdownOpen(false)
      }
    }

    document.addEventListener("mousedown", handleClickOutside)
    document.addEventListener("touchstart", handleClickOutside)
    document.addEventListener("keydown", handleKeyDown)

    return () => {
      document.removeEventListener("mousedown", handleClickOutside)
      document.removeEventListener("touchstart", handleClickOutside)
      document.removeEventListener("keydown", handleKeyDown)
    }
  }, [userDropdownOpen])


  const isReducedMotion = typeof window !== "undefined"
    && window.matchMedia("(prefers-reduced-motion: reduce)").matches

  const navItems = [
    { id: "dashboard", label: "Panel", icon: LayoutDashboard },
    { id: "instances", label: "Mis Instancias", icon: Server },
    { id: "create", label: "Crear VPS", icon: PlusCircle },
    { id: "backups", label: "Backups", icon: Archive },
    { id: "automation", label: "Automatización", icon: Zap },
  ]

  if (user.role === "admin") {
    navItems.push(
      { id: "node-health", label: "Salud del Nodo", icon: Activity },
      { id: "admin-users", label: "Usuarios y Cuotas", icon: Users }
    )
  }

  const updatePill = useCallback((stretch = false) => {
    const activeEl = itemRefs.current[effectiveTab]
    const container = navContainerRef.current
    if (!activeEl || !container) return

    const elRect = activeEl.getBoundingClientRect()
    const containerRect = container.getBoundingClientRect()

    setPillStyle({
      left: elRect.left - containerRect.left,
      top: elRect.top - containerRect.top,
      width: elRect.width,
      height: elRect.height,
      opacity: 1,
      stretch: stretch ? 1.06 : 1,
    })

    if (stretch) {
      setTimeout(() => {
        setPillStyle(prev => ({ ...prev, stretch: 1 }))
      }, 160)
    }
  }, [effectiveTab])

  useEffect(() => {
    updatePill(!isReducedMotion)
  }, [effectiveTab, updatePill, isReducedMotion])

  useEffect(() => {
    const handleResize = () => updatePill(false)
    window.addEventListener("resize", handleResize)
    return () => window.removeEventListener("resize", handleResize)
  }, [updatePill])

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (isReducedMotion || !window.matchMedia("(hover: hover) and (pointer: fine)").matches) return
    const container = navContainerRef.current
    if (!container) return
    const cRect = container.getBoundingClientRect()
    setMousePos(e.clientX - cRect.left)
  }

  const handleMouseLeave = () => {
    setMousePos(null)
    setHoveredTab(null)
  }

  const getIconScale = (itemId: string): number => {
    if (mousePos === null || isReducedMotion) return 1
    const el = itemRefs.current[itemId]
    const container = navContainerRef.current
    if (!el || !container) return 1

    const cRect = container.getBoundingClientRect()
    const elRect = el.getBoundingClientRect()
    const itemCenterX = elRect.left - cRect.left + elRect.width / 2
    const dist = Math.abs(mousePos - itemCenterX)

    if (dist < 40) return 1.25
    if (dist < 80) return 1.12
    if (dist < 120) return 1.05
    return 1
  }

  const handleTabClick = (
    e: React.MouseEvent<HTMLButtonElement>,
    itemId: string
  ) => {
    if (!isReducedMotion) setBouncingTab(itemId)
    setTimeout(() => setBouncingTab(null), 420)

    if (itemId === activeTab) {
      window.scrollTo({ top: 0, behavior: isReducedMotion ? "auto" : "smooth" })
      return
    }

    const rect = e.currentTarget.getBoundingClientRect()
    const clickX = e.clientX > 0 ? e.clientX - rect.left : rect.width / 2
    const clickY = e.clientY > 0 ? e.clientY - rect.top : rect.height / 2

    const btnRect: ButtonRect = {
      top: rect.top,
      left: rect.left,
      right: rect.right,
      bottom: rect.bottom,
      width: rect.width,
      height: rect.height,
    }

    setRipples(prev => ({
      ...prev,
      [itemId]: { id: Date.now(), x: clickX, y: clickY },
    }))
    setTimeout(() => {
      setRipples(prev => ({ ...prev, [itemId]: null }))
    }, 550)

    onTabChange(itemId, btnRect)
  }

  const handleMobileTabClick = (
    e: React.MouseEvent<HTMLButtonElement>,
    itemId: string
  ) => {
    setMobileMenuOpen(false)
    if (itemId === activeTab) {
      window.scrollTo({ top: 0, behavior: isReducedMotion ? "auto" : "smooth" })
      return
    }

    const rect = e.currentTarget.getBoundingClientRect()
    const btnRect: ButtonRect = {
      top: rect.top,
      left: rect.left,
      right: rect.right,
      bottom: rect.bottom,
      width: rect.width,
      height: rect.height,
    }

    onTabChange(itemId, btnRect)
  }

  const userInitials = (user.email || "AD").slice(0, 2).toUpperCase()

  return (
    <nav className="sticky top-0 z-40 bg-[#050816]/85 backdrop-blur-xl border-b border-white/[0.08] transition-all duration-300 select-none">
      <div className="max-w-[1600px] mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex items-center justify-between h-16">
          <div className="flex items-center gap-6">
            <div
              className="flex items-center gap-3 cursor-pointer group"
              onClick={(e) => {
                const rect = e.currentTarget.getBoundingClientRect()
                onTabChange("dashboard", {
                  top: rect.top,
                  left: rect.left,
                  right: rect.right,
                  bottom: rect.bottom,
                  width: rect.width,
                  height: rect.height,
                })
              }}
            >
              <div className="w-10 h-10 rounded-2xl bg-gradient-to-tr from-indigo-600 via-indigo-500 to-purple-500 flex items-center justify-center shadow-lg shadow-indigo-500/25 border border-white/15 group-hover:scale-105 transition-transform duration-300">
                <Server className="text-white" size={20} />
              </div>
              <div>
                <span className="font-bold text-base text-slate-100 tracking-tight block">
                  Servirtua
                </span>
                <div className="flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
                  <span className="text-[11px] font-mono text-emerald-400 font-semibold tracking-wide">
                    node-01 · En línea
                  </span>
                </div>
              </div>
            </div>

            <div
              ref={navContainerRef}
              onMouseMove={handleMouseMove}
              onMouseLeave={handleMouseLeave}
              className="hidden xl:flex items-center gap-1 pl-2 relative"
            >
              <div
                className="absolute pointer-events-none rounded-xl bg-indigo-600/20 border border-indigo-500/35 shadow-[0_0_20px_rgba(99,102,241,0.25)] transition-[transform,opacity] ease-[cubic-bezier(0.22,1.3,0.36,1)]"
                style={{
                  left: 0,
                  transformOrigin: "left center",
                  transform: `translate(${pillStyle.left}px, ${pillStyle.top}px) scaleX(${pillStyle.width / 100 * pillStyle.stretch})`,
                  width: "100px",
                  height: `${pillStyle.height}px`,
                  top: 0,
                  opacity: pillStyle.opacity,
                  transitionDuration: isReducedMotion ? "0ms" : "420ms",
                }}
              />

              {navItems.map((item) => {
                const Icon = item.icon
                const isActive = effectiveTab === item.id
                const ripple = ripples[item.id]
                const isBouncing = bouncingTab === item.id
                const shortcut = SHORTCUT_KEYS[item.id]
                const scale = getIconScale(item.id)

                return (
                  <div key={item.id} className="relative group">
                    <button
                      ref={(el) => {
                        itemRefs.current[item.id] = el
                      }}
                      data-nav-id={item.id}
                      aria-current={isActive ? "page" : undefined}
                      onClick={(e) => handleTabClick(e, item.id)}
                      onFocus={() => setHoveredTab(item.id)}
                      onBlur={() => setHoveredTab(null)}
                      onMouseEnter={() => setHoveredTab(item.id)}
                      onMouseLeave={() => setHoveredTab(null)}
                      className={`relative overflow-hidden flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-semibold transition-all duration-200 active:scale-[0.96] focus-visible:ring-2 focus-visible:ring-indigo-400 focus-visible:ring-offset-2 focus-visible:ring-offset-slate-950 focus:outline-none ${isActive
                          ? "text-indigo-300 shadow-[0_0_15px_rgba(99,102,241,0.2)]"
                          : "text-slate-400 hover:text-slate-100 hover:bg-slate-800/40"
                        }`}
                    >
                      {ripple && (
                        <span
                          className="nav-ripple-dot"
                          style={{
                            left: `${ripple.x}px`,
                            top: `${ripple.y}px`,
                          }}
                        />
                      )}

                      <span
                        className={`inline-flex items-center justify-center transition-transform duration-300 ease-[cubic-bezier(.22,1.3,.36,1)] origin-bottom ${isBouncing ? "dock-bounce" : ""
                          }`}
                        style={{
                          transform: isBouncing ? undefined : `scale(${scale})`,
                        }}
                      >
                        <Icon
                          size={15}
                          className={`transition-colors duration-200 ${isActive ? "text-indigo-400" : "text-slate-500 group-hover:text-slate-300"
                            }`}
                        />
                      </span>

                      <span className="relative z-10">{item.label}</span>
                    </button>

                    {hoveredTab === item.id && shortcut && (
                      <div className="absolute top-full left-1/2 -translate-x-1/2 mt-2 px-2.5 py-1 bg-slate-900/95 border border-white/10 rounded-lg text-[10px] text-slate-300 font-mono shadow-2xl pointer-events-none z-50 whitespace-nowrap animate-in fade-in duration-150">
                        <span>{item.label}</span>
                        <span className="ml-1.5 text-indigo-400 font-bold">Alt+{shortcut}</span>
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          </div>

          <div className="flex items-center gap-3">
            <div className="relative inline-flex items-center p-1 rounded-full bg-slate-200/90 dark:bg-slate-950/80 border border-slate-300/80 dark:border-white/10 shadow-inner backdrop-blur-md select-none">
              <div
                className={`absolute top-1 bottom-1 w-[calc(50%-4px)] rounded-full transition-all duration-300 ease-out pointer-events-none ${
                  theme === "light"
                    ? "left-1 bg-gradient-to-r from-amber-400 via-amber-300 to-yellow-400 shadow-[0_2px_10px_rgba(245,158,11,0.35)]"
                    : "left-[calc(50%+2px)] bg-gradient-to-r from-indigo-600 via-indigo-500 to-purple-600 shadow-[0_2px_12px_rgba(99,102,241,0.4)]"
                }`}
              />
              <button
                type="button"
                onClick={() => onThemeChange("light")}
                className={`relative z-10 flex items-center justify-center gap-1.5 w-9 sm:w-20 py-1.5 rounded-full text-xs font-bold transition-all duration-200 active:scale-95 ${
                  theme === "light"
                    ? "text-slate-950"
                    : "text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200"
                }`}
                title="Activar modo claro"
                aria-label="Modo claro"
              >
                <Sun
                  size={14}
                  className={`transition-transform duration-300 ${
                    theme === "light" ? "rotate-90 scale-110 text-slate-950" : "text-slate-400"
                  }`}
                />
                <span className="hidden sm:inline text-xs tracking-tight">Claro</span>
              </button>
              <button
                type="button"
                onClick={() => onThemeChange("dark")}
                className={`relative z-10 flex items-center justify-center gap-1.5 w-9 sm:w-20 py-1.5 rounded-full text-xs font-bold transition-all duration-200 active:scale-95 ${
                  theme === "dark"
                    ? "text-white"
                    : "text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200"
                }`}
                title="Activar modo oscuro"
                aria-label="Modo oscuro"
              >
                <Moon
                  size={14}
                  className={`transition-transform duration-300 ${
                    theme === "dark" ? "-rotate-12 scale-110 text-white" : "text-slate-400"
                  }`}
                />
                <span className="hidden sm:inline text-xs tracking-tight">Oscuro</span>
              </button>
            </div>

            <div className="relative" ref={userDropdownRef}>
              <button
                aria-label="Preferencias y cuenta"
                aria-expanded={userDropdownOpen}
                onClick={() => setUserDropdownOpen(!userDropdownOpen)}
                className="flex items-center gap-2.5 p-1.5 pr-3 rounded-2xl bg-slate-900/60 hover:bg-slate-800/70 border border-white/[0.08] transition-all active:scale-95 focus-visible:ring-2 focus-visible:ring-indigo-400 focus:outline-none"
              >
                <div className="w-8 h-8 rounded-xl bg-gradient-to-tr from-purple-600 to-indigo-600 flex items-center justify-center text-xs font-bold text-white shadow-md shadow-indigo-600/20">
                  {userInitials}
                </div>
                <div className="text-left hidden sm:block">
                  <span className="text-xs font-semibold text-slate-200 block truncate max-w-[140px]">
                    {user.email.split("@")[0]}
                  </span>
                  <span className="text-[10px] font-mono uppercase font-bold text-purple-400 block tracking-wider">
                    {user.role}
                  </span>
                </div>
              </button>

              {userDropdownOpen && (
                <div
                  style={{ backgroundColor: "#0b101f", opacity: 1 }}
                  className="absolute right-0 mt-2 w-64 bg-[#0b101f] border border-slate-700/80 rounded-2xl p-2.5 shadow-[0_25px_60px_-15px_rgba(0,0,0,0.98),0_0_35px_rgba(99,102,241,0.18)] ring-1 ring-white/10 z-50 animate-in fade-in zoom-in-95 duration-200"
                >
                  <div className="p-3 border-b border-white/[0.08] mb-1">
                    <p className="text-xs font-semibold text-slate-200 truncate">{user.email}</p>
                    <div className="flex items-center gap-2 mt-1">
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-purple-500/20 text-purple-300 border border-purple-500/30">
                        {user.role}
                      </span>
                      <button
                        onClick={() => { setUserDropdownOpen(false); onOpenMfaModal?.() }}
                        className={`text-[11px] font-mono flex items-center gap-1 px-2 py-0.5 rounded-full border transition-colors ${user.mfa_enabled
                            ? "text-emerald-400 border-emerald-500/30 bg-emerald-500/10 hover:bg-emerald-500/20"
                            : "text-amber-400 border-amber-500/30 bg-amber-500/10 hover:bg-amber-500/20"
                          }`}
                        title={user.mfa_enabled ? "2FA activo — Haz clic para gestionar" : "2FA inactivo — Haz clic para activar"}
                      >
                        {user.mfa_enabled
                          ? <><ShieldCheck size={11} /> 2FA Activo</>
                          : <><ShieldAlert size={11} /> Activar 2FA</>}
                      </button>
                    </div>
                  </div>

                  <button
                    onClick={() => { setUserDropdownOpen(false); onOpenMfaModal?.() }}
                    className={`w-full text-left px-3 py-2.5 rounded-xl text-xs font-semibold flex items-center gap-2.5 transition-all border mt-1 ${user.mfa_enabled
                        ? "text-emerald-300 border-emerald-500/20 bg-emerald-500/5 hover:bg-emerald-500/15"
                        : "text-amber-300 border-amber-500/25 bg-amber-500/5 hover:bg-amber-500/15"
                      }`}
                  >
                    {user.mfa_enabled
                      ? <ShieldCheck size={14} className="text-emerald-400 flex-shrink-0" />
                      : <ShieldAlert size={14} className="text-amber-400 flex-shrink-0" />}
                    <span className="flex-1">{user.mfa_enabled ? "Seguridad · 2FA Activo" : "Activar 2FA (recomendado)"}</span>
                  </button>

                  <div className="my-1 border-t border-white/[0.06]" />

                  <div className="px-3 py-2 space-y-1.5">
                    <span className="text-xs font-semibold text-slate-300 block">
                      Animación de pantallas
                    </span>
                    <CustomSelect
                      ariaLabel="Animación de pantallas"
                      value={motion}
                      onChange={(val) => onMotionChange(val as "system" | "genie" | "reduced")}
                      options={[
                        { value: "system", label: "Según el sistema" },
                        { value: "genie", label: "Genie-Lite" },
                        { value: "reduced", label: "Movimiento reducido" },
                      ]}
                      className="w-full"
                    />
                  </div>
                  <div className="my-1 border-t border-white/[0.08]" />

                  <button
                    onClick={() => {
                      setUserDropdownOpen(false)
                      onLogout()
                    }}
                    className="w-full text-left px-3 py-2 rounded-xl text-xs text-red-300 hover:bg-red-500/15 flex items-center gap-2.5 transition-colors"
                  >
                    <LogOut size={14} className="text-red-400" />
                    <span>Cerrar Sesión</span>
                  </button>
                </div>
              )}
            </div>

            <button
              data-nav-menu="true"
              aria-expanded={mobileMenuOpen}
              onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
              className="xl:hidden p-2 rounded-xl text-slate-400 hover:text-white hover:bg-slate-800/60 transition-colors"
              aria-label="Abrir menú"
            >
              {mobileMenuOpen ? <X size={20} /> : <Menu size={20} />}
            </button>
          </div>
        </div>

        {mobileMenuOpen && (
          <div className="xl:hidden py-4 border-t border-white/[0.08] space-y-1 animate-in fade-in duration-200">
            {navItems.map((item) => {
              const Icon = item.icon
              const isActive = effectiveTab === item.id
              return (
                <button
                  key={item.id}
                  data-nav-id={item.id}
                  aria-current={isActive ? "page" : undefined}
                  onClick={(e) => handleMobileTabClick(e, item.id)}
                  className={`w-full flex items-center gap-3 px-4 py-3 rounded-xl text-xs font-semibold transition-all active:scale-[0.98] ${isActive
                      ? "bg-indigo-600/20 text-indigo-300 border border-indigo-500/30 shadow-sm shadow-indigo-500/10"
                      : "text-slate-400 hover:text-slate-100 hover:bg-slate-800/40"
                    }`}
                >
                  <Icon
                    size={16}
                    className={isActive ? "text-indigo-400" : "text-slate-500"}
                  />
                  <span>{item.label}</span>
                </button>
              )
            })}
          </div>
        )}
      </div>

      {isTransitioning && (
        <div className="absolute bottom-0 left-0 right-0 h-[2px] overflow-hidden pointer-events-none">
          <div className="anim-progress-bar w-full h-full bg-gradient-to-r from-indigo-500 via-purple-500 to-pink-500 shadow-[0_0_12px_rgba(168,85,247,0.8)]" />
        </div>
      )}
    </nav>
  )
}