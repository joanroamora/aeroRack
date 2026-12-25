import {
  Pause,
  Play,
  SkipForward,
  StepForward,
  Square,
  FileChartColumn,
  RotateCcw,
} from "lucide-react"
import { strings, type Plan, type Language } from "../model"
import { levelPalette } from "../rendering/levels"
import { Level } from "./Level"
import { Pins } from "../fleet/Playback"
import { elapsed, formatLocation } from "../fleet/model"
import type { Mission, ResolvedObstacle } from "./model"
import { copy } from "./text"

function obstacleBadge(obs: ResolvedObstacle, level: number, language: Language, blocking: boolean) {
  const t = copy(language)
  const lp = language === "es" ? "N" : "L"
  if (!blocking) return `${lp}${level} ${t.mapClearAbove}`
  if (obs.kind === "human") return t.mapHuman
  if (obs.kind === "full_block") return t.mapFullBlock
  const lvls = obs.blocked_levels
  const span =
    lvls.length > 1 ? `${lp}${lvls[0]}–${lp}${lvls[lvls.length - 1]}` : `${lp}${lvls[0] ?? 1}`
  return `${obs.kind === "forklift" ? t.mapForklift : t.mapPallet} ${span}`
}

export function MissionMap({
  m,
  ratio,
  level,
  language,
  plan,
}: {
  m: Mission
  ratio: number
  level: number
  language: Language
  plan: Plan
}) {
  const t = copy(language)
  const route = m.paths.get(m.focused ?? "")
  const horizontal = plan.config.orientation === "horizontal"
  const active = new Map(m.inspecting.map((f) => [f.location, f]))
  const showGates = m.run ? m.run.input.include_gates : m.includeGates && plan.gates.length > 0
  const showPatrol = m.run ? m.run.input.include_patrol : m.includePatrol
  const level1Omitted =
    level === 1 && !(m.run ? m.run.input.include_level_1 : m.includeLevel1)
  return (
    <>
      {level1Omitted && (
        <div className="level1OmittedBanner" data-level1-omitted="true">
          {t.level1MapBanner}
        </div>
      )}
      <svg
        className="flightPath"
        width={ratio * plan.config.width}
        height={ratio * plan.config.depth}
      >
        <defs>
          <pattern
            id="obsHatchCritical"
            width="10"
            height="10"
            patternUnits="userSpaceOnUse"
            patternTransform="rotate(45)"
          >
            <rect width="10" height="10" fill="rgba(217, 56, 58, 0.22)" />
            <line x1="0" y1="0" x2="0" y2="10" stroke="rgba(217, 56, 58, 0.55)" strokeWidth="4" />
          </pattern>
          <pattern
            id="obsHatchWarning"
            width="10"
            height="10"
            patternUnits="userSpaceOnUse"
            patternTransform="rotate(45)"
          >
            <rect width="10" height="10" fill="rgba(217, 119, 6, 0.22)" />
            <line x1="0" y1="0" x2="0" y2="10" stroke="rgba(217, 119, 6, 0.5)" strokeWidth="4" />
          </pattern>
        </defs>
        {m.activeObstacles.map((obs) => {
          const blocking = obs.forbid_overflight || obs.blocked_levels.includes(level)
          const rx = obs.rect.x * ratio
          const ry = obs.rect.y * ratio
          const rw = obs.rect.w * ratio
          const rh = obs.rect.h * ratio
          const cx = rx + rw / 2
          const cy = ry + rh / 2
          const fill = !blocking
            ? "rgba(10, 154, 115, 0.08)"
            : obs.forbid_overflight
              ? "url(#obsHatchCritical)"
              : "url(#obsHatchWarning)"
          const stroke = !blocking ? "#0a9a73" : obs.forbid_overflight ? "#d9383a" : "#d97706"
          const pillBg = !blocking ? "#0a7d5e" : obs.forbid_overflight ? "#b91c1c" : "#b45309"
          const label = obstacleBadge(obs, level, language, blocking)
          const fontSize = label.length > 13 ? 8 : 9
          const pillW = Math.max(54, label.length * (fontSize * 0.64) + 12)
          return (
            <g
              key={obs.id}
              data-obstacle={obs.id}
              data-obstacle-kind={obs.kind}
              data-obstacle-state={blocking ? "blocking" : "underneath"}
            >
              <rect
                x={rx + 1}
                y={ry + 1}
                width={Math.max(2, rw - 2)}
                height={Math.max(2, rh - 2)}
                rx={4}
                fill={fill}
                stroke={stroke}
                strokeWidth={blocking ? 2 : 1.5}
                strokeDasharray={blocking ? undefined : "5 4"}
              />
              <rect
                x={cx - pillW / 2}
                y={cy - 9}
                width={pillW}
                height={18}
                rx={4}
                fill={pillBg}
                opacity={blocking ? 0.94 : 0.85}
              />
              <text
                x={cx}
                y={cy + 3}
                textAnchor="middle"
                fill="#ffffff"
                fontSize={fontSize}
                fontWeight={700}
                fontFamily="Inter, system-ui, sans-serif"
              >
                {label}
              </text>
            </g>
          )
        })}
        {route && (
          <path
            d={route
              .map((p, i) => {
                const next = route[i + 1]
                if (!next) return ""
                const visibleLevel = p.target_level === level || p.target_level === null
                const moving =
                  p.state === "NAVIGATING" ||
                  (p.task === "aisle_patrol" && p.state === "SCANNING")
                if (!visibleLevel || !moving) return ""
                return (
                  "M" +
                  p.position[0] * ratio +
                  "," +
                  p.position[1] * ratio +
                  "L" +
                  next.position[0] * ratio +
                  "," +
                  next.position[1] * ratio
                )
              })
              .join("")}
            stroke={levelPalette(level).accent}
            strokeWidth="2"
            strokeDasharray="4 5"
            opacity=".7"
            fill="none"
          />
        )}
        {showPatrol &&
          plan.aisles.map((a, idx) => {
            const key = "AISLE-" + String(idx + 1).padStart(2, "0")
            const here = active.get(key)
            const done = m.completedChecks.has(key)
            return (
              <line
                key={key}
                data-patrol={key}
                x1={(horizontal ? a.x : a.x + a.w / 2) * ratio}
                y1={(horizontal ? a.y + a.h / 2 : a.y) * ratio}
                x2={(horizontal ? a.x + a.w : a.x + a.w / 2) * ratio}
                y2={(horizontal ? a.y + a.h / 2 : a.y + a.h) * ratio}
                stroke={here ? "#ffcd35" : done ? "#0a9a73" : "#4c5fd5"}
                strokeWidth={here ? 4 : 2.5}
                strokeDasharray={done ? undefined : "6 4"}
                opacity={here || done ? 0.85 : 0.45}
              />
            )
          })}
        {showGates &&
          plan.gates.map((g) => {
            const cx = (g.rect.x + g.rect.w / 2) * ratio
            const cy = (g.rect.y + g.rect.h / 2) * ratio
            const here = active.get(g.id)
            const done = m.completedChecks.has(g.id)
            const r = here ? 7 : 5
            return (
              <g key={g.id}>
                {here && here.state !== "NAVIGATING" && (
                  <line
                    data-scan={g.id}
                    x1={here.position[0] * ratio}
                    y1={here.position[1] * ratio}
                    x2={cx}
                    y2={cy}
                    stroke="#ffbf26"
                    strokeWidth={4}
                  />
                )}
                <polygon
                  data-gate-target={g.id}
                  points={`${cx},${cy - r} ${cx + r},${cy} ${cx},${cy + r} ${cx - r},${cy}`}
                  fill={here ? "#ffcd35" : done ? "#0a9a73" : "#fff"}
                  stroke={done ? "#fff" : "#172942"}
                  strokeWidth={1.5}
                />
              </g>
            )
          })}
        {plan.racks.map((r) =>
          r.levels[level - 1].locations.map((loc) => {
            if (!m.targets.has(loc.id)) return null
            const here = active.get(loc.id),
              done = m.latest.has(loc.id),
              blocked = !done && !here && m.blockedLocations.has(loc.id)
            if (!here && !done && !blocked && m.targets.size > 3500) return null
            const radius = Math.min(
              5,
              ratio * Math.min(horizontal ? r.rect.h : r.rect.w, plan.config.pallet_width) * 0.22,
            )
            return (
              <g key={loc.id} data-blocked-slot={blocked ? loc.id : undefined}>
                {here && here.state !== "NAVIGATING" && (
                  <line
                    data-scan={loc.id}
                    x1={here.position[0] * ratio}
                    y1={here.position[1] * ratio}
                    x2={loc.x * ratio}
                    y2={loc.y * ratio}
                    stroke="#ffbf26"
                    strokeWidth={4}
                  />
                )}
                <circle
                  cx={loc.x * ratio}
                  cy={loc.y * ratio}
                  r={here ? radius * 1.8 : radius}
                  fill={here ? "#ffcd35" : done ? "#0a9a73" : blocked ? "#fee2e2" : "#fff"}
                  stroke={done ? "#fff" : blocked ? "#d9383a" : "#172942"}
                  strokeWidth={1.5}
                />
              </g>
            )
          }),
        )}
      </svg>
      <Pins
        ratio={ratio}
        selected={m.frames.findIndex((f) => f.id === m.focused)}
        select={(i) => m.select(m.frames[i].id === m.pinned ? "" : m.frames[i].id)}
        pins={m.frames.map((f) => {
          const floor = f.target_level
          const reading = f.state === "SCANNING" || f.state === "PROCESSING"
          const prefix = reading ? "" : "→ "
          const loc = formatLocation(f.location, language)
          const isRth = m.rthDrones.has(f.id) && f.state === "RETURNING"
          const badge = isRth
            ? "RTH"
            : floor
              ? prefix + (language === "es" ? "N" : "L") + floor
              : f.location && f.state !== "RETURNING" && f.state !== "IDLE"
                ? prefix + loc
                : undefined
          const color = isRth
            ? "#d97706"
            : floor
              ? levelPalette(floor).accent
              : f.task === "gate_verification" && f.state !== "RETURNING" && f.state !== "IDLE"
                ? f.location.startsWith("OUT")
                  ? "#d96b1f"
                  : "#088f7b"
                : f.task === "aisle_patrol" && f.state !== "RETURNING" && f.state !== "IDLE"
                  ? "#4c5fd5"
                  : undefined
          return {
            id: f.id,
            position: f.position,
            title: [
              t[f.state],
              isRth && t.rthActive,
              floor && prefix + strings[language].level + " " + floor,
              loc && f.state !== "IDLE" && loc,
            ]
              .filter(Boolean)
              .join(" · "),
            badge,
            color,
          }
        })}
      />
    </>
  )
}

