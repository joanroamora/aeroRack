import { Play, Pause, SkipForward, StepForward } from "lucide-react"
import { elapsed, formatLocation, type Fleet } from "./model"
import { Status } from "./Panel"
import { fleetText } from "./text"
import { levelPalette } from "../rendering/levels"
import type { Language, Plan, Unit } from "../model"

export function Playback({
  fleet: f,
  language,
  unit,
  ports,
}: {
  fleet: Fleet
  language: Language
  unit: Unit
  ports: number
}) {
  const t = fleetText[language]
  const row = f.rows[f.selected]
  const next = row?.result?.frames.find(
    (frame) => frame.at_s > f.time && frame.state !== row.frame.state,
  )
  const done = f.duration > 0 && f.time >= f.duration
  return (
    <div className="playback">
      <Status fleet={f} language={language} unit={unit} ports={ports} />
      {row && (
        <div className="track">
          <button
            className="icon"
            aria-label={f.playing ? t.pause : t.play}
            title={f.playing ? t.pause : t.play}
            onClick={f.toggle}
            disabled={!f.duration}
          >
            {f.playing ? <Pause /> : <Play />}
          </button>
          <time title={done ? t.complete : t.clock}>{elapsed(f.time)}</time>
          <input
            type="range"
            aria-label={t.clock}
            min="0"
            max={f.duration || 1}
            step="any"
            value={f.time}
            disabled={!f.duration}
            onChange={(e) => f.seek(e.target.valueAsNumber)}
          />
          <time>{elapsed(f.duration)}</time>
          <button
            className="icon"
            title={t.next}
            aria-label={t.next}
            disabled={!next}
            onClick={() => next && f.seek(next.at_s)}
          >
            <StepForward />
          </button>
          <button
            className="icon"
            title={t.finish}
            aria-label={t.finish}
            disabled={done || !f.duration}
            onClick={() => f.seek(f.duration)}
          >
            <SkipForward />
          </button>
          <select
            aria-label={t.speed}
            value={f.speed}
            onChange={(e) => f.setSpeed(Number(e.target.value))}
          >
            {[1, 5, 15, 60, 120, 600].map((n) => (
              <option value={n} key={n}>
                {n}×
              </option>
            ))}
          </select>
        </div>
      )}
    </div>
  )
}

function targetPoint(plan: Plan, location: string | undefined, level: number) {
  if (!location) return null
  const gate = plan.gates.find((g) => g.id === location)
  if (gate) return { x: gate.rect.x + gate.rect.w / 2, y: gate.rect.y + gate.rect.h / 2 }
  for (const rack of plan.racks) {
    const slot = rack.levels[level - 1]?.locations.find((s) => s.id === location)
    if (slot) return { x: slot.x, y: slot.y }
  }
  return null
}

