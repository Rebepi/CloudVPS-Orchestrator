import React, { useState, useRef, useEffect, useCallback } from "react"
import { createPortal } from "react-dom"
import { Info } from "lucide-react"

interface Props {
  text?: string
  title?: string
  content?: React.ReactNode
  position?: "top" | "bottom"
  size?: number
  className?: string
  width?: number
}

export const InfoTooltip: React.FC<Props> = ({
  text,
  title,
  content,
  position = "top",
  size = 13,
  className = "",
  width = 260
}) => {
  const [visible, setVisible] = useState(false)
  const [coords, setCoords] = useState<{
    top: number
    left: number
    arrowLeft: number
    isBelow: boolean
  }>({ top: 0, left: 0, arrowLeft: 0, isBelow: false })

  const triggerRef = useRef<HTMLButtonElement>(null)
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const tooltipWidth = width

  const clearTimer = () => {
    if (timerRef.current) {
      clearTimeout(timerRef.current)
      timerRef.current = null
    }
  }

  const calculatePosition = useCallback(() => {
    if (!triggerRef.current) return
    const rect = triggerRef.current.getBoundingClientRect()
    const spaceAbove = rect.top
    const spaceBelow = window.innerHeight - rect.bottom
    const isPreferredBottom = position === "bottom"
    const isBelow = isPreferredBottom
      ? spaceBelow >= 130 || spaceBelow >= spaceAbove
      : spaceAbove < 130 && spaceBelow > spaceAbove

    let left = rect.left + rect.width / 2 - tooltipWidth / 2
    if (left < 12) left = 12
    if (left + tooltipWidth > window.innerWidth - 12) {
      left = window.innerWidth - 12 - tooltipWidth
    }

    const arrowLeft = Math.max(14, Math.min(tooltipWidth - 14, rect.left + rect.width / 2 - left))
    const top = isBelow ? rect.bottom + 8 : rect.top - 8

    setCoords({ top, left, arrowLeft, isBelow })
  }, [position, tooltipWidth])

  const showTooltip = () => {
    clearTimer()
    calculatePosition()
    setVisible(true)
  }

  const hideTooltip = () => {
    clearTimer()
    timerRef.current = setTimeout(() => {
      setVisible(false)
    }, 120)
  }

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current)
    }
  }, [])

  useEffect(() => {
    if (!visible) return

    const handleScrollOrResize = () => {
      calculatePosition()
    }

    window.addEventListener("scroll", handleScrollOrResize, true)
    window.addEventListener("resize", handleScrollOrResize)

    return () => {
      window.removeEventListener("scroll", handleScrollOrResize, true)
      window.removeEventListener("resize", handleScrollOrResize)
    }
  }, [visible, calculatePosition])

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        aria-label="Más información"
        aria-expanded={visible}
        onMouseEnter={showTooltip}
        onMouseLeave={hideTooltip}
        onFocus={showTooltip}
        onBlur={hideTooltip}
        onClick={(e) => {
          e.stopPropagation()
          if (visible) {
            clearTimer()
            setVisible(false)
          } else {
            showTooltip()
          }
        }}
        className={`w-5 h-5 rounded-full inline-flex items-center justify-center flex-shrink-0 bg-slate-100/90 hover:bg-indigo-50 text-slate-500 hover:text-indigo-600 dark:bg-slate-800/90 dark:hover:bg-indigo-500/20 dark:text-slate-400 dark:hover:text-indigo-300 border border-slate-300/80 dark:border-white/10 shadow-sm transition-all duration-200 active:scale-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 ${className}`}
      >
        <Info size={size} className="transition-transform duration-200 hover:scale-110" />
      </button>

      {visible &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            role="tooltip"
            onMouseEnter={clearTimer}
            onMouseLeave={hideTooltip}
            style={{
              position: "fixed",
              top: coords.isBelow ? `${coords.top}px` : undefined,
              bottom: !coords.isBelow ? `${window.innerHeight - coords.top}px` : undefined,
              left: `${coords.left}px`,
              width: `${tooltipWidth}px`,
              zIndex: 99999
            }}
            className="p-3.5 bg-white/95 dark:bg-slate-900/95 border border-slate-200 dark:border-slate-700/80 text-slate-700 dark:text-slate-200 text-xs font-sans leading-relaxed rounded-2xl shadow-xl shadow-slate-950/15 dark:shadow-black/70 backdrop-blur-md select-text animate-in fade-in zoom-in-95 duration-150"
          >
            {title && (
              <div className="font-bold text-slate-900 dark:text-white mb-1.5 flex items-center gap-1.5 text-xs">
                <span className="w-1.5 h-1.5 rounded-full bg-indigo-500 flex-shrink-0" />
                <span>{title}</span>
              </div>
            )}
            {content ? (
              content
            ) : (
              <p className="text-[11px] leading-relaxed text-slate-600 dark:text-slate-300 font-normal">
                {text}
              </p>
            )}
            <span
              style={{ left: `${coords.arrowLeft}px` }}
              className={`absolute -translate-x-1/2 w-0 h-0 border-[5px] border-x-transparent ${
                coords.isBelow
                  ? "-top-[5px] border-t-transparent border-b-white dark:border-b-slate-900"
                  : "-bottom-[5px] border-b-transparent border-t-white dark:border-t-slate-900"
              }`}
            />
          </div>,
          document.body
        )}
    </>
  )
}