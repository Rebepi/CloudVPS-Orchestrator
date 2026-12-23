import React from "react"

interface ResourceSelectorProps {
  label: string
  unit: string
  value: number
  min: number
  max: number
  step: number
  onChange: (val: number) => void
  helperText?: string
}

export const ResourceSelector: React.FC<ResourceSelectorProps> = ({
  label,
  unit,
  value,
  min,
  max,
  step,
  onChange,
  helperText
}) => {
  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    let num = parseFloat(e.target.value)
    if (isNaN(num)) num = min
    if (num < min) num = min
    if (num > max) num = max
    onChange(num)
  }

  return (
    <div className="bg-slate-900/60 border border-slate-800 rounded-xl p-4 transition-all hover:border-slate-700">
      <div className="flex justify-between items-center mb-3">
        <div>
          <label className="text-sm font-semibold text-slate-200 block">{label}</label>
          {helperText && <span className="text-xs text-slate-400">{helperText}</span>}
        </div>
        <div className="flex items-center gap-2">
          <input
            type="number"
            min={min}
            max={max}
            step={step}
            value={value}
            onChange={handleChange}
            className="w-20 bg-slate-950 border border-slate-700 text-right px-2 py-1 rounded text-slate-100 font-mono text-sm focus:outline-none focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500"
          />
          <span className="text-xs font-semibold text-slate-400 w-8">{unit}</span>
        </div>
      </div>
      <div className="flex items-center gap-3">
        <span className="text-xs text-slate-500 font-mono">{min}</span>
        <input
          type="range"
          min={min}
          max={max}
          step={step}
          value={value}
          onChange={(e) => onChange(parseFloat(e.target.value))}
          className="flex-1 accent-indigo-500 cursor-pointer h-2 bg-slate-800 rounded-lg appearance-none"
        />
        <span className="text-xs text-slate-500 font-mono">{max}</span>
      </div>
    </div>
  )
}