// The map is a projection. Group coincident units without changing their coordinates.
export function Markers({
  fleet: f,
  plan,
  level,
  ratio,
  language,
}: {
  fleet: Fleet
  plan: Plan
  level: number
  ratio: number
  language: Language
}) {
  const t = fleetText[language]
  const focused = f.rows[f.selected]
  const frames = focused?.result?.frames
  const routeColor =
    focused?.setup.task === "gate_verification"
      ? "#088f7b"
      : focused?.setup.task === "aisle_patrol"
        ? "#4c5fd5"
        : levelPalette(level).accent
  const routePath =
    frames && frames.length > 1
      ? frames
          .map((frame, i) => {
            const next = frames[i + 1]
            if (!frame.position || !next?.position) return ""
            if (frame.state !== "OUTBOUND" && frame.state !== "FLYING") return ""
            if (frame.level && frame.level !== level) return ""
            if (
              frame.position[0] === next.position[0] &&
              frame.position[1] === next.position[1]
            )
              return ""
            return (
              "M" +
              frame.position[0] * ratio +
              "," +
              frame.position[1] * ratio +
              "L" +
              next.position[0] * ratio +
              "," +
              next.position[1] * ratio
            )
          })
          .join("")
      : ""
  return (
    <>
      <svg
        className="flightPath"
        width={ratio * plan.config.width}
        height={ratio * plan.config.depth}
      >
        {routePath && (
          <path
            d={routePath}
            stroke={routeColor}
            strokeWidth="2"
            strokeDasharray="4 5"
            opacity=".65"
            fill="none"
          />
        )}
        {f.rows.map(({ id, frame }) => {
          if (!frame.position || frame.state !== "FLYING") return null
          if (frame.activity === "inspecting" || frame.activity === "verifying") {
            const pt = targetPoint(plan, frame.location, level)
            if (!pt) return null
            const beam = frame.activity === "verifying" ? "#0aa888" : "#ffbf26"
            return (
              <g key={id}>
                <line
                  data-fleet-scan={frame.location}
                  x1={frame.position[0] * ratio}
                  y1={frame.position[1] * ratio}
                  x2={pt.x * ratio}
                  y2={pt.y * ratio}
                  stroke={beam}
                  strokeWidth={3.5}
                />
                <circle
                  cx={pt.x * ratio}
                  cy={pt.y * ratio}
                  r={5.5}
                  fill={beam}
                  stroke="#172942"
                  strokeWidth={1.5}
                />
              </g>
            )
          }
          if (frame.activity === "patrolling" && frame.location?.startsWith("AISLE-")) {
            const aisleIdx = Number(frame.location.slice(6)) - 1
            const aisle = plan.aisles[aisleIdx]
            if (!aisle) return null
            const h = plan.config.orientation === "horizontal"
            return (
              <line
                key={id}
                data-fleet-patrol={frame.location}
                x1={(h ? aisle.x : aisle.x + aisle.w / 2) * ratio}
                y1={(h ? aisle.y + aisle.h / 2 : aisle.y) * ratio}
                x2={(h ? aisle.x + aisle.w : aisle.x + aisle.w / 2) * ratio}
                y2={(h ? aisle.y + aisle.h / 2 : aisle.y + aisle.h) * ratio}
                stroke="#4c5fd5"
                strokeWidth={3}
                strokeDasharray="6 4"
                opacity={0.7}
              />
            )
          }
          return null
        })}
      </svg>
      <Pins
        ratio={ratio}
        selected={f.selected}
        select={f.select}
        pins={f.rows.map(({ id, frame, setup }) => {
          const loc = formatLocation(frame.location, language)
          const active = frame.state === "OUTBOUND" || frame.state === "FLYING"
          const badge =
            active && frame.level
              ? (frame.activity === "transit" ? "→ " : "") +
                (language === "es" ? "N" : "L") +
                frame.level
              : active && loc
                ? (frame.activity === "transit" ? "→ " : "") + loc
                : undefined
          const color =
            active && frame.level
              ? levelPalette(frame.level).accent
              : active && setup.task === "gate_verification"
                ? frame.location?.startsWith("OUT")
                  ? "#d96b1f"
                  : "#088f7b"
                : active && setup.task === "aisle_patrol"
                  ? "#4c5fd5"
                  : undefined
          const stateLabel = !setup.enabled
            ? t.disabled
            : frame.state === "FLYING" && frame.activity && frame.activity in t
              ? t[frame.activity as keyof typeof t]
              : t[frame.state]
          return {
            id,
            position: frame.position,
            title: [t[setup.task], stateLabel, loc].filter(Boolean).join(" · "),
            badge,
            color,
          }
        })}
      />
    </>
  )
}
export function Pins({
  pins,
  ratio,
  selected: focus,
  select,
}: {
  pins: { id: string; position: number[] | null; title: string; badge?: string; color?: string }[]
  ratio: number
  selected: number
  select: (i: number) => void
}) {
  const groups = new Map<string, number[]>()
  pins.forEach(({ position }, i) => {
    if (!position) return
    const [x, y] = position
    const key = Math.round(x * ratio) + "," + Math.round(y * ratio)
    const indices = groups.get(key) ?? []
    indices.push(i)
    groups.set(key, indices)
  })
  return [...groups.values()].map((group) => {
    const selected = group.includes(focus)
    const i = selected ? focus : group[0]
    const { position, id, title, badge, color } = pins[i]
    const [x, y] = position!
    return (
      <button
        type="button"
        data-drone={id}
        key={id}
        className="dronePin"
        aria-pressed={selected}
        style={{ left: x * ratio, top: y * ratio }}
        title={id + " · " + title}
        onClick={() => select(group[(group.indexOf(focus) + 1) % group.length])}
      >
        <svg
          viewBox="0 0 22 18"
          width="36"
          height="30"
          shapeRendering="crispEdges"
          aria-hidden="true"
        >
          {[0, 1, 2, 3].map((i) => (
            <g
              key={i}
              transform={
                "translate(" +
                (i % 2 ? 22 : 0) +
                " " +
                (i > 1 ? 18 : 0) +
                ") scale(" +
                (i % 2 ? -1 : 1) +
                " " +
                (i > 1 ? -1 : 1) +
                ")"
              }
            >
              <path fill="#102443" d="M2 0h4v1h1v1h1v4h2v4H7V8H2V7H1V6H0V2h1V1h1z" />
              <path fill="#c6d5e8" d="M2 1h4v1h1v4H6v1H2V6H1V2h1z" />
              <path fill="#354869" d="M3 2h2v1h1v2H5v1H3V5H2V3h1z" />
              <path fill="#fff" d="M3 3h2v2H3z" />
            </g>
          ))}
          <path fill="#142b49" d="M8 2h6v3h1v9h-1v2H8v-2H7V5h1z" />
          <path fill="currentColor" d="M9 5h4v1h1v7H8V6h1z" />
          <path fill="white" d="M10 3h2v2h-2zM9 7h4v2H9z" />
        </svg>
        <span style={color ? { background: color } : undefined}>
          {id}
          {badge && " · " + badge}
          {group.length > 1 ? " +" + (group.length - 1) : ""}
        </span>
      </button>
    )
  })
}
