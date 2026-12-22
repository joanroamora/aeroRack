import {
  FileChartColumn,
  ClipboardCheck,
  ScanLine,
  Play,
  ListChecks,
  RotateCcw,
  ChevronRight,
} from "lucide-react"
import { display, type Plan, type Language, type Unit } from "../model"
import type { Fleet } from "../fleet/model"
import { elapsed, formatLocation } from "../fleet/model"
import { copy, errorText } from "./text"
import { Evidence } from "./Evidence"
import type { Mission, Scope, Mode } from "./model"
import { Report } from "./Report"
import { Level } from "./Level"

export type Common = { m: Mission; language: Language; unit: Unit }
type Props = Common & {
  fleet: Fleet
  plan: Plan
  pending: boolean
  busy: boolean
  seed?: () => Promise<boolean>
  close: () => void
}

function Setup({ m, language, fleet, plan, pending, busy, seed, close }: Props) {
  const t = copy(language)
  const warning = pending
    ? t.pending
    : !plan.stations.length
      ? t.no_station
      : !m.drones.some((d) => d.enabled)
        ? t.no_drone
        : m.locations.length > 5000
          ? t.limit
          : ""
  function fields(group: "sensor" | "costs") {
    const data = m[group]
    return (
      <details className="missionSettings">
        <summary>{group === "sensor" ? t.errors : t.costs}</summary>
        {group === "costs" && <p>{t.assumptions}</p>}
        {Object.entries(data).map(([k, v]) => (
          <label key={k}>
            {t[k as keyof typeof t]}
            <input
              type="number"
              required
              min={
                k === "positions_hour" ? 0.01 : ["missions_year", "life_years"].includes(k) ? 1 : 0
              }
              max={
                group === "sensor"
                  ? k === "margin_pct"
                    ? 50
                    : 100
                  : k === "life_years"
                    ? 100
                    : k === "missions_year"
                      ? 100000
                      : k === "fixed"
                        ? 1e7
                        : 1e6
              }
              step={["missions_year", "life_years"].includes(k) ? 1 : "any"}
              defaultValue={v}
              onChange={(e) => {
                if (!e.currentTarget.validity.valid) return
                const value = e.currentTarget.valueAsNumber
                if (group === "sensor") m.setSensor({ ...m.sensor, [k]: value })
                else m.setCosts({ ...m.costs, [k]: value })
              }}
            />
          </label>
        ))}
      </details>
    )
  }
  return (
    <form
      className="sidebar missionPane"
      onSubmit={async (e) => {
        e.preventDefault()
        if (busy) return
        if (seed) {
          await seed()
          return
        }
        if (!warning && m.locations.length && (await m.start())) close()
      }}
    >
      <div className="settingsTitle">
        <ListChecks size={19} />
        <h2>{t.setup}</h2>
      </div>
      <div className="scroll">
        <div className="missionBody">
          {seed && (
            <div className="missionNote">
              {t.need}
              <p>
                {t.seed} 2026 · 75% · {Math.min(plan.positions, 6)} {t.differences.toLowerCase()}
              </p>
            </div>
          )}
          {fleet.error && (
            <button type="button" onClick={() => fleet.load()}>
              {t.error} {t.retry}
            </button>
          )}
          <label className="stockField">
            {t.mode}
            <select
              aria-label={t.mode}
              value={m.mode}
              onChange={(e) => m.setMode(e.target.value as Mode)}
            >
              {(["auto", "review", "debug"] as const).map((k) => (
                <option key={k} value={k}>
                  {t[k]}
                </option>
              ))}
            </select>
          </label>
          <label className="stockField">
            {t.targets}
            <select
              aria-label={t.targets}
              value={m.scope}
              onChange={(e) => m.setScope(e.target.value as Scope)}
            >
              {(["all", "level", "rack", "custom"] as const).map((k) => (
                <option key={k} value={k}>
                  {t[k]}
                </option>
              ))}
            </select>
          </label>
          {m.scope === "rack" && (
            <select aria-label="Rack" value={m.rack} onChange={(e) => m.setRack(e.target.value)}>
              {plan.racks.map((r) => (
                <option key={r.id}>{r.id}</option>
              ))}
            </select>
          )}
          <div className="targetCount">
            <ScanLine size={17} />
            <strong>{m.locations.length}</strong> {t.selected}
          </div>
          <div className="extraTasks">
            <h3>{t.extraTasks}</h3>
            <label>
              <input
                type="checkbox"
                checked={m.includeGates && plan.gates.length > 0}
                disabled={!plan.gates.length}
                onChange={(e) => m.setIncludeGates(e.target.checked)}
              />
              {t.includeGates}
            </label>
            <label>
              <input
                type="checkbox"
                checked={m.includePatrol}
                onChange={(e) => m.setIncludePatrol(e.target.checked)}
              />
              {t.includePatrol}
            </label>
          </div>
          {m.scope === "custom" && (
            <>
              <p>{t.hint}</p>
              <div className="chosenTargets">
                {m.custom.map((k) => (
                  <button key={k} type="button" onClick={() => m.choose(k)}>
                    {k} ×
                  </button>
                ))}
              </div>
            </>
          )}
          <div>
            <h3>{t.assign}</h3>
            <p>{t.config}</p>
          </div>
          <div className="unitList">
            {fleet.rows.map((row, i) => (
              <label key={row.id}>
                <input
                  type="checkbox"
                  checked={m.drones[i].enabled}
                  disabled={!row.setup.enabled}
                  onChange={() => m.exclude(row.id)}
                />
                <b>{row.id}</b> {row.model.model}{" "}
                <small>{row.setup.enabled ? row.setup.initial_pct + "%" : t.disabled}</small>
              </label>
            ))}
          </div>
          {fields("sensor")}
          {fields("costs")}
        </div>
      </div>
      <div className="apply">
        {(m.error || warning) && (
          <p className="missionWarning" role="alert">
            {m.error ? errorText(language, m.error) : warning}
          </p>
        )}
        <button
          className="primary"
          disabled={busy || pending || (!seed && (!!warning || !m.locations.length))}
        >
          <Play size={16} />
          {seed ? t.example : t.start}
        </button>
      </div>
    </form>
  )
}

