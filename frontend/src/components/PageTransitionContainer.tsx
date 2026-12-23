import React, { useEffect, useLayoutEffect, useRef, useState } from "react"

export interface ButtonRect {
  top: number
  left: number
  right: number
  bottom: number
  width: number
  height: number
}

interface Props {
  motion?: "system" | "genie" | "reduced"
  activeTab: string
  renderTabContent: (tab: string) => React.ReactNode
  transitionTrigger: {
    incomingRect: ButtonRect | null
    outgoingRect: ButtonRect | null
    timestamp: number
  } | null
  onTransitionEnd?: () => void
}

const names: Record<string, string> = {
  dashboard: "Panel de Control", instances: "Mis Instancias", create: "Crear VPS",
  backups: "Backups y Snapshots", automation: "Automatización y Alertas",
  "node-health": "Salud del Nodo", "admin-users": "Usuarios y Cuotas",
  "instance-detail": "Detalle de Instancia",
}
const clamp = (value: number) => Math.max(0, Math.min(1, value))
const smooth = (value: number) => value * value * (3 - 2 * value)

function navRect(tab: string): ButtonRect | null {
  const id = tab === "instance-detail" ? "instances" : tab
  return Array.from(document.querySelectorAll<HTMLElement>(`[data-nav-id="${id}"]`))
    .find(button => button.getBoundingClientRect().width > 0)?.getBoundingClientRect()
    ?? document.querySelector("[data-nav-menu]")?.getBoundingClientRect() ?? null
}

function geometry(element: HTMLElement, anchor: ButtonRect | null) {
  const rect = element.getBoundingClientRect()
  const cx = Math.max(0, Math.min(rect.width, (anchor ? anchor.left + anchor.width / 2 : rect.left + rect.width / 2) - rect.left))
  const bw = Math.min(rect.width, anchor?.width || 90)
  const below = !!anchor && anchor.top + anchor.height / 2 > rect.top + Math.min(rect.height, innerHeight - rect.top) / 2
  element.style.transformOrigin = `${cx}px ${below ? "100%" : "0"}`
  element.style.setProperty("--genie-anchor", `${cx}px`)
  element.style.setProperty("--genie-edge", below ? "100%" : "0%")
  return { cx, bw, width: Math.max(1, rect.width), below }
}

function polygon(progress: number, shape: ReturnType<typeof geometry>) {
  const left: string[] = []
  const right: string[] = []
  const length = smooth(clamp(progress * 1.65))
  for (let index = 0; index < 14; index++) {
    const v = index / 13
    const q = smooth(clamp(progress * 1.5 - (1 - v) * 0.5))
    const l = Math.max(0, shape.cx - shape.bw / 2) * (1 - q)
    const r = Math.min(shape.width, shape.cx + shape.bw / 2) * (1 - q) + shape.width * q
    const y = (shape.below ? 1 - v * length : v * length) * 100
    left.push(`${(l / shape.width * 100).toFixed(3)}% ${y.toFixed(3)}%`)
    right.unshift(`${(r / shape.width * 100).toFixed(3)}% ${y.toFixed(3)}%`)
  }
  return `polygon(${left.concat(right).join(",")})`
}

interface Layer { id: number; tab: string; node: React.ReactNode }