export function MissionControls({
  m,
  language,
  open,
}: {
  m: Mission
  language: Language
  open: () => void
}) {
  const t = copy(language)
  if (!m.run)
    return (
      <div className="missionStrip">
        <b>{t.targets}</b>
        {m.locations.length}
        <span>{t[m.mode]}</span>
      </div>
    )
  const done = m.phase === "done",
    stopped = m.phase === "stopped"
  const f = m.tracked
  const activeHere = f?.state === "SCANNING" || f?.state === "PROCESSING"
  return (
    <div className="missionStrip">
      <time>{elapsed(m.time)}</time>
      <b>
        {m.latest.size}/{m.targets.size}
      </b>
      <span className="trackingState">
        {f?.id} · {f && t[f.state]}{" "}
        {f?.target_level ? (
          <>
            <Level number={f.target_level} language={language} destination={!activeHere} />{" "}
            {f.location}
          </>
        ) : f?.location && f.task === "gate_verification" && f.state !== "RETURNING" ? (
          <>
            <span
              className={"taskPill " + (f.location.startsWith("OUT") ? "dispatchPill" : "gatePill")}
            >
              {!activeHere && "→ "}
              {t.gateTag}
            </span>{" "}
            {f.location}
          </>
        ) : f?.location && f.task === "aisle_patrol" && f.state !== "RETURNING" ? (
          <>
            <span className="taskPill patrolPill">
              {!activeHere && "→ "}
              {t.patrolTag}
            </span>{" "}
            {formatLocation(f.location, language)}
          </>
        ) : null}
      </span>
      {m.phase === "review" ? (
        <button className="secondary" onClick={open}>
          {t.review}
        </button>
      ) : done ? (
        <button className="secondary" onClick={() => m.showReport(true)}>
          <FileChartColumn size={15} />
          {t.report}
        </button>
      ) : stopped ? (
        <b>{t.stopped}</b>
      ) : (
        <>
          {m.phase === "running" ? (
            <button className="icon" title={t.pause} aria-label={t.pause} onClick={m.pause}>
              <Pause />
            </button>
          ) : (
            <button
              className="icon"
              aria-label={t.resume}
              title={t.resume}
              onClick={() => m.control("running")}
            >
              <Play />
            </button>
          )}
          <button
            className="icon"
            title={t.next}
            aria-label={t.next}
            disabled={m.phase !== "paused"}
            onClick={m.next}
          >
            <StepForward />
          </button>
          {m.mode !== "review" && (
            <button className="icon" title={t.finish} aria-label={t.finish} onClick={m.finish}>
              <SkipForward />
            </button>
          )}
          <select
            aria-label={t.speed}
            value={m.speed}
            onChange={(e) => m.setSpeed(Number(e.target.value))}
          >
            {[1, 2, 5, 10, 30, 60, 120, 600].map((x) => (
              <option key={x} value={x}>
                {x}×
              </option>
            ))}
          </select>
        </>
      )}
      {!done && !stopped && (
        <button
          className="icon"
          title={t.stop}
          aria-label={t.stop}
          disabled={m.busy}
          onClick={() => m.control("stopped")}
        >
          <Square />
        </button>
      )}
      <button
        className="icon stripReset"
        title={t.reset}
        aria-label={t.reset}
        disabled={m.busy}
        onClick={() => {
          if (confirm(t.resetMsg)) {
            m.reset()
            open()
          }
        }}
      >
        <RotateCcw />
      </button>
    </div>
  )
}
