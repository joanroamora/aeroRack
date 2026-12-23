import { useState, useEffect, useMemo } from "react"
import type { Plan, Moves } from "../model"
import type { Fleet, HealthReport, Setup, TaskType } from "../fleet/model"
import type { Stock, Item, Difference } from "../inventory/model"

export type Mode = "auto" | "review" | "debug"
export type Scope = "all" | "level" | "rack" | "custom"
export type Finding = Difference | "displaced" | "match" | "unreadable"
export type Observation = {
  location: string
  level: number
  drone: string
  seq: number
  attempt: number
  at_s: number
  finding: Finding
  elsewhere: string | null
  expected: Item | null
  observed: Item | null
  evidence: {
    scene: "empty" | "occluded" | "bin" | "box"
    volume_m3: number | null
    margin_pct: number
    confidence: number
    label: string
  }
}
export type TaskCheck = {
  location: string
  task: TaskType
  drone: string
  seq: number
  at_s: number
}
export type FlightState =
  | "IDLE"
  | "ASSIGNED"
  | "WAITING"
  | "NAVIGATING"
  | "SCANNING"
  | "PROCESSING"
  | "RETURNING"
  | "QUEUED"
  | "CHARGING"
export type Step = {
  drone: string
  seq: number
  at_s: number
  state: FlightState
  before: FlightState
  before_pct: number
  pct: number
  location: string
  task?: TaskType
  target_level: number | null
  position: number[]
  reading?: number
  power_w?: number
  voltage_v?: number
  current_a?: number
  temp_c?: number
  soh_pct?: number
  autonomy_s?: number
}
type Totals = {
  positions: number
  readable: number
  unreadable: number
  gate_checks?: number
  aisle_patrols?: number
  duration_s: number
  positions_hour: number
  consumed_wh: number
  charge_s: number
  utilization: number
  accuracy: number
  detected: number
  tp: number
  fp: number
  fn: number
  precision: number | null
  recall: number | null
  manual_s: number
  manual_usd: number
  operating_usd: number
  unit_usd: number
  revenue_usd: number
  capex_usd: number | null
  full_cost_usd: number | null
  break_even_usd: number | null
  manual_unit_usd: number
  customer_savings_usd: number
  annual_margin_usd: number
  roi_year1: number | null
  payback_months: number | null
  drones: {
    id: string
    visits: number
    assigned: number
    model_id: string
    station: string
    flight_s: number
    charge_s: number
    wait_s: number
    consumed_wh: number
    remaining_pct: number
    utilization: number
    health?: HealthReport
  }[]
}
type Result = {
  events: Step[]
  observations: Observation[]
  task_checks?: TaskCheck[]
  report: Totals
  wms_revision: number
}
export const sensors = { unreadable_pct: 2, error_pct: 1, margin_pct: 5 }
export const rates = {
  manual_hour: 10,
  positions_hour: 60,
  operator_hour: 15,
  electricity_kwh: 0.2,
  fixed: 0,
  tariff: 1,
  missions_year: 100,
  life_years: 3,
}
type Input = Pick<Stock, "scenario" | "commands" | "adjustments"> & {
  config: Plan["config"]
  moves: Moves
  drones: Setup[]
  locations: string[]
  mode: Mode
  rechecks: string[]
  sensor: typeof sensors
  costs: typeof rates
  include_gates: boolean
  include_patrol: boolean
}
type Action = { action: string; seq: number; time: number; locations?: string[] }
type Run = { input: Input; result: Result; actions: Action[]; posted?: string[] }
type Phase = "running" | "paused" | "review" | "stopped" | "done"
type Clock = { time: number; cursor: number; phase: Phase }
const empty: Clock = { time: 0, cursor: -1, phase: "paused" }
const toggle = (items: string[], key: string) =>
  items.includes(key) ? items.filter((k) => k !== key) : [...items, key]
async function post<T>(path: string, body: unknown): Promise<T> {
  const response = await fetch("/api/missions/" + path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(60000),
  })
  if (!response.ok) {
    const d = (await response.json()).detail
    throw Error(d?.code ? d.code + (d.location ? " " + d.location : "") : "parameters")
  }
  return response.json()
}

function advance(run: Run, clock: Clock, seconds: number, step = false): Clock {
  const events = run.result.events
  let cursor = clock.cursor
  while (cursor + 1 < events.length && (step || events[cursor + 1].at_s <= seconds)) {
    const e = events[++cursor]
    if (run.input.mode === "review" && e.reading !== undefined)
      return { cursor, time: e.at_s, phase: "review" }
    if (step) break
  }
  const done = cursor === events.length - 1
  return {
    cursor,
    time: done || step ? events[cursor].at_s : seconds,
    phase: done ? "done" : step ? "paused" : "running",
  }
}

