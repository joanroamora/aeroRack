import { useState, useEffect } from "react"
import type { Language, Moves, Plan } from "../model"

type XYZ = [number, number, number]
export type TaskType = "rack_inspection" | "gate_verification" | "aisle_patrol"
export type HealthStatus = "optimal" | "watch" | "service" | "replace"
export type HardwareUsage = {
  battery_cycles: number
  flight_hours: number
  propeller_hours: number
  sensor_hours: number
  ambient_c: number
}
export const defaultUsage: HardwareUsage = {
  battery_cycles: 0,
  flight_hours: 0,
  propeller_hours: 0,
  sensor_hours: 0,
  ambient_c: 22,
}
export type ComponentHealth = {
  id: "battery" | "motors" | "propellers" | "esc" | "optics" | "airframe"
  health_pct: number
  status: HealthStatus
  used: number
  delta: number
  rated: number
  remaining: number
  unit: "cycles" | "hours"
  note_value: number
}
export type HealthReport = {
  overall_pct: number
  status: HealthStatus
  soh_pct: number
  nominal_wh: number
  effective_wh: number
  internal_resistance_mohm: number
  cells: number
  ambient_c: number
  peak_temp_c: number
  min_voltage_v: number
  autonomy_impact_pct: number
  grid_charged_wh: number
  charger_efficiency: number
  recommendation:
    | "none"
    | "inspect_props"
    | "service_motors"
    | "replace_battery"
    | "calibrate_optics"
    | "thermal_caution"
  power_profile_w: {
    hover: number
    cruise: number
    climb: number
    descent: number
    sensor_extra: number
  }
  energy_breakdown_wh: {
    cruise: number
    climb: number
    descent: number
    hover: number
    sensors: number
  }
  components: ComponentHealth[]
}
export type Settings = {
  energy_wh: number
  endurance_min: number
  charge_min: number
  speed_m_s: number
  climb_m_s: number
  reserve_pct: number
  price_usd: number | null
  scenario_tier: "budget" | "mid" | "advanced" | null
}
export type Hardware = {
  id: "eyesee" | "matrice4e" | "logis"
  maker: string
  model: string
  source: string
  inventory_source: string
  dimensions_m: XYZ | null
  mass_kg: number | null
  camera_mp: number | null
  published_wh: number | null
  published_flight_min: number | null
  published_charge_min: number | null
  processor: string | null
  defaults: Settings
}
export type Setup = {
  model_id: string
  profile: Settings
  initial_pct: number
  enabled: boolean
  task: TaskType
  usage: HardwareUsage
}
export type Frame = {
  at_s: number
  state: "OUTBOUND" | "FLYING" | "RETURNING" | "QUEUED" | "CHARGING" | "IDLE" | "BLOCKED"
  pct: number
  position: XYZ | null
  location?: string
  activity?: string
  level?: number | null
  power_w?: number
  voltage_v?: number
  current_a?: number
  temp_c?: number
  autonomy_s?: number
}
type Result = {
  id: string
  station: string | null
  model_id: string
  task: TaskType
  assigned: number
  stops: number
  reason: null | "low_start" | "no_station" | "no_gates" | "insufficient_range" | "reserve_reached"
  consumed_wh: number
  charged_wh: number
  grid_charged_wh?: number
  wait_s: number
  charge_s: number
  flight_s: number
  health?: HealthReport
  frames: Frame[]
}
type Trial = { version: number; duration_s: number; drones: Result[] }

export function elapsed(seconds: number) {
  const n = Math.max(0, Math.floor(seconds))
  return [Math.floor(n / 3600), Math.floor(n / 60) % 60, n % 60]
    .map((i) => String(i).padStart(2, "0"))
    .join(":")
}

export function formatLocation(location: string | undefined, language: Language) {
  if (!location) return ""
  if (location.startsWith("AISLE-")) {
    return (language === "es" ? "P" : "A") + location.slice(6)
  }
  return location
}

function defaultTask(): TaskType {
  return "rack_inspection"
}

// A zero-duration queue can have the same timestamp as the start of charging.
function sample(frames: Frame[], seconds: number): Frame {
  const i = frames.findIndex((f) => f.at_s > seconds)
  if (i < 1) return frames[frames.length - 1]
  const a = frames[i - 1],
    b = frames[i]
  const fraction = (seconds - a.at_s) / (b.at_s - a.at_s)
  const mix = (x: number, y: number) => x + (y - x) * fraction
  const mixOpt = (x?: number, y?: number) =>
    x !== undefined && y !== undefined ? mix(x, y) : x
  const start = a.position,
    end = b.position
  return {
    ...a,
    pct: mix(a.pct, b.pct),
    position:
      start && end ? [mix(start[0], end[0]), mix(start[1], end[1]), mix(start[2], end[2])] : null,
    power_w: a.power_w,
    voltage_v: mixOpt(a.voltage_v, b.voltage_v),
    current_a: mixOpt(a.current_a, b.current_a),
    temp_c: mixOpt(a.temp_c, b.temp_c),
    autonomy_s: mixOpt(a.autonomy_s, b.autonomy_s),
  }
}