export function MissionPanel(props: Props) {
  const { m, language, unit } = props
  const t = copy(language)
  if (!m.run) return <Setup {...props} />
  const e = m.active!
  const done = m.phase === "done"
  const selected = m.tracked
  const rechecks = m.run.input.rechecks.length
  const count = m.latest.size
  return (
    <>
      <aside className="sidebar missionPane">
        <div className="settingsTitle">
          <ScanLine size={19} />
          <h2>{t.mission}</h2>
          <button
            type="button"
            className="icon"
            aria-label={t.reset}
            title={t.reset}
            disabled={m.busy}
            onClick={() => {
              if (confirm(t.resetMsg)) m.reset()
            }}
          >
            <RotateCcw />
          </button>
        </div>
        <div className="scroll">
          <div className="missionBody">
            <div className="progressBox">
              <div>
                <strong>{t[m.phase]}</strong>
                <b>
                  {count} / {m.targets.size}
                </b>
              </div>
              <progress max={m.targets.size} value={count} />
              {rechecks > 0 && (
                <p>
                  {t.retry} · {rechecks}
                </p>
              )}
              {m.followEvent && (
                <p>
                  {t.event} {e.seq} · {e.drone} · {t[e.before]} → {t[e.state]}{" "}
                  {formatLocation(e.location, language)}
                </p>
              )}
              {m.mode === "debug" && (
                <p>
                  {e.before_pct.toFixed(2)}% → {e.pct.toFixed(2)}% · XYZ{" "}
                  {e.position.map((n) => display(n, unit)).join(" / ")} {unit}
                </p>
              )}
            </div>
            <div className="dispatchHead">
              <h3>{t.distribution}</h3>
              <span>{t.visits}</span>
            </div>
            <div className="miniFleet">
              {props.fleet.rows
                .filter((_, i) => m.run!.input.drones[i].enabled)
                .map(({ id }) => {
                  const f = m.frames.find((frame) => frame.id === id)
                  const [, rack, column] = /^([^-]+)-L\d+-(C\d+)$/.exec(f?.location ?? "") ?? []
                  const here = f?.state === "SCANNING" || f?.state === "PROCESSING"
                  return (
                    <button
                      key={id}
                      type="button"
                      data-mission-drone={id}
                      disabled={!f}
                      aria-pressed={id === m.focused}
                      aria-disabled={!f || m.followEvent}
                      onClick={() => {
                        if (!m.followEvent) m.select(m.pinned === id ? "" : id)
                      }}
                    >
                      <b>{id}</b>
                      <span>{f ? t[f.state] : t.idleDrone}</span>
                      <strong>
                        {m.progressByDrone.get(id)?.visits ?? 0} / {m.totals.get(id) ?? 0}
                      </strong>
                      {f && (
                        <div className="unitTask">
                          {f.target_level ? (
                            <>
                              <Level
                                number={f.target_level}
                                language={language}
                                destination={!here}
                              />
                              <code>
                                {rack} · {column}
                              </code>
                            </>
                          ) : f.location && f.task === "gate_verification" ? (
                            <>
                              <span
                                className={
                                  "taskPill " +
                                  (f.location.startsWith("OUT") ? "dispatchPill" : "gatePill")
                                }
                              >
                                {!here && "→ "}
                                {t.gateTag}
                              </span>
                              <code>{f.location}</code>
                            </>
                          ) : f.location && f.task === "aisle_patrol" ? (
                            <>
                              <span className="taskPill patrolPill">
                                {!here && "→ "}
                                {t.patrolTag}
                              </span>
                              <code>{formatLocation(f.location, language)}</code>
                            </>
                          ) : null}
                          <small>{Math.round(f.pct)}%</small>
                        </div>
                      )}
                    </button>
                  )
                })}
            </div>
            {m.pinned && (
              <button className="secondary" onClick={() => m.select("")}>
                {t.follow}
              </button>
            )}
            <Evidence row={m.capture} language={language} unit={unit} />
            {selected && (
              <p>
                {selected.id} · XYZ {selected.position.map((n) => display(n, unit)).join(" / ")}{" "}
                {unit}
              </p>
            )}
            <div className="journal">
              <h3>{t.history}</h3>
              {m.run.result.events
                .slice(Math.max(0, e.seq - 6), e.seq)
                .reverse()
                .map((s) => (
                  <div key={s.seq}>
                    <b>{s.drone}</b> {t[s.state]}{" "}
                    <span>{formatLocation(s.location, language) || elapsed(s.at_s)}</span>
                  </div>
                ))}
            </div>
          </div>
        </div>
        {m.error && !m.report && (
          <p className="missionWarning" role="alert">
            {errorText(language, m.error)}
          </p>
        )}
        {m.phase === "review" && m.last && (
          <div className="apply decision">
            <p>{t.reviewMsg}</p>
            <button
              className="primary"
              disabled={m.busy}
              onClick={() => m.control("running", "validate")}
            >
              <ClipboardCheck size={16} />
              {t.validate}
            </button>
            <button
              className="secondary"
              title={t.queued}
              disabled={m.busy || rechecks >= 1000}
              onClick={() => m.reinspect(m.last!.location)}
            >
              <RotateCcw size={15} />
              {t.retry}
            </button>
          </div>
        )}
        {done && (
          <div className="apply">
            <button className="primary" onClick={() => m.showReport(true)}>
              <FileChartColumn size={18} />
              {t.view}
              <ChevronRight size={14} />
            </button>
          </div>
        )}
      </aside>
      {m.report && done && <Report m={m} language={language} unit={unit} />}
    </>
  )
}