export function useMission(
  plan: Plan | undefined,
  moves: Moves,
  level: number,
  fleet: Fleet,
  stock: Stock | undefined,
  update: (s: Stock) => void,
) {
  const [mode, setMode] = useState<Mode>("auto")
  const [scope, setScope] = useState<Scope>("all")
  const [rack, setRack] = useState("R01")
  const [custom, pick] = useState<string[]>([])
  const [includeGates, setIncludeGates] = useState(false)
  const [includePatrol, setIncludePatrol] = useState(false)
  const [excluded, exclude] = useState<string[]>([])
  const [sensor, setSensor] = useState(sensors)
  const [costs, setCosts] = useState(rates)
  const [run, setRun] = useState<Run>()
  const [clock, setClock] = useState(empty)
  const [speed, setSpeed] = useState(5)
  const [busy, wait] = useState(false)
  const [error, fail] = useState("")
  const [report, showReport] = useState(false)
  const [focus, select] = useState("")
  const { time, cursor, phase } = clock
  const result = run?.result
  const active = result?.events[cursor]
  const locations = useMemo(
    () =>
      scope === "custom"
        ? custom
        : (plan?.racks
            .filter((r) => scope !== "rack" || rack === r.id)
            .flatMap((r) =>
              r.levels
                .filter((l) => scope !== "level" || l.number === level)
                .flatMap((l) => l.locations.map((s) => s.id)),
            ) ?? []),
    [custom, level, plan, rack, scope],
  )
  const drones = fleet.rows.map(({ setup, id }) => ({
    ...setup,
    enabled: setup.enabled && !excluded.includes(id),
  }))
  const targets = useMemo(
    () => new Set(run?.input.locations ?? locations),
    [locations, run?.input.locations],
  )
  const paths = useMemo(() => {
    const paths = new Map<string, Step[]>()
    for (const e of result?.events ?? []) {
      if (!paths.has(e.drone)) paths.set(e.drone, [])
      paths.get(e.drone)!.push(e)
    }
    return paths
  }, [result])
  const observations = useMemo(
    () => result?.observations.filter((r) => r.seq <= cursor + 1) ?? [],
    [result, cursor],
  )
  const reachedChecks = useMemo(
    () => result?.task_checks?.filter((c) => c.seq <= cursor + 1) ?? [],
    [result, cursor],
  )
  const completedChecks = useMemo(
    () => new Set(reachedChecks.map((c) => c.location)),
    [reachedChecks],
  )
  const latest = useMemo(() => new Map(observations.map((r) => [r.location, r])), [observations])
  const last = observations.at(-1)
  const totals = useMemo(
    () =>
      new Map(
        [...paths].map(([id, path]) => [id, path.filter((e) => e.state === "PROCESSING").length]),
      ),
    [paths],
  )
  const progressByDrone = useMemo(() => {
    const progress = new Map<string, { visits: number; last?: Observation }>()
    for (const o of observations) {
      progress.set(o.drone, { visits: (progress.get(o.drone)?.visits ?? 0) + 1, last: o })
    }
    for (const c of reachedChecks) {
      const prev = progress.get(c.drone)
      progress.set(c.drone, { visits: (prev?.visits ?? 0) + 1, last: prev?.last })
    }
    return progress
  }, [observations, reachedChecks])
  const pinned = phase !== "review" && mode !== "debug" ? focus : ""
  const frames = [...paths.entries()].map(([id, path]) => {
    let low = 0,
      high = path.length
    while (low < high) {
      const mid = Math.floor((low + high) / 2)
      if (path[mid].seq <= cursor + 1) low = mid + 1
      else high = mid
    }
    const index = low - 1
    const a = path[Math.max(index, 0)],
      b = path[index + 1]
    if (index < 0) return { ...a, id, state: "IDLE" as const, location: "", target_level: null }
    const progress =
      b && b.at_s > a.at_s ? Math.min(1, Math.max(0, (time - a.at_s) / (b.at_s - a.at_s))) : 0
    return {
      ...a,
      id,
      position: b ? a.position.map((v, i) => v + (b.position[i] - v) * progress) : a.position,
      pct: b ? a.pct + (b.pct - a.pct) * progress : a.pct,
      voltage_v:
        b && a.voltage_v !== undefined && b.voltage_v !== undefined
          ? a.voltage_v + (b.voltage_v - a.voltage_v) * progress
          : a.voltage_v,
      temp_c:
        b && a.temp_c !== undefined && b.temp_c !== undefined
          ? a.temp_c + (b.temp_c - a.temp_c) * progress
          : a.temp_c,
      autonomy_s:
        b && a.autonomy_s !== undefined && b.autonomy_s !== undefined
          ? a.autonomy_s + (b.autonomy_s - a.autonomy_s) * progress
          : a.autonomy_s,
    }
  })
  // Follow one active flight without jumping floors on every interleaved event.
  const inspecting = frames.filter((f) =>
    ["NAVIGATING", "SCANNING", "PROCESSING"].includes(f.state),
  )
  const followEvent = phase === "review" || mode === "debug"
  const focused = pinned || (followEvent ? active?.drone : (inspecting[0]?.id ?? active?.drone))
  const tracked = frames.find((f) => f.id === focused)
  const working = inspecting.find((f) => f.id === focused)
  useEffect(() => {
    if (!run || phase !== "running") return
    let now = performance.now()
    const timer = window.setInterval(() => {
      const t = performance.now(),
        delta = ((t - now) / 1000) * speed
      now = t
      setClock((c) => (c.phase === "running" ? advance(run, c, c.time + delta) : c))
    }, 80)
    return () => window.clearInterval(timer)
  }, [run, phase, speed])
  function action(kind: string, locations?: string[]): Action {
    return { action: kind, seq: cursor + 1, time, locations }
  }
  function control(value: Phase, kind: string = value) {
    if (!run) return
    setClock({ ...clock, phase: value })
    setRun({ ...run, actions: [...run.actions, action(kind)] })
  }
  function pause() {
    if (phase === "running") control("paused")
  }
  function reset(layout = false) {
    setRun(undefined)
    setClock(empty)
    showReport(false)
    fail("")
    select("")
    if (layout) {
      pick([])
      setRack("R01")
      setScope("all")
      setIncludeGates(false)
      setIncludePatrol(false)
      exclude([])
    }
  }
  function choose(key: string) {
    if (run || !key || busy) return
    setScope("custom")
    pick(toggle(scope === "custom" ? custom : [], key))
  }
  async function execute(body: Input, previous?: Run) {
    if (busy) return false
    fail("")
    wait(true)
    try {
      const data = await post<Result>("simulate", body)
      const next = {
        input: body,
        result: data,
        actions: previous
          ? [
              ...previous.actions,
              action("reinspect", body.rechecks.slice(previous.input.rechecks.length)),
            ]
          : [action("start")],
      }
      setRun(next)
      setClock(
        previous
          ? { ...clock, phase: body.mode === "debug" ? "paused" : "running" }
          : advance(next, empty, 0, body.mode === "debug"),
      )
      showReport(false)
      return true
    } catch (e) {
      fail(e instanceof Error ? e.message : "offline")
      return false
    } finally {
      wait(false)
    }
  }
  async function start() {
    if (!stock || !plan) return false
    const { scenario, commands, adjustments } = stock
    return execute({
      config: plan.config,
      moves,
      scenario,
      commands,
      adjustments,
      drones,
      mode,
      locations,
      sensor,
      costs,
      rechecks: [],
      include_gates: includeGates && plan.gates.length > 0,
      include_patrol: includePatrol,
    })
  }
  async function reinspect(...keys: string[]) {
    if (run && !run.posted)
      return execute({ ...run.input, rechecks: [...run.input.rechecks, ...keys] }, run)
  }
  function next() {
    if (!run || phase !== "paused") return
    setRun({ ...run, actions: [...run.actions, action("step")] })
    setClock(advance(run, clock, time, true))
  }
  function finish() {
    if (!run || mode === "review" || phase === "stopped") return
    setRun({ ...run, actions: [...run.actions, action("finish")] })
    setClock(advance(run, clock, run.result.events.at(-1)!.at_s))
  }
  async function approve(selected: string[]) {
    if (!run || run.posted || busy || phase !== "done" || !selected.length) return
    wait(true)
    fail("")
    try {
      const stock = await post<Stock>("approve", {
        ...run.input,
        selected,
        confirmed: true,
        revision: run.result.wms_revision,
      })
      update({ ...stock, commands: run.input.commands })
      setRun({
        ...run,
        posted: selected,
        actions: [...run.actions, action("approve_wms", selected)],
      })
    } catch (e) {
      fail(e instanceof Error ? e.message : "offline")
    } finally {
      wait(false)
    }
  }
  const snapshot = run && {
    input: run.input,
    actions: run.actions,
    clock,
    posted: run.posted,
    result:
      phase === "done"
        ? result
        : {
            events: result!.events.slice(0, cursor + 1),
            observations,
            task_checks: reachedChecks,
          },
  }
  return {
    mode,
    setMode,
    scope,
    setScope,
    rack,
    setRack,
    includeGates,
    setIncludeGates,
    includePatrol,
    setIncludePatrol,
    locations,
    custom,
    choose,
    drones,
    exclude: (id: string) => exclude(toggle(excluded, id)),
    sensor,
    setSensor,
    costs,
    setCosts,
    run,
    active,
    phase,
    time,
    speed,
    setSpeed,
    control,
    pause,
    reset,
    start,
    approve,
    reinspect,
    next,
    finish,
    busy,
    error,
    report,
    showReport,
    latest,
    last,
    completedChecks,
    frames,
    focused,
    tracked,
    inspecting,
    totals,
    progressByDrone,
    followEvent,
    followLevel: working?.target_level,
    capture: followEvent || !focused ? last : progressByDrone.get(focused)?.last,
    pinned,
    select,
    paths,
    targets,
    snapshot,
  }
}
export type Mission = ReturnType<typeof useMission>
