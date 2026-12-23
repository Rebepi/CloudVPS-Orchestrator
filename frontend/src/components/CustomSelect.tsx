import React, { useState, useRef, useEffect, useCallback } from "react"
import { createPortal } from "react-dom"
import { ChevronDown, Check } from "lucide-react"

export interface SelectOption<T = string> {
  value: T
  label: string
  description?: string
  icon?: React.ComponentType<{ size?: number | string; className?: string }>
}

interface CustomSelectProps<T = string> {
  value: T
  onChange: (value: T) => void
  options: SelectOption<T>[]
  prefix?: string
  placeholder?: string
  icon?: React.ComponentType<{ size?: number | string; className?: string }>
  className?: string
  menuWidth?: number
  align?: "left" | "right"
  size?: "sm" | "md"
  disabled?: boolean
  ariaLabel?: string
}

export function CustomSelect<T extends string | number>({
  value,
  onChange,
  options,
  prefix,
  placeholder = "Seleccionar...",
  icon: Icon,
  className = "",
  menuWidth,
  align = "left",
  size = "md",
  disabled = false,
  ariaLabel
}: CustomSelectProps<T>) {
  const [isOpen, setIsOpen] = useState(false)
  const [coords, setCoords] = useState<{
    top?: number
    bottom?: number
    left: number
    minWidth: number
    maxHeight: number
  }>({ left: 0, minWidth: 140, maxHeight: 260 })

  const triggerRef = useRef<HTMLButtonElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)

  const selectedOption = options.find((opt) => opt.value === value)

  const updatePosition = useCallback(() => {
    if (!triggerRef.current) return
    const rect = triggerRef.current.getBoundingClientRect()
    const spaceBelow = window.innerHeight - rect.bottom
    const spaceAbove = rect.top
    const openUp = spaceBelow < 220 && spaceAbove > spaceBelow

    const calculatedWidth = menuWidth || Math.max(rect.width, 160)
    let left = align === "right" ? rect.right - calculatedWidth : rect.left

    if (left < 12) left = 12
    if (left + calculatedWidth > window.innerWidth - 12) {
      left = window.innerWidth - 12 - calculatedWidth
    }

    if (openUp) {
      setCoords({
        bottom: window.innerHeight - rect.top + 6,
        top: undefined,
        left,
        minWidth: calculatedWidth,
        maxHeight: Math.max(120, Math.min(280, spaceAbove - 16))
      })
    } else {
      setCoords({
        top: rect.bottom + 6,
        bottom: undefined,
        left,
        minWidth: calculatedWidth,
        maxHeight: Math.max(120, Math.min(280, spaceBelow - 16))
      })
    }
  }, [align, menuWidth])

  const toggleDropdown = () => {
    if (disabled) return
    if (!isOpen) {
      updatePosition()
      setIsOpen(true)
    } else {
      setIsOpen(false)
    }
  }

  useEffect(() => {
    if (!isOpen) return

    const handleClickOutside = (e: MouseEvent | TouchEvent) => {
      const target = e.target as Node
      if (
        triggerRef.current &&
        !triggerRef.current.contains(target) &&
        menuRef.current &&
        !menuRef.current.contains(target)
      ) {
        setIsOpen(false)
      }
    }

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setIsOpen(false)
        triggerRef.current?.focus()
      } else if (e.key === "ArrowDown") {
        e.preventDefault()
        const currentIndex = options.findIndex((opt) => opt.value === value)
        const nextIndex = (currentIndex + 1) % options.length
        onChange(options[nextIndex].value)
      } else if (e.key === "ArrowUp") {
        e.preventDefault()
        const currentIndex = options.findIndex((opt) => opt.value === value)
        const prevIndex = (currentIndex - 1 + options.length) % options.length
        onChange(options[prevIndex].value)
      }
    }

    const handleScrollOrResize = () => {
      updatePosition()
    }

    document.addEventListener("mousedown", handleClickOutside)
    document.addEventListener("touchstart", handleClickOutside)
    document.addEventListener("keydown", handleKeyDown)
    window.addEventListener("scroll", handleScrollOrResize, true)
    window.addEventListener("resize", handleScrollOrResize)

    return () => {
      document.removeEventListener("mousedown", handleClickOutside)
      document.removeEventListener("touchstart", handleClickOutside)
      document.removeEventListener("keydown", handleKeyDown)
      window.removeEventListener("scroll", handleScrollOrResize, true)
      window.removeEventListener("resize", handleScrollOrResize)
    }
  }, [isOpen, options, value, onChange, updatePosition])

  const SelectedIcon = selectedOption?.icon || Icon

  const sizeClasses =
    size === "sm"
      ? "px-2.5 py-1.5 text-xs rounded-xl gap-1.5"
      : "px-3.5 py-2 text-xs rounded-xl gap-2"

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        disabled={disabled}
        aria-label={ariaLabel || prefix || placeholder}
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        onClick={toggleDropdown}
        className={`group inline-flex items-center justify-between font-medium transition-all duration-200 select-none outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/40 ${
          isOpen
            ? "bg-white dark:bg-slate-900 border-indigo-500/60 dark:border-indigo-500/60 shadow-md shadow-indigo-500/10 ring-2 ring-indigo-500/20"
            : "bg-white/90 dark:bg-slate-950/80 hover:bg-slate-50 dark:hover:bg-slate-900/90 border-slate-200/90 dark:border-white/[0.08] hover:border-slate-300 dark:hover:border-white/20 shadow-sm"
        } border text-slate-700 dark:text-slate-200 ${
          disabled ? "opacity-50 cursor-not-allowed" : "cursor-pointer active:scale-[0.98]"
        } ${sizeClasses} ${className}`}
      >
        <div className="flex items-center gap-1.5 truncate">
          {SelectedIcon && (
            <SelectedIcon
              size={size === "sm" ? 12 : 14}
              className="text-slate-400 group-hover:text-indigo-500 dark:group-hover:text-indigo-400 transition-colors flex-shrink-0"
            />
          )}
          {prefix && (
            <span className="text-slate-400 dark:text-slate-500 font-medium">{prefix}</span>
          )}
          <span className="font-bold text-slate-800 dark:text-slate-100 truncate">
            {selectedOption ? selectedOption.label : placeholder}
          </span>
        </div>

        <ChevronDown
          size={size === "sm" ? 12 : 14}
          className={`text-slate-400 group-hover:text-slate-600 dark:group-hover:text-slate-200 transition-transform duration-200 flex-shrink-0 ml-1 ${
            isOpen ? "rotate-180 text-indigo-500 dark:text-indigo-400" : ""
          }`}
        />
      </button>

      {isOpen &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            ref={menuRef}
            role="listbox"
            tabIndex={-1}
            style={{
              position: "fixed",
              top: coords.top !== undefined ? `${coords.top}px` : undefined,
              bottom: coords.bottom !== undefined ? `${coords.bottom}px` : undefined,
              left: `${coords.left}px`,
              minWidth: `${coords.minWidth}px`,
              maxHeight: `${coords.maxHeight}px`,
              zIndex: 99999
            }}
            className="overflow-y-auto p-1.5 bg-white/95 dark:bg-slate-900/95 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl shadow-slate-950/20 dark:shadow-black/80 backdrop-blur-xl animate-in fade-in zoom-in-95 duration-150 focus:outline-none scrollbar-thin"
          >
            {options.map((option) => {
              const isSelected = option.value === value
              const OptionIcon = option.icon

              return (
                <button
                  key={String(option.value)}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  onClick={() => {
                    onChange(option.value)
                    setIsOpen(false)
                    triggerRef.current?.focus()
                  }}
                  className={`w-full flex items-center justify-between gap-3 px-3 py-2 rounded-xl text-xs text-left transition-all duration-150 ${
                    isSelected
                      ? "bg-indigo-50 dark:bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 font-bold shadow-sm"
                      : "text-slate-700 dark:text-slate-300 hover:bg-slate-100/80 dark:hover:bg-white/[0.06] hover:text-slate-900 dark:hover:text-white font-medium"
                  }`}
                >
                  <div className="flex items-center gap-2 truncate">
                    {OptionIcon && (
                      <OptionIcon
                        size={13}
                        className={
                          isSelected
                            ? "text-indigo-600 dark:text-indigo-400"
                            : "text-slate-400"
                        }
                      />
                    )}
                    <div>
                      <span className="block truncate">{option.label}</span>
                      {option.description && (
                        <span className="block text-[10px] font-normal text-slate-400 dark:text-slate-500 truncate">
                          {option.description}
                        </span>
                      )}
                    </div>
                  </div>

                  {isSelected && (
                    <Check
                      size={13}
                      className="text-indigo-600 dark:text-indigo-400 flex-shrink-0 animate-in zoom-in-50 duration-150"
                    />
                  )}
                </button>
              )
            })}
          </div>,
          document.body
        )}
    </>
  )
}