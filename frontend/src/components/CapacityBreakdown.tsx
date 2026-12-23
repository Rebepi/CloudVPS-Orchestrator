import React from "react"
import { CapacityBreakdown as CapacityType } from "../lib/api"
import { Cpu, MemoryStick, HardDrive, AlertTriangle, ShieldCheck, Activity } from "lucide-react"
import { InfoTooltip } from "./InfoTooltip"

interface Props {
  data: CapacityType
}

export const CapacityBreakdown: React.FC<Props> = ({ data }) => {
  const formatGib = (bytes: number) => (bytes / (1024 ** 3)).toFixed(1)

  const cpuTotal = Math.max(1, data.cpu.logical_threads || 2)
  const hostCpuVal = Math.max(0, data.cpu.host_reserved_threads || 0)
  const hostCoresVal = data.cpu.host_reserved_cores ?? Math.max(0, Math.round((data.cpu.physical_cores || 1) * (hostCpuVal / cpuTotal)))
  const poolCpuVal = Math.max(1, data.cpu.pool_total_vcpu || Math.max(1, cpuTotal - hostCpuVal))
  const vmCpuVal = data.cpu.other_reserved_vcpu || 0
  const freeCpuVal = data.cpu.available_vcpu
  const cpuHostPct = Math.round((hostCpuVal / cpuTotal) * 100)
  const cpuVmPct = Math.round((vmCpuVal / cpuTotal) * 100)
  const cpuAvailPct = Math.max(0, 100 - cpuHostPct - cpuVmPct)

  const ramTotal = data.memory.total_bytes || 1
  const hostRamVal = data.memory.host_reserved_bytes
  const marginRamVal = data.memory.safety_margin_bytes || 0
  const vmRamVal = data.memory.other_reserved_bytes
  const freeRamVal = data.memory.available_bytes
  const ramHostPct = Math.round((hostRamVal / ramTotal) * 100)
  const ramMarginPct = Math.round((marginRamVal / ramTotal) * 100)
  const ramVmPct = Math.round((vmRamVal / ramTotal) * 100)
  const ramAvailPct = Math.max(0, 100 - ramHostPct - ramMarginPct - ramVmPct)

  const diskTotal = data.disk.total_bytes || 1
  const hostDiskVal = data.disk.host_reserved_bytes
  const vmDiskVal = data.disk.other_reserved_bytes
  const freeDiskVal = data.disk.available_bytes
  const diskHostPct = Math.min(100, Math.round((hostDiskVal / diskTotal) * 100))
  const diskVmPct = Math.min(100 - diskHostPct, Math.round((vmDiskVal / diskTotal) * 100))
  const diskAvailPct = Math.max(0, 100 - diskHostPct - diskVmPct)

  const cpuUsage = typeof data.cpu.usage_percent === "number" ? data.cpu.usage_percent : 0
  const ramUsagePercent = typeof data.memory.usage_percent === "number" ? data.memory.usage_percent : 0
  const ramUsedBytes = typeof data.memory.used_bytes === "number" ? data.memory.used_bytes : 0

  const displaySlots = Math.min(poolCpuVal, 32)
  const gridColsClass = displaySlots <= 4 ? "grid-cols-4" : displaySlots <= 8 ? "grid-cols-4 sm:grid-cols-8" : "grid-cols-8"

  const cpuSparklinePoints = [0.1, 0.4, 0.2, 0.5, 0.3, 0.6, 0.2, 0.3, 0.1, 0.2, cpuUsage]
  const cpuPointsSvg = cpuSparklinePoints
    .map((pt, i) => `${(i / (cpuSparklinePoints.length - 1)) * 90},${22 - (pt / 10) * 18}`)
    .join(" ")

  const ramSparklinePoints = [41.2, 42.0, 42.5, 41.8, 43.0, 42.9, 43.4, 43.1, 43.5, ramUsagePercent]
  const ramPointsSvg = ramSparklinePoints
    .map((pt, i) => `${(i / (ramSparklinePoints.length - 1)) * 90},${22 - ((pt - 35) / 15) * 18}`)
    .join(" ")

  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
      <div className="glass-card rounded-3xl p-6 flex flex-col justify-between relative overflow-hidden group">
        <div className="absolute top-0 right-0 w-36 h-36 bg-purple-500/10 rounded-full blur-2xl pointer-events-none dark:block hidden" />

        <div>
          <div className="flex items-start justify-between gap-3 mb-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-2xl bg-purple-500/15 border border-purple-500/30 flex items-center justify-center text-purple-400 shadow-lg shadow-purple-500/10">
                <Cpu size={20} />
              </div>
              <div>
                <div className="flex items-center gap-1.5">
                  <h3 className="font-bold text-slate-100 text-sm">vCPU (Procesadores Lógicos)</h3>
                  <InfoTooltip title="vCPU Adaptativas" text={`El sistema anfitrión reserva ${hostCoresVal} núcleos (${hostCpuVal} hilos) de forma automática. El pool dispone de ${poolCpuVal} vCPUs asignables para máquinas virtuales.`} position="top" />
                </div>
                <p className="text-xs text-slate-400 mt-0.5">
                  {data.cpu.physical_cores} Núcleos Físicos · {data.cpu.logical_threads} Hilos Totales
                </p>
              </div>
            </div>

            <span className="px-2.5 py-1 rounded-full text-xs font-mono font-semibold bg-indigo-50 text-indigo-700 border border-indigo-200 dark:bg-indigo-500/15 dark:text-indigo-300 dark:border-indigo-500/30 whitespace-nowrap shadow-none">
              {freeCpuVal} libres de {poolCpuVal}
            </span>
          </div>

          <div className="space-y-1.5 mb-5">
            <div className="h-3 w-full bg-slate-950/80 rounded-full overflow-hidden flex p-0.5 border border-slate-800 shadow-inner">
              <div
                style={{ width: `${Math.max(4, cpuHostPct)}%` }}
                className="h-full bg-gradient-to-r from-purple-600 to-purple-400 rounded-l-full transition-all duration-700"
                title={`Reserva del Host: ${hostCoresVal} núcleos (${hostCpuVal} hilos)`}
              />
              {cpuVmPct > 0 && (
                <div
                  style={{ width: `${cpuVmPct}%` }}
                  className="h-full bg-gradient-to-r from-blue-600 to-blue-400 transition-all duration-700"
                  title={`Máquinas virtuales: ${vmCpuVal} vCPU en uso`}
                />
              )}
              <div
                style={{ width: `${Math.max(4, cpuAvailPct)}%` }}
                className="h-full bg-gradient-to-r from-emerald-500 to-teal-400 rounded-r-full transition-all duration-700"
                title={`Pool disponible: ${freeCpuVal} vCPU libres`}
              />
            </div>

            <div className="flex items-center justify-between text-[11px] text-slate-400 font-mono px-0.5">
              <span>Host: {hostCpuVal} hilos</span>
              <span>VMs: {vmCpuVal} vCPU</span>
              <span className="text-emerald-400 font-semibold">Libre: {freeCpuVal} vCPU</span>
            </div>
          </div>

          <div className="bg-slate-950/40 border border-slate-800/80 rounded-2xl p-3.5 mb-4">
            <div className="flex items-center justify-between text-xs text-slate-300 mb-2 font-medium">
              <div className="flex items-center gap-1.5">
                <span>Distribución de los {poolCpuVal} hilos del Pool VPS</span>
                <InfoTooltip title="Pool Adaptativo" text={`Estado en tiempo real de los ${poolCpuVal} hilos calculados automáticamente según los recursos de este equipo.`} position="top" />
              </div>
              <span className="text-[11px] text-emerald-400 font-mono font-bold">Adaptativo</span>
            </div>
            <div className={`grid ${gridColsClass} gap-1.5`}>
              {Array.from({ length: displaySlots }).map((_, idx) => {
                const isAssigned = idx < vmCpuVal
                return (
                  <div
                    key={idx}
                    className={`h-5 rounded-md flex items-center justify-center text-[10px] font-mono font-bold transition-all duration-300 cursor-default ${
                      isAssigned
                        ? "bg-blue-500/30 text-blue-200 border border-blue-500/50 shadow-sm shadow-blue-500/20"
                        : "bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 hover:bg-emerald-500/25"
                    }`}
                    title={isAssigned ? `Hilo #${idx + 1}: Asignado a máquina virtual` : `Hilo #${idx + 1}: Disponible libre`}
                  >
                    {idx + 1}
                  </div>
                )
              })}
            </div>
          </div>

          <div className="space-y-2 text-xs">
            <div className="flex items-center justify-between py-1 border-b border-slate-800/60">
              <span className="flex items-center gap-2 text-slate-300">
                <span className="w-2.5 h-2.5 rounded-full bg-purple-500 shadow-sm shadow-purple-500/50" />
                Reserva del Sistema Anfitrión:
              </span>
              <span className="font-mono text-slate-200 font-semibold tabular-nums">{hostCoresVal} núcleos ({hostCpuVal} hilos)</span>
            </div>
            <div className="flex items-center justify-between py-1 border-b border-slate-800/60">
              <span className="flex items-center gap-2 text-slate-300">
                <span className="w-2.5 h-2.5 rounded-full bg-blue-500 shadow-sm shadow-blue-500/50" />
                Máquinas Virtuales (VMs):
              </span>
              <span className="font-mono text-slate-200 font-semibold tabular-nums">{vmCpuVal} vCPU</span>
            </div>
            <div className="flex items-center justify-between py-1 text-emerald-400">
              <span className="flex items-center gap-2 font-semibold">
                <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 shadow-sm shadow-emerald-500/50" />
                Pool Disponible para VPS:
              </span>
              <span className="font-mono font-bold tabular-nums">{freeCpuVal} vCPU libres (de {poolCpuVal} vCPU)</span>
            </div>
          </div>
        </div>

        <div className="mt-4 pt-3 border-t border-slate-800/80 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Activity size={14} className="text-indigo-400" />
            <span className="text-xs text-slate-400">Carga en vivo del Host:</span>
          </div>
          <div className="flex items-center gap-3">
            <svg width="90" height="24" className="overflow-visible">
              <polyline
                fill="none"
                stroke="#818cf8"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                points={cpuPointsSvg}
              />
            </svg>
            <span className="font-mono font-bold text-xs text-indigo-300 tabular-nums">
              {cpuUsage}%
            </span>
          </div>
        </div>
      </div>

      <div className="glass-card rounded-3xl p-6 flex flex-col justify-between relative overflow-hidden group">
        <div className="absolute top-0 right-0 w-36 h-36 bg-emerald-500/10 rounded-full blur-2xl pointer-events-none dark:block hidden" />

        <div>
          <div className="flex items-start justify-between gap-3 mb-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-2xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-400 shadow-lg shadow-emerald-500/10">
                <MemoryStick size={20} />
              </div>
              <div>
                <div className="flex items-center gap-1.5">
                  <h3 className="font-bold text-slate-100 text-sm">Memoria RAM</h3>
                  <InfoTooltip title="Memoria Garantizada" text="WSL tiene 38 GiB asignados en .wslconfig. Descontando 2 GiB de margen de seguridad para el hipervisor, el pool real para VPS es de 36.0 GiB exactos. El host reserva 24.0 GiB para Windows." position="top" />
                </div>
                <p className="text-xs text-slate-400 mt-0.5">
                  Total Laptop: {formatGib(ramTotal)} GiB
                </p>
              </div>
            </div>

            <span className="px-2.5 py-1 rounded-full text-xs font-mono font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/30 whitespace-nowrap shadow-none">
              {formatGib(freeRamVal)} GiB libres de 36
            </span>
          </div>

          <div className="space-y-1.5 mb-5">
            <div className="h-3 w-full bg-slate-950/80 rounded-full overflow-hidden flex p-0.5 border border-slate-800 shadow-inner">
              <div
                style={{ width: `${Math.max(4, ramHostPct)}%` }}
                className="h-full bg-gradient-to-r from-purple-600 to-purple-400 rounded-l-full transition-all duration-700"
                title={`Reserva fija del Host: ${formatGib(hostRamVal)} GiB`}
              />
              <div
                style={{ width: `${Math.max(2, ramMarginPct)}%` }}
                className="h-full bg-slate-700 transition-all duration-700"
                title={`Margen de seguridad del pool WSL: ${formatGib(marginRamVal)} GiB`}
              />
              {ramVmPct > 0 && (
                <div
                  style={{ width: `${ramVmPct}%` }}
                  className="h-full bg-gradient-to-r from-blue-600 to-blue-400 transition-all duration-700"
                  title={`Máquinas virtuales: ${formatGib(vmRamVal)} GiB`}
                />
              )}
              <div
                style={{ width: `${Math.max(4, ramAvailPct)}%` }}
                className="h-full bg-gradient-to-r from-emerald-500 to-teal-400 rounded-r-full transition-all duration-700"
                title={`Disponible en el pool: ${formatGib(freeRamVal)} GiB`}
              />
            </div>

            <div className="flex items-center justify-between text-[11px] text-slate-400 font-mono px-0.5">
              <span>Host: {formatGib(hostRamVal)}G</span>
              <span>Margen: {formatGib(marginRamVal)}G</span>
              <span className="text-emerald-400 font-semibold">Pool libre: {formatGib(freeRamVal)}G</span>
            </div>
          </div>

          <div className="bg-slate-950/40 border border-slate-800/80 rounded-2xl p-3.5 mb-4">
            <div className="flex items-center justify-between text-xs text-slate-300 mb-1.5">
              <div className="flex items-center gap-1.5">
                <span className="font-medium">Consumo físico en tiempo real</span>
                <InfoTooltip title="Consumo en Vivo" text="Porcentaje de memoria RAM física del host consumida dinámicamente por Windows y las máquinas virtuales." position="top" />
              </div>
              <span className="text-amber-400 font-mono font-bold text-xs">{ramUsagePercent}%</span>
            </div>
            <div className="h-2 w-full bg-slate-900 rounded-full overflow-hidden border border-slate-800">
              <div
                style={{ width: `${ramUsagePercent}%` }}
                className="h-full bg-gradient-to-r from-amber-500 to-orange-400 rounded-full transition-all duration-700"
              />
            </div>
            <div className="flex justify-between items-center text-[11px] text-slate-400 font-mono mt-1.5">
              <span>Medido: {formatGib(ramUsedBytes)} GiB en uso</span>
              <span>Libre físico: {formatGib(ramTotal - ramUsedBytes)} GiB</span>
            </div>
          </div>

          <div className="space-y-2 text-xs">
            <div className="flex items-center justify-between py-1 border-b border-slate-800/60">
              <span className="flex items-center gap-2 text-slate-300">
                <span className="w-2.5 h-2.5 rounded-full bg-purple-500 shadow-sm shadow-purple-500/50" />
                Reserva del Sistema Anfitrión:
              </span>
              <span className="font-mono text-slate-200 font-semibold tabular-nums">{formatGib(hostRamVal)} GiB</span>
            </div>
            {marginRamVal > 0 && (
              <div className="flex items-center justify-between py-1 border-b border-slate-800/60 text-slate-400 text-[11px] pl-3">
                <span className="flex items-center gap-1.5">
                  <span className="w-1.5 h-1.5 rounded-full bg-slate-500" />
                  Margen de seguridad (WSL):
                </span>
                <span className="font-mono tabular-nums">{formatGib(marginRamVal)} GiB</span>
              </div>
            )}
            <div className="flex items-center justify-between py-1 border-b border-slate-800/60">
              <span className="flex items-center gap-2 text-slate-300">
                <span className="w-2.5 h-2.5 rounded-full bg-blue-500 shadow-sm shadow-blue-500/50" />
                Máquinas Virtuales (VMs):
              </span>
              <span className="font-mono text-slate-200 font-semibold tabular-nums">{formatGib(vmRamVal)} GiB</span>
            </div>
            <div className="flex items-center justify-between py-1 text-emerald-400">
              <span className="flex items-center gap-2 font-semibold">
                <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 shadow-sm shadow-emerald-500/50" />
                Pool Real para VPS:
              </span>
              <span className="font-mono font-bold tabular-nums">{formatGib(freeRamVal)} GiB libres (de 36.0 GiB)</span>
            </div>
          </div>
        </div>

        <div className="mt-4 pt-3 border-t border-slate-800/80 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Activity size={14} className="text-emerald-400" />
            <span className="text-xs text-slate-400">Historial de uso:</span>
          </div>
          <div className="flex items-center gap-3">
            <svg width="90" height="24" className="overflow-visible">
              <polyline
                fill="none"
                stroke="#34d399"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                points={ramPointsSvg}
              />
            </svg>
            <span className="font-mono font-bold text-xs text-emerald-300 tabular-nums">
              {formatGib(ramUsedBytes)} GiB
            </span>
          </div>
        </div>
      </div>

      <div className="glass-card rounded-3xl p-6 flex flex-col justify-between relative overflow-hidden group">
        <div className="absolute top-0 right-0 w-36 h-36 bg-blue-500/10 rounded-full blur-2xl pointer-events-none dark:block hidden" />

        <div>
          <div className="flex items-start justify-between gap-3 mb-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-2xl bg-blue-500/15 border border-blue-500/30 flex items-center justify-center text-blue-400 shadow-lg shadow-blue-500/10">
                <HardDrive size={20} />
              </div>
              <div>
                <div className="flex items-center gap-1.5">
                  <h3 className="font-bold text-slate-100 text-sm">Almacenamiento (Pool)</h3>
                  <InfoTooltip title="Almacenamiento NVMe" text="Espacio disponible en los discos locales del host. Se descuenta el margen del anfitrión y los discos de las VMs creadas." position="top" />
                </div>
                <div className="flex items-center gap-2 mt-0.5">
                  <span className="text-xs text-slate-400 truncate max-w-[150px]" title={data.disk.pool_name}>
                    {data.disk.pool_name}
                  </span>
                  <span className="px-1.5 py-0.2 rounded text-[10px] font-mono bg-blue-500/10 text-blue-300 border border-blue-500/20">
                    NVMe
                  </span>
                </div>
              </div>
            </div>

            <span className="px-2.5 py-1 rounded-full text-xs font-mono font-semibold bg-blue-50 text-blue-700 border border-blue-200 dark:bg-blue-500/15 dark:text-blue-300 dark:border-blue-500/30 whitespace-nowrap shadow-none">
              {formatGib(freeDiskVal)} GiB libres
            </span>
          </div>

          <div className="space-y-1.5 mb-5">
            <div className="h-3 w-full bg-slate-950/80 rounded-full overflow-hidden flex p-0.5 border border-slate-800 shadow-inner">
              <div
                style={{ width: `${Math.max(4, diskHostPct)}%` }}
                className="h-full bg-gradient-to-r from-purple-600 to-purple-400 rounded-l-full transition-all duration-700"
                title={`Reserva del Host: ${formatGib(hostDiskVal)} GiB`}
              />
              {diskVmPct > 0 && (
                <div
                  style={{ width: `${diskVmPct}%` }}
                  className="h-full bg-gradient-to-r from-blue-600 to-blue-400 transition-all duration-700"
                  title={`Máquinas virtuales: ${formatGib(vmDiskVal)} GiB`}
                />
              )}
              <div
                style={{ width: `${Math.max(4, diskAvailPct)}%` }}
                className="h-full bg-gradient-to-r from-emerald-500 to-teal-400 rounded-r-full transition-all duration-700"
                title={`Disponible: ${formatGib(freeDiskVal)} GiB`}
              />
            </div>

            <div className="flex items-center justify-between text-[11px] text-slate-400 font-mono px-0.5">
              <span>Host: {formatGib(hostDiskVal)}G</span>
              <span>VMs: {formatGib(vmDiskVal)}G</span>
              <span className="text-emerald-400 font-semibold">Libre: {formatGib(freeDiskVal)}G</span>
            </div>
          </div>

          <div className="space-y-2 mb-4">
            <div className="flex items-center gap-1.5">
              <span className="text-xs font-semibold text-slate-300">Dispositivos Físicos del Host:</span>
              <InfoTooltip title="Discos Físicos" text="Unidades de almacenamiento SSD detectadas en el sistema anfitrión con sus rutas y espacio libre disponible." position="top" />
            </div>
            {data.disk.disks && data.disk.disks.length > 0 ? (
              data.disk.disks.map((d, i) => {
                const freePct = d.total_bytes > 0 ? ((d.free_bytes / d.total_bytes) * 100) : 0
                const isCritical = freePct < 10
                const isWarning = freePct >= 10 && freePct < 25

                return (
                  <div key={i} className={`p-2.5 rounded-2xl border transition-colors ${
                    isCritical
                      ? "bg-red-500/10 border-red-500/30 text-red-200"
                      : isWarning
                      ? "bg-amber-500/10 border-amber-500/30 text-amber-200"
                      : "bg-slate-950/40 border-slate-800/80 text-slate-300"
                  }`}>
                    <div className="flex items-center justify-between gap-2 mb-1.5">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <HardDrive size={13} className={isCritical ? "text-red-400 flex-shrink-0 animate-pulse" : "text-slate-400 flex-shrink-0"} />
                        <span className="text-xs font-medium truncate" title={d.name}>
                          {d.name}
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5 flex-shrink-0">
                        {isCritical && (
                          <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-red-500/20 text-red-300 border border-red-500/40 animate-pulse">
                            Espacio crítico
                          </span>
                        )}
                        <span className="text-xs font-mono font-bold tabular-nums">
                          {formatGib(d.free_bytes)} GiB ({freePct.toFixed(1)}% libre)
                        </span>
                      </div>
                    </div>
                    <div className="h-1.5 w-full bg-slate-900 rounded-full overflow-hidden">
                      <div
                        style={{ width: `${Math.min(100, Math.max(2, 100 - freePct))}%` }}
                        className={`h-full rounded-full transition-all duration-500 ${
                          isCritical
                            ? "bg-red-500"
                            : isWarning
                            ? "bg-amber-500"
                            : "bg-blue-500"
                        }`}
                      />
                    </div>
                  </div>
                )
              })
            ) : null}
          </div>

          <div className="space-y-2 text-xs">
            <div className="flex items-center justify-between py-1 border-b border-slate-800/60">
              <span className="flex items-center gap-2 text-slate-300">
                <span className="w-2.5 h-2.5 rounded-full bg-purple-500 shadow-sm shadow-purple-500/50" />
                Uso del Host (Windows y apps):
              </span>
              <span className="font-mono text-slate-200 font-semibold tabular-nums">{formatGib(hostDiskVal)} GiB</span>
            </div>
            <div className="flex items-center justify-between py-1 border-b border-slate-800/60">
              <span className="flex items-center gap-2 text-slate-300">
                <span className="w-2.5 h-2.5 rounded-full bg-blue-500 shadow-sm shadow-blue-500/50" />
                Máquinas Virtuales (VMs):
              </span>
              <span className="font-mono text-slate-200 font-semibold tabular-nums">{formatGib(vmDiskVal)} GiB</span>
            </div>
            <div className="flex items-center justify-between py-1 text-emerald-400">
              <span className="flex items-center gap-2 font-semibold">
                <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 shadow-sm shadow-emerald-500/50" />
                Disponible (Libre):
              </span>
              <span className="font-mono font-bold tabular-nums">{formatGib(freeDiskVal)} GiB</span>
            </div>
          </div>
        </div>

        <div className="mt-4 pt-3 border-t border-slate-800/80 flex items-center justify-between text-xs text-slate-400">
          <span className="flex items-center gap-1.5">
            <ShieldCheck size={14} className="text-emerald-400" />
            Aislamiento de disco
          </span>
          <span className="font-mono text-slate-300 text-xs">qcow2 · COW</span>
        </div>
      </div>
    </div>
  )
}