export const PageTransitionContainer: React.FC<Props> = ({ activeTab, renderTabContent, transitionTrigger, onTransitionEnd, motion = "genie" }) => {
  const [layers, setLayers] = useState<Layer[]>(() => [{ id: 0, tab: activeTab, node: renderTabContent(activeTab) }])
  const [announcement, setAnnouncement] = useState("")
  const host = useRef<HTMLDivElement>(null)
  const elements = useRef(new Map<number, HTMLDivElement>())
  const sequence = useRef(0)
  const initialNavigation = useRef(false)
  const stop = useRef<() => void>(() => {})
  const focusFrame = useRef(0)
  const slowUntil = useRef(0)
  const callback = useRef(onTransitionEnd)
  callback.current = onTransitionEnd
  const pending = useRef<{ incoming: ButtonRect | null; outgoing: ButtonRect | null } | null>(null)
  const current = layers[layers.length - 1]

  useLayoutEffect(() => {
    if (current.tab === activeTab) return
    stop.current()
    cancelAnimationFrame(focusFrame.current)
    pending.current = {
      incoming: transitionTrigger?.incomingRect?.width ? transitionTrigger.incomingRect : navRect(activeTab),
      outgoing: transitionTrigger?.outgoingRect?.width ? transitionTrigger.outgoingRect : navRect(current.tab),
    }
    setLayers([current, { id: ++sequence.current, tab: activeTab, node: renderTabContent(activeTab) }])
  }, [activeTab, current.tab, transitionTrigger])

  useLayoutEffect(() => {
    const anchors = pending.current
    const incoming = elements.current.get(current.id)
    const outgoing = layers.length > 1 ? elements.current.get(layers[0].id) : undefined
    const container = host.current
    if (!anchors || !incoming || !container) return
    pending.current = null
    scrollTo({ top: 0, behavior: "instant" as ScrollBehavior })
    const inShape = geometry(incoming, anchors.incoming)
    const outShape = outgoing ? geometry(outgoing, anchors.outgoing) : inShape
    const media = matchMedia("(prefers-reduced-motion: reduce)")
    const reduced = motion === "reduced" || (motion === "system" && media.matches)
    let fade = reduced || performance.now() < slowUntil.current || !CSS.supports("clip-path", "polygon(0 0,100% 0,100% 100%,0 100%)")
    const mobile = innerWidth < 640
    const opening = mobile ? 450 : 580
    const closing = mobile ? 320 : 380
    const delay = mobile ? 60 : 120
    let duration = fade ? (reduced ? 150 : 200) : delay + opening
    let frame = 0
    let started = 0
    let previous = 0
    let slowFrames = 0
    let fadeStart = 0
    let fadeIn = 0
    let fadeOut = 1
    let done = false
    let staggered = false
    const animations: Animation[] = []
    const restore = (element: HTMLElement) => {
      for (const property of ["clip-path", "transform", "transform-origin", "opacity", "will-change", "--genie-anchor", "--genie-edge", "--genie-glow"]) element.style.removeProperty(property)
      element.classList.remove("genie-lite-running")
    }
    const finish = (commit = true) => {
      if (done) return
      done = true
      cancelAnimationFrame(frame)
      animations.forEach(animation => animation.cancel())
      restore(incoming)
      if (outgoing) restore(outgoing)
      container.style.minHeight = ""
      removeEventListener("resize", complete)
      document.removeEventListener("visibilitychange", visibility)
      media.removeEventListener("change", complete)
      if (commit) {
        setLayers([current])
        document.title = `${names[current.tab] || current.tab} — Servirtua`
        setAnnouncement(`Sección cargada: ${names[current.tab] || current.tab}`)
        callback.current?.()
        focusFrame.current = requestAnimationFrame(() => {
          if (!incoming.isConnected) return
          const heading = incoming.querySelector<HTMLElement>("h1") ?? incoming.querySelector<HTMLElement>("h2")
          heading?.setAttribute("tabindex", "-1")
          heading?.focus({ preventScroll: true })
        })
      }
    }
    const complete = () => finish()
    const visibility = () => { if (document.hidden) finish() }
    stop.current = () => finish(false)
    addEventListener("resize", complete)
    document.addEventListener("visibilitychange", visibility)
    media.addEventListener("change", complete)
    container.style.minHeight = `${Math.max(incoming.offsetHeight, outgoing?.offsetHeight || 0)}px`
    incoming.style.willChange = fade ? "opacity" : "clip-path, transform, opacity"
    if (outgoing) outgoing.style.willChange = incoming.style.willChange
    if (!fade) {
      incoming.classList.add("genie-lite-running")
      outgoing?.classList.add("genie-lite-running")
    }
    const paint = (element: HTMLElement, p: number, shape: ReturnType<typeof geometry>, entering: boolean) => {
      element.style.clipPath = polygon(p, shape)
      const scale = entering ? 0.94 + p * 0.06 : 0.97 + p * 0.03
      element.style.transform = `translateY(${(shape.below ? 24 : -24) * (1 - p)}px) scale(${scale})`
      element.style.opacity = `${entering ? (p <= 0 ? 0 : 0.6 + 0.4 * clamp(p / 0.3)) : p}`
      element.style.setProperty("--genie-glow", `${1 - p}`)
    }
    const tick = (now: number) => {
      if (!started) started = now
      const elapsed = now - started
      if (!fade && previous && elapsed > 120) {
        if (now - previous > 22.3) {
          slowFrames++
          if (slowFrames >= 8) {
            fadeIn = Number(incoming.style.opacity || 0)
            fadeOut = Number(outgoing?.style.opacity || 0)
            fadeStart = elapsed
            fade = true
            duration = elapsed + 200
            slowUntil.current = now + 5000
            restore(incoming)
            if (outgoing) restore(outgoing)
            animations.forEach(animation => animation.cancel())
            incoming.style.willChange = "opacity"
            if (outgoing) outgoing.style.willChange = "opacity"
          }
        } else {
          slowFrames = Math.max(0, slowFrames - 1)
        }
      }
      previous = now
      if (fade) {
        const p = clamp((elapsed - fadeStart) / (duration - fadeStart))
        incoming.style.opacity = `${fadeIn + (1 - fadeIn) * p}`
        if (outgoing) outgoing.style.opacity = `${fadeOut * (1 - p)}`
      } else {
        const p = smooth(clamp((elapsed - delay) / opening))
        paint(incoming, p, inShape, true)
        if (outgoing) paint(outgoing, 1 - smooth(clamp(elapsed / closing)), outShape, false)
        if (p >= 0.6 && !staggered) {
          staggered = true
          const marked = incoming.querySelectorAll<HTMLElement>("[data-stagger]")
          const blocks = marked.length ? marked : incoming.querySelectorAll<HTMLElement>(":scope > div > div > *")
          Array.from(blocks).filter(block => getComputedStyle(block).position !== "fixed").slice(0, mobile ? 3 : 6).forEach((block, index) => {
            if (block.animate) animations.push(block.animate([{ opacity: 0.6, transform: "translateY(12px)" }, { opacity: 1, transform: "translateY(0)" }], { duration: 220, delay: index * 48, fill: "backwards", easing: "cubic-bezier(.22,1,.36,1)" }))
          })
        }
      }
      if (elapsed >= duration) finish()
      else frame = requestAnimationFrame(tick)
    }
    if (fade) incoming.style.opacity = "0"
    else {
      paint(incoming, 0, inShape, true)
      if (outgoing) paint(outgoing, 1, outShape, false)
    }
    frame = requestAnimationFrame(tick)
    return () => finish(false)
  }, [layers])

  useEffect(() => {
    if (initialNavigation.current) return
    initialNavigation.current = true
    document.title = `${names[activeTab] || activeTab} — KVM VPS Platform`
    if (new URLSearchParams(location.search).has("tab")) {
      pending.current = { incoming: navRect(activeTab), outgoing: null }
      setLayers(previous => [...previous])
    }
  }, [])

  useEffect(() => {
    const visibility = () => document.documentElement.classList.toggle("decorations-paused", document.hidden)
    document.addEventListener("visibilitychange", visibility)
    return () => {
      stop.current()
      cancelAnimationFrame(focusFrame.current)
      document.removeEventListener("visibilitychange", visibility)
      document.documentElement.classList.remove("decorations-paused")
    }
  }, [])

  return (
    <div ref={host} className="genie-lite-host relative w-full min-h-[calc(100vh-4rem)]">
      <div aria-live="polite" aria-atomic="true" className="sr-only">{announcement}</div>
      {layers.map(layer => {
        const leaving = layer.id !== current.id
        return <div key={layer.id} ref={element => { if (element) elements.current.set(layer.id, element); else elements.current.delete(layer.id) }}
          className={`genie-lite-page w-full ${leaving ? "absolute top-0 left-0 pointer-events-none z-10" : "relative z-20"}`}
          aria-hidden={leaving || undefined} {...(leaving ? { inert: "" } : {})}>
          {layer.node}
        </div>
      })}
    </div>
  )
}