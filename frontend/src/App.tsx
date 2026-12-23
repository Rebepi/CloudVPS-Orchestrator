import React, { useState, useEffect, useCallback, useRef } from "react"
import { api, User } from "./lib/api"
import { Navbar, ButtonRect } from "./components/Navbar"
import { PageTransitionContainer } from "./components/PageTransitionContainer"
import { Login } from "./pages/Login"
import { InvitationPage } from "./pages/InvitationPage"
import { Dashboard } from "./pages/Dashboard"
import { InstancesCatalog } from "./pages/InstancesCatalog"
import { CreateInstanceModal } from "./pages/CreateInstanceModal"
import { InstanceDetail } from "./pages/InstanceDetail"
import { NodeHealth } from "./pages/NodeHealth"
import { UsersAdmin } from "./pages/UsersAdmin"
import { BackupsPage } from "./pages/BackupsPage"
import { AutomationPage } from "./pages/AutomationPage"
import { WebTerminalPage } from "./pages/WebTerminalPage"
import { CommandPalette } from "./components/CommandPalette"
import { MfaSecurityModal } from "./components/MfaSecurityModal"
import { RefreshCw } from "lucide-react"

const navigableTabs = new Set(["dashboard", "instances", "create", "instance-detail", "backups", "automation", "node-health", "admin-users", "terminal"])
const locationTab = () => {
  const tab = new URLSearchParams(location.search).get("tab") || "dashboard"
  return navigableTabs.has(tab) ? tab : "dashboard"
}
const locationInstanceId = () => {
  const idStr = new URLSearchParams(location.search).get("id")
  return idStr ? parseInt(idStr, 10) || null : null
}