export function useFleet(plan: Plan | undefined, moves: Moves) {
  const [models, setModels] = useState<Hardware[]>([])
  const [setups, configure] = useState<Setup[]>([])
  const [selected, select] = useState(0)
  const [includeLevel1, setIncludeLevel1State] = useState(false)
  const [trial, show] = useState<Trial>()
  const [time, setTime] = useState(0)
  const [speed, setSpeed] = useState(15)
  const [playing, play] = useState(false)
  const [busy, wait] = useState(false)
  const [error, fail] = useState(false)
  const duration = trial?.duration_s ?? 0

  useEffect(() => {
    if (!playing) return
    const started = performance.now()
    const offset = time
    const timer = window.setInterval(() => {
      const next = offset + ((performance.now() - started) * speed) / 1000
      setTime(Math.min(next, duration))
      if (next >= duration) play(false)
    }, 80)
    return () => window.clearInterval(timer)
    // Seek always pauses. Only start, speed or duration changes restart the clock.
  }, [playing, speed, duration])

  function seek(seconds: number) {
    play(false)
    setTime(seconds)
  }
  function toggle() {
    if (time >= duration) setTime(0)
    play(!playing)
  }
  function clear() {
    seek(0)
    show(undefined)
    fail(false)
  }
  function resize(count: number) {
    clear()
    select(0)
    configure((old) => old.slice(0, count))
  }
  async function load() {
    if (models.length || busy) return
    wait(true)
    fail(false)
    try {
      const response = await fetch("/api/fleet/profiles", { signal: AbortSignal.timeout(10000) })
      if (!response.ok) throw Error()
      const data: Hardware[] = await response.json()
      if (!data.length) throw Error()
      setModels(data)
    } catch {
      fail(true)
    } finally {
      wait(false)
    }
  }
  const drones: Setup[] = Array.from(
    { length: models.length && plan ? plan.config.drones : 0 },
    (_, i) => {
      const model = models[i % models.length]
      return (
        setups[i] ?? {
          model_id: model.id,
          profile: model.defaults,
          initial_pct: 100,
          enabled: true,
          task: defaultTask(),
          usage: { ...defaultUsage },
        }
      )
    },
  )
  const effectiveIncludeLevel1 = includeLevel1 || (plan?.config.levels ?? 1) <= 1
  function setIncludeLevel1(next: boolean) {
    clear()
    setIncludeLevel1State(next)
  }
  function edit(changes: Partial<Setup>) {
    clear()
    configure(drones.map((d, i) => (i === selected ? { ...d, ...changes } : d)))
  }
  async function run(override?: Setup[]) {
    if (!plan || busy) return false
    const payload = override ?? drones
    wait(true)
    clear()
    try {
      const response = await fetch("/api/fleet/simulate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          config: plan.config,
          moves,
          drones: payload,
          include_level_1: effectiveIncludeLevel1,
        }),
        signal: AbortSignal.timeout(15000),
      })
      if (!response.ok) throw Error()
      const data: Trial = await response.json()
      show(data)
      play(data.duration_s > 0)
      return true
    } catch {
      fail(true)
      return false
    } finally {
      wait(false)
    }
  }
  const rows = drones.map((d, i) => {
    const result = trial?.drones[i]
    const station = plan?.stations[i % (plan?.stations.length || 1)]
    const r = station?.rect
    const initial: Frame = {
      at_s: 0,
      state: r || !d.enabled ? "IDLE" : "BLOCKED",
      pct: d.initial_pct,
      position: r ? [r.x + r.w / 2, r.y + r.h / 2, 0] : null,
      location: station?.id ?? "",
      activity: r || !d.enabled ? "idle" : "blocked",
      level: null,
      power_w: 0,
      temp_c: d.usage.ambient_c,
    }
    return {
      id: result?.id ?? "D" + String(i + 1).padStart(2, "0"),
      setup: d,
      station: station?.id,
      model: models.find((m) => m.id === d.model_id)!,
      result,
      frame: result ? sample(result.frames, time) : initial,
    }
  })
  return {
    models,
    rows,
    selected,
    select,
    includeLevel1: effectiveIncludeLevel1,
    setIncludeLevel1,
    edit,
    load,
    run,
    busy,
    error,
    resize,
    clear,
    time,
    duration,
    speed,
    setSpeed,
    playing,
    seek,
    toggle,
    pause: () => play(false),
    snapshot: models.length ? { drones, trial, clock_s: time } : undefined,
  }
}
export type Fleet = ReturnType<typeof useFleet>
