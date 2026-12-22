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
import { elapsed } from "../fleet/model"
import type { Mission } from "./model"
import { copy } from "./text"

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
  return (
    <>
      <svg
        className="flightPath"
        width={ratio * plan.config.width}
        height={ratio * plan.config.depth}
      >
        {route && (
          <path
            d={route
              .map((p, i) =>
                p.target_level === level && p.state === "NAVIGATING" && route[i + 1]
                  ? "M" +
                    p.position[0] * ratio +
                    "," +
                    p.position[1] * ratio +
                    "L" +
                    route[i + 1].position[0] * ratio +
                    "," +
                    route[i + 1].position[1] * ratio
                  : "",
              )
              .join("")}
            stroke={levelPalette(level).accent}
            strokeWidth="2"
            strokeDasharray="4 5"
            opacity=".7"
            fill="none"
          />
        )}
        {plan.racks.map((r) =>
          r.levels[level - 1].locations.map((loc) => {
            if (!m.targets.has(loc.id)) return null
            const here = active.get(loc.id),
              done = m.latest.has(loc.id)
            if (!here && !done && m.targets.size > 3500) return null
            const radius = Math.min(
              5,
              ratio * Math.min(horizontal ? r.rect.h : r.rect.w, plan.config.pallet_width) * 0.22,
            )
            return (
              <g key={loc.id}>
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
                  fill={here ? "#ffcd35" : done ? "#0a9a73" : "#fff"}
                  stroke={done ? "#fff" : "#172942"}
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
          return {
            id: f.id,
            position: f.position,
            title: [
              t[f.state],
              floor && prefix + strings[language].level + " " + floor,
              floor && f.location,
            ]
              .filter(Boolean)
              .join(" · "),
            badge: floor ? prefix + (language === "es" ? "N" : "L") + floor : undefined,
            color: floor ? levelPalette(floor).accent : undefined,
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
  return (
    <div className="missionStrip">
      <time>{elapsed(m.time)}</time>
      <b>
        {m.latest.size}/{m.targets.size}
      </b>
      <span className="trackingState">
        {f?.id} · {f && t[f.state]}{" "}
        {f?.target_level && (
          <>
            <Level
              number={f.target_level}
              language={language}
              destination={f.state !== "SCANNING" && f.state !== "PROCESSING"}
            />{" "}
            {f.location}
          </>
        )}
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