export const App: React.FC = () => {
  const [currentUser, setCurrentUser] = useState<User | null>(null)
  const [authChecking, setAuthChecking] = useState(true)
  const [viewMode, setViewMode] = useState<"login" | "invite">("login")
  const [activeTab, setActiveTab] = useState(locationTab)
  const [selectedInstanceId, setSelectedInstanceId] = useState<number | null>(locationInstanceId)
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false)
  const [mfaModalOpen, setMfaModalOpen] = useState(false)
  const [isTransitioning, setIsTransitioning] = useState(false)
  const [motion, setMotion] = useState<"system" | "genie" | "reduced">(() => {
    try {
      const saved = localStorage.getItem("vps-page-motion")
      return saved === "system" || saved === "reduced" ? saved : "genie"
    } catch { return "genie" }
  })
  const changeMotion = (value: "system" | "genie" | "reduced") => {
    setMotion(value)
    try { localStorage.setItem("vps-page-motion", value) } catch {}
  }

  const [theme, setTheme] = useState<"dark" | "light">(() => {
    try {
      const saved = localStorage.getItem("vps-theme")
      return saved === "light" ? "light" : "dark"
    } catch { return "dark" }
  })

  useEffect(() => {
    const html = document.documentElement
    if (theme === "light") {
      html.classList.add("light")
      html.classList.remove("dark")
    } else {
      html.classList.remove("light")
      html.classList.add("dark")
    }
    try { localStorage.setItem("vps-theme", theme) } catch {}
  }, [theme])

  const [transitionTrigger, setTransitionTrigger] = useState<{
    incomingRect: ButtonRect | null
    outgoingRect: ButtonRect | null
    timestamp: number
  } | null>(null)

  const fromHistory = useRef(false)
  const capturedOrigin = useRef<ButtonRect | null>(null)
  const activeTabRef = useRef(activeTab)
  activeTabRef.current = activeTab
  const previousTabRef = useRef<string>("instances")

  useEffect(() => {
    const checkSession = async () => {
      try {
        const u = await api.auth.me()
        setCurrentUser(u)
      } catch {
        setCurrentUser(null)
      } finally {
        setAuthChecking(false)
      }
    }

    const checkInvite = () => {
      if (window.location.pathname === "/invite" || window.location.pathname.startsWith("/invite") || window.location.search.includes("token=") || window.location.hash.includes("token=")) {
        setViewMode("invite")
      }
    }
    checkInvite()
    window.addEventListener("popstate", checkInvite)

    checkSession()

    return () => {
      window.removeEventListener("popstate", checkInvite)
    }
  }, [])

  const handleLogout = async () => {
    try {
      await api.auth.logout()
    } finally {
      setCurrentUser(null)
      setActiveTab("dashboard")
      setSelectedInstanceId(null)
    }
  }

  const handleNavigateTab = useCallback((
    tab: string,
    originArg?: ButtonRect | HTMLElement | React.MouseEvent | null,
    targetInstanceId?: number | null
  ) => {
    const current = activeTabRef.current
    if (current && current !== "instance-detail") {
      previousTabRef.current = current
    }

    if (tab === current && tab !== "instance-detail") {
      window.scrollTo({ top: 0, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" })
      return
    }

    let inRect: ButtonRect | null = null
    let outRect: ButtonRect | null = null

    if (!originArg && capturedOrigin.current) {
      inRect = capturedOrigin.current
    } else if (originArg && "top" in originArg && "left" in originArg && typeof (originArg as any).width === "number") {
      inRect = originArg as ButtonRect
    } else if (originArg && "currentTarget" in (originArg as any)) {
      const target = (originArg as any).currentTarget as HTMLElement
      const r = target.getBoundingClientRect()
      inRect = { top: r.top, left: r.left, right: r.right, bottom: r.bottom, width: r.width, height: r.height }
    } else if (originArg && originArg instanceof HTMLElement) {
      const r = originArg.getBoundingClientRect()
      inRect = { top: r.top, left: r.left, right: r.right, bottom: r.bottom, width: r.width, height: r.height }
    } else {
      const lookupTab = tab === "instance-detail" ? "instances" : tab
      const navBtn = document.querySelector(`[data-nav-id="${lookupTab}"]`)
      if (navBtn) {
        const r = navBtn.getBoundingClientRect()
        inRect = { top: r.top, left: r.left, right: r.right, bottom: r.bottom, width: r.width, height: r.height }
      } else {
        const searchBtn = document.querySelector("[data-nav-search]")
        if (searchBtn) {
          const r = searchBtn.getBoundingClientRect()
          inRect = { top: r.top, left: r.left, right: r.right, bottom: r.bottom, width: r.width, height: r.height }
        }
      }
    }

    const currentLookupTab = current === "instance-detail" ? "instances" : current
    const currentNavBtn = document.querySelector(`[data-nav-id="${currentLookupTab}"]`)
    if (currentNavBtn) {
      const r = currentNavBtn.getBoundingClientRect()
      outRect = { top: r.top, left: r.left, right: r.right, bottom: r.bottom, width: r.width, height: r.height }
    }

    setIsTransitioning(true)
    setTransitionTrigger({
      incomingRect: inRect,
      outgoingRect: outRect,
      timestamp: Date.now(),
    })

    if (!fromHistory.current && navigableTabs.has(tab)) {
      const url = new URL(location.href)
      url.searchParams.set("tab", tab)
      if (tab === "instance-detail" && targetInstanceId) {
        url.searchParams.set("id", String(targetInstanceId))
      } else if (tab !== "instance-detail") {
        url.searchParams.delete("id")
      }
      history.pushState(history.state, "", url)
    }
    setActiveTab(tab)
    if (tab === "instance-detail") {
      if (targetInstanceId !== undefined && targetInstanceId !== null) {
        setSelectedInstanceId(targetInstanceId)
      }
    } else {
      setSelectedInstanceId(null)
    }
  }, [])

  useEffect(() => {
    if (!currentUser) return
    const navigateHistory = () => {
      fromHistory.current = true
      const tab = locationTab()
      const instId = locationInstanceId()
      handleNavigateTab(tab, null, instId)
      fromHistory.current = false
    }
    window.addEventListener("popstate", navigateHistory)
    return () => window.removeEventListener("popstate", navigateHistory)
  }, [currentUser, handleNavigateTab])

  const handleInstanceSelect = (id: number, e?: React.MouseEvent) => {
    setSelectedInstanceId(id)
    handleNavigateTab("instance-detail", e || null, id)
  }

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (!currentUser) return
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault()
        setCommandPaletteOpen(true)
        return
      }
      if (e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey) {
        const keyMap: Record<string, string> = {
          "1": "dashboard",
          "2": "instances",
          "3": "create",
          "4": "backups",
          "5": "automation",
          "6": currentUser.role === "admin" ? "node-health" : "",
          "7": currentUser.role === "admin" ? "admin-users" : "",
        }
        const target = keyMap[e.key]
        if (target) {
          e.preventDefault()
          handleNavigateTab(target)
        }
      }
    }
    window.addEventListener("keydown", handleKeyDown)
    return () => window.removeEventListener("keydown", handleKeyDown)
  }, [currentUser, handleNavigateTab])

  if (authChecking) {
    return (
      <div className="min-h-screen bg-[#050816] flex items-center justify-center">
        <div className="flex items-center gap-3 text-slate-400">
          <RefreshCw className="animate-spin text-indigo-500" size={24} />
          <span className="text-sm font-medium">Iniciando entorno seguro...</span>
        </div>
      </div>
    )
  }

  const isInvite = viewMode === "invite" ||
    window.location.pathname === "/invite" ||
    window.location.pathname.startsWith("/invite") ||
    window.location.search.includes("token=") ||
    window.location.hash.includes("token=")

  if (isInvite) {
    return (
      <InvitationPage
        onRegisterSuccess={(u) => {
          setCurrentUser(u)
          setViewMode("login")
          try {
            window.history.replaceState({}, "", "/")
          } catch {}
        }}
        onBackToLogin={() => {
          setViewMode("login")
          try {
            window.history.replaceState({}, "", "/")
          } catch {}
        }}
      />
    )
  }

  if (!currentUser) {
    return (
      <Login
        onLoginSuccess={(u) => setCurrentUser(u)}
        onGoToInvite={() => setViewMode("invite")}
      />
    )
  }

  if (activeTab === "terminal" && selectedInstanceId) {
    return (
      <WebTerminalPage
        instanceId={selectedInstanceId}
        onBack={() => handleNavigateTab("instance-detail", null, selectedInstanceId)}
      />
    )
  }

  const renderTabContent = (tab: string) => {
    switch (tab) {
      case "dashboard":
        return (
          <Dashboard
            user={currentUser}
            onSelectInstance={(id) => handleInstanceSelect(id)}
            onNavigateCreate={() => handleNavigateTab("create")}
            onNavigateTab={(t) => handleNavigateTab(t)}
          />
        )
      case "instances":
        return (
          <InstancesCatalog
            onSelectInstance={(id) => handleInstanceSelect(id)}
            onNavigateCreate={() => handleNavigateTab("create")}
            onNavigateTab={(t) => handleNavigateTab(t)}
          />
        )
      case "create":
        return (
          <CreateInstanceModal
            onSuccess={(id) => handleInstanceSelect(id)}
            onCancel={() => handleNavigateTab("dashboard")}
            onNavigateTab={(t) => handleNavigateTab(t)}
          />
        )
      case "instance-detail":
        return selectedInstanceId ? (
          <InstanceDetail
            instanceId={selectedInstanceId}
            onBack={() => handleNavigateTab(previousTabRef.current || "instances")}
          />
        ) : (
          <Dashboard
            user={currentUser}
            onSelectInstance={(id) => handleInstanceSelect(id)}
            onNavigateCreate={() => handleNavigateTab("create")}
            onNavigateTab={(t) => handleNavigateTab(t)}
          />
        )
      case "backups":
        return (
          <BackupsPage
            onNavigateTab={(t) => handleNavigateTab(t)}
            onSelectInstance={(id) => handleInstanceSelect(id)}
          />
        )
      case "automation":
        return (
          <AutomationPage
            onNavigateTab={(t) => handleNavigateTab(t)}
            onSelectInstance={(id) => handleInstanceSelect(id)}
          />
        )
      case "node-health":
        return currentUser.role === "admin" ? (
          <NodeHealth onNavigateTab={(t) => handleNavigateTab(t)} />
        ) : null
      case "admin-users":
        return currentUser.role === "admin" ? (
          <UsersAdmin
            currentUser={currentUser}
            onNavigateTab={(t) => handleNavigateTab(t)}
          />
        ) : null
      default:
        return null
    }
  }

  return (
    <div className={`min-h-screen flex flex-col font-sans selection:bg-indigo-500 selection:text-white bg-radial-grid ${theme === "light" ? "bg-slate-50 text-slate-900" : "bg-[#050816] text-slate-100"}`}>
      <Navbar
        user={currentUser}
        activeTab={activeTab}
        onTabChange={(tab, rect) => handleNavigateTab(tab, rect)}
        onLogout={handleLogout}
        onOpenCommandPalette={() => setCommandPaletteOpen(true)}
        onOpenMfaModal={() => setMfaModalOpen(true)}
        isTransitioning={isTransitioning}
        motion={motion}
        onMotionChange={changeMotion}
        theme={theme}
        onThemeChange={setTheme}
      />

      <main className="flex-1 relative" onClickCapture={(event) => {
        const target = (event.target as HTMLElement).closest<HTMLElement>("button, a, [role='button']")
        capturedOrigin.current = target?.getBoundingClientRect() ?? null
        queueMicrotask(() => { capturedOrigin.current = null })
      }}>
        <PageTransitionContainer
          motion={motion}
          activeTab={activeTab}
          renderTabContent={(tab) => (
            <div className="px-3 sm:px-4 lg:px-6 py-6">
              {renderTabContent(tab)}
            </div>
          )}
          transitionTrigger={transitionTrigger}
          onTransitionEnd={() => setIsTransitioning(false)}
        />
      </main>

      <CommandPalette
        isOpen={commandPaletteOpen}
        onClose={() => setCommandPaletteOpen(false)}
        onNavigateTab={(tab) => handleNavigateTab(tab)}
        onTriggerRefresh={() => {
          window.location.reload()
        }}
      />

      {currentUser && (
        <MfaSecurityModal
          isOpen={mfaModalOpen}
          user={currentUser}
          onClose={() => setMfaModalOpen(false)}
          onMfaChange={(enabled) => setCurrentUser({ ...currentUser, mfa_enabled: enabled })}
        />
      )}
    </div>
  )
}

export default App