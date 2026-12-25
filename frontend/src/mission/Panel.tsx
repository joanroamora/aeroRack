import { useState } from "react"
import {
  FileChartColumn,
  ClipboardCheck,
  ScanLine,
  Play,
  ListChecks,
  RotateCcw,
  ChevronRight,
  ShieldAlert,
  Plus,
  Trash2,
  Home,
} from "lucide-react"
import { display, parseLocation, type Plan, type Language, type Unit } from "../model"
import type { Fleet } from "../fleet/model"
import { elapsed, formatLocation } from "../fleet/model"
import { copy, errorText, formatAlert } from "./text"
import { Evidence } from "./Evidence"
import {
  defaultObstacleLevels,
  type AisleSection,
  type Mission,
  type Mode,
  type ObstacleKind,
  type Scope,
} from "./model"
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

function obstacleSummary(
  obs: { aisle: number; kind: ObstacleKind; section: AisleSection; blocked_levels: number[]; start_s: number; end_s: number | null },
  language: Language,
) {
  const t = copy(language)
  const ap = language === "es" ? "P" : "A"
  const lp = language === "es" ? "N" : "L"
  const lvls =
    obs.blocked_levels.length > 1
      ? `${lp}${obs.blocked_levels[0]}–${lp}${obs.blocked_levels[obs.blocked_levels.length - 1]}`
      : `${lp}${obs.blocked_levels[0] ?? 1}`
  const win =
    obs.end_s === null
      ? t.permanent
      : `${Math.round(obs.start_s)}–${Math.round(obs.end_s)}s`
  return `${ap}${String(obs.aisle).padStart(2, "0")} · ${t[`kind_${obs.kind}` as keyof typeof t]} · ${lvls} · ${win}`
}

function Setup({ m, language, fleet, plan, pending, busy, seed, close }: Props) {
  const t = copy(language)
  const [aisle, setAisle] = useState(Math.min(2, plan.config.aisles))
  const [kind, setKind] = useState<ObstacleKind>("forklift")
  const [section, setSection] = useState<AisleSection>("all")
  const [temporary, setTemporary] = useState(false)
  const [startS, setStartS] = useState(0)
  const [endS, setEndS] = useState(90)

  const warning = pending
    ? t.pending
    : !plan.stations.length
      ? t.no_station
      : !m.drones.some((d) => d.enabled)
        ? t.no_drone
        : m.scope === "level" && !m.includeLevel1 && m.locations.length === 0
          ? t.level1SkippedWarning
          : m.locations.length > 5000
            ? t.limit
            : ""

  const safeAisle = Math.min(aisle, plan.config.aisles)
  const p2 = Math.min(2, plan.config.aisles)

  function handleAddObstacle() {
    const start = Math.max(0, Number.isFinite(startS) ? startS : 0)
    const end = temporary ? Math.max(start + 10, Number.isFinite(endS) ? endS : start + 60) : null
    m.addObstacle({
      aisle: safeAisle,
      kind,
      section,
      blocked_levels: defaultObstacleLevels(kind, plan.config.levels),
      start_s: start,
      end_s: end,
    })
  }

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
          <div className="field level1PolicyBox">
            <span>{t.level1Policy}</span>
            <div className="seg">
              <button
                type="button"
                data-mission-l1="omit"
                disabled={plan.config.levels <= 1}
                aria-pressed={!m.includeLevel1}
                onClick={() => m.setIncludeLevel1(false)}
              >
                {t.omitLevel1}
              </button>
              <button
                type="button"
                data-mission-l1="authorize"
                aria-pressed={m.includeLevel1}
                onClick={() => m.setIncludeLevel1(true)}
              >
                {t.authorizeLevel1}
              </button>
            </div>
            <small className="bayNote">
              {plan.config.levels <= 1
                ? t.singleLevelNote
                : m.includeLevel1
                  ? t.level1AuthorizedNote
                  : t.level1OmittedNote}
            </small>
          </div>
          <label className="stockField">
            {t.targets}
            <select
              aria-label={t.targets}
              value={m.scope}
              onChange={(e) => m.setScope(e.target.value as Scope)}
            >
              {(["all", "level", "rack", "bay", "custom"] as const).map((k) => (
                <option key={k} value={k}>
                  {t[k]}
                </option>
              ))}
            </select>
          </label>
          {(m.scope === "rack" || m.scope === "bay") && (
            <select aria-label="Rack" value={m.rack} onChange={(e) => m.setRack(e.target.value)}>
              {plan.racks.map((r) => (
                <option key={r.id}>{r.id}</option>
              ))}
            </select>
          )}
          {m.scope === "bay" && (
            <select
              aria-label={t.bayLabel}
              value={m.bay}
              onChange={(e) => m.setBay(Number(e.target.value))}
            >
              {Array.from({ length: plan.config.bays }, (_, idx) => (
                <option key={idx + 1} value={idx + 1}>
                  {t.bayLabel} {String(idx + 1).padStart(2, "0")}
                </option>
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
          <details className="missionSettings commandBox">
            <summary>
              <span>{t.commandCenter}</span>
              {m.obstacles.length > 0 && <b className="obsCountBadge">{m.obstacles.length}</b>}
            </summary>
            <div className="policyNote">
              <ShieldAlert size={14} />
              <span>{t.humanPolicy}</span>
            </div>
            <div className="presetRow">
              <button
                type="button"
                className="presetBtn critical"
                data-preset="human"
                onClick={() =>
                  m.addObstacle({
                    aisle: p2,
                    kind: "human",
                    section: "all",
                    blocked_levels: defaultObstacleLevels("human", plan.config.levels),
                    start_s: 0,
                    end_s: null,
                  })
                }
              >
                {t.presetHuman}
                {String(p2).padStart(2, "0")}
              </button>
              <button
                type="button"
                className="presetBtn warning"
                data-preset="forklift"
                onClick={() =>
                  m.addObstacle({
                    aisle: p2,
                    kind: "forklift",
                    section: "all",
                    blocked_levels: defaultObstacleLevels("forklift", plan.config.levels),
                    start_s: 0,
                    end_s: null,
                  })
                }
              >
                {t.presetForklift}
                {String(p2).padStart(2, "0")}
              </button>
              <button
                type="button"
                className="presetBtn"
                data-preset="pallet_floor"
                onClick={() =>
                  m.addObstacle({
                    aisle: 1,
                    kind: "pallet_floor",
                    section: "center",
                    blocked_levels: defaultObstacleLevels("pallet_floor", plan.config.levels),
                    start_s: 0,
                    end_s: 90,
                  })
                }
              >
                {t.presetPallet}01
              </button>
            </div>
            <div className="obsForm">
              <label>
                {t.aisleLabel}
                <select
                  aria-label={t.aisleLabel}
                  value={safeAisle}
                  onChange={(e) => setAisle(Number(e.target.value))}
                >
                  {plan.aisles.map((_, idx) => (
                    <option key={idx + 1} value={idx + 1}>
                      {t.aisleLabel} {String(idx + 1).padStart(2, "0")}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                {t.obstacleType}
                <select
                  aria-label={t.obstacleType}
                  value={kind}
                  onChange={(e) => setKind(e.target.value as ObstacleKind)}
                >
                  {(["human", "forklift", "pallet_floor", "full_block"] as const).map((k) => (
                    <option key={k} value={k}>
                      {t[`kind_${k}` as keyof typeof t]}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                {t.sectionLabel}
                <select
                  aria-label={t.sectionLabel}
                  value={section}
                  onChange={(e) => setSection(e.target.value as AisleSection)}
                >
                  {(["all", "north", "center", "south"] as const).map((s) => (
                    <option key={s} value={s}>
                      {t[`section_${s}` as keyof typeof t]}
                    </option>
                  ))}
                </select>
              </label>
              <label className="obsCheck">
                <input
                  type="checkbox"
                  checked={temporary}
                  onChange={(e) => setTemporary(e.target.checked)}
                />
                {t.temporary}
              </label>
              {temporary && (
                <div className="obsTimeRow">
                  <label>
                    {t.startAtS}
                    <input
                      type="number"
                      min={0}
                      max={86400}
                      value={startS}
                      onChange={(e) => setStartS(e.currentTarget.valueAsNumber || 0)}
                    />
                  </label>
                  <label>
                    {t.endAtS}
                    <input
                      type="number"
                      min={1}
                      max={86400}
                      value={endS}
                      onChange={(e) => setEndS(e.currentTarget.valueAsNumber || 60)}
                    />
                  </label>
                </div>
              )}
              <button
                type="button"
                className="secondary obsAddBtn"
                data-add-obstacle="true"
                onClick={handleAddObstacle}
              >
                <Plus size={14} />
                {t.addObstacle}
              </button>
            </div>
            {m.obstacles.length > 0 ? (
              <div className="obsList">
                {m.obstacles.map((obs) => (
                  <div key={obs.id} className={"obsChip " + obs.kind} data-obs-item={obs.id}>
                    <span>{obstacleSummary(obs, language)}</span>
                    <button
                      type="button"
                      className="icon"
                      aria-label={"Remove " + obs.id}
                      onClick={() => m.removeObstacle(obs.id)}
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                ))}
              </div>
            ) : (
              <p className="obsEmpty">{t.noObstacles}</p>
            )}
          </details>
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
  const { m, language, unit, plan } = props
  const t = copy(language)
  const [consoleTab, setConsoleTab] = useState<"all" | "alerts" | "events">("all")
  const [liveAisle, setLiveAisle] = useState(Math.min(2, plan.config.aisles))
  const [liveKind, setLiveKind] = useState<ObstacleKind>("human")
  const [liveSection, setLiveSection] = useState<AisleSection>("all")
  const [liveDur, setLiveDur] = useState(0)

  if (!m.run) return <Setup {...props} />
  const e = m.active
  const done = m.phase === "done"
  const stopped = m.phase === "stopped"
  const selected = m.tracked
  const rechecks = m.run.input.rechecks.length
  const count = m.latest.size
  const blockedCount = m.blockedLocations.size
  const safeLiveAisle = Math.min(liveAisle, plan.config.aisles)
  const recentEvents = e
    ? m.run.result.events.slice(Math.max(0, e.seq - 8), e.seq).reverse()
    : []
  const recentAlerts = [...m.reachedAlerts].reverse()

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
              {blockedCount > 0 && (
                <p className="blockedMeta" data-blocked-count={blockedCount}>
                  <ShieldAlert size={13} />
                  {blockedCount} {t.blockedBanner}
                </p>
              )}
              {rechecks > 0 && (
                <p>
                  {t.retry} · {rechecks}
                </p>
              )}
              {m.followEvent && e && (
                <p>
                  {t.event} {e.seq} · {e.drone} · {t[e.before]} → {t[e.state]}{" "}
                  {formatLocation(e.location, language)}
                </p>
              )}
              {m.mode === "debug" && e && (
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
                  const parsed = parseLocation(f?.location ?? "")
                  const bayTag = language === "es" ? "C" : "B"
                  const here = f?.state === "SCANNING" || f?.state === "PROCESSING"
                  const isRth = m.rthDrones.has(id)
                  const canRth = !done && !stopped && !m.busy && !m.run!.posted && !isRth && !!f
                  return (
                    <div key={id} className="miniDroneRow">
                      <button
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
                        <span>{isRth ? t.rthActive : f ? t[f.state] : t.idleDrone}</span>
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
                                  {parsed
                                    ? `${parsed.rack} · ${bayTag}${String(parsed.bay).padStart(2, "0")}-S${parsed.slot}`
                                    : f.location}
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
                      <button
                        type="button"
                        className={"rthBtn" + (isRth ? " active" : "")}
                        data-rth-drone={id}
                        title={t.rthTitle}
                        aria-label={`${t.rthButton} ${id}`}
                        disabled={!canRth}
                        onClick={() => void m.triggerRth(id)}
                      >
                        <Home size={12} />
                        {t.rthButton}
                      </button>
                    </div>
                  )
                })}
            </div>
            {!done && !stopped && !m.run.posted && (
              <details className="missionSettings liveCommand">
                <summary>{t.injectLive}</summary>
                <div className="obsForm">
                  <label>
                    {t.aisleLabel}
                    <select
                      aria-label={t.injectLive + " " + t.aisleLabel}
                      value={safeLiveAisle}
                      onChange={(ev) => setLiveAisle(Number(ev.target.value))}
                    >
                      {plan.aisles.map((_, idx) => (
                        <option key={idx + 1} value={idx + 1}>
                          {t.aisleLabel} {String(idx + 1).padStart(2, "0")}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    {t.obstacleType}
                    <select
                      aria-label={t.injectLive + " " + t.obstacleType}
                      value={liveKind}
                      onChange={(ev) => setLiveKind(ev.target.value as ObstacleKind)}
                    >
                      {(["human", "forklift", "pallet_floor", "full_block"] as const).map((k) => (
                        <option key={k} value={k}>
                          {t[`kind_${k}` as keyof typeof t]}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    {t.sectionLabel}
                    <select
                      aria-label={t.injectLive + " " + t.sectionLabel}
                      value={liveSection}
                      onChange={(ev) => setLiveSection(ev.target.value as AisleSection)}
                    >
                      {(["all", "north", "center", "south"] as const).map((s) => (
                        <option key={s} value={s}>
                          {t[`section_${s}` as keyof typeof t]}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    {t.durationForS}
                    <input
                      type="number"
                      min={0}
                      max={3600}
                      value={liveDur}
                      onChange={(ev) => setLiveDur(ev.currentTarget.valueAsNumber || 0)}
                    />
                  </label>
                  <button
                    type="button"
                    className="secondary obsAddBtn"
                    data-inject-obstacle="true"
                    disabled={m.busy}
                    onClick={() =>
                      void m.injectObstacleLive({
                        aisle: safeLiveAisle,
                        kind: liveKind,
                        section: liveSection,
                        blocked_levels: defaultObstacleLevels(liveKind, plan.config.levels),
                        duration_s: liveDur > 0 ? liveDur : null,
                      })
                    }
                  >
                    <Plus size={14} />
                    {t.injectNow} ({elapsed(m.time)})
                  </button>
                </div>
              </details>
            )}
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
            <div className="journal" data-command-console="true">
              <div className="consoleHead">
                <h3>{t.history}</h3>
                <div className="consoleTabs" role="tablist">
                  {(["all", "alerts", "events"] as const).map((tab) => (
                    <button
                      key={tab}
                      type="button"
                      role="tab"
                      aria-selected={consoleTab === tab}
                      onClick={() => setConsoleTab(tab)}
                    >
                      {tab === "all"
                        ? t.consoleAll
                        : tab === "alerts"
                          ? `${t.consoleAlerts}${recentAlerts.length ? ` (${recentAlerts.length})` : ""}`
                          : t.consoleEvents}
                    </button>
                  ))}
                </div>
              </div>
              {consoleTab !== "events" &&
                (recentAlerts.length > 0 ? (
                  recentAlerts.slice(0, 8).map((a) => (
                    <div
                      key={"a-" + a.seq}
                      className={"alertRow " + a.severity}
                      data-alert-code={a.code}
                    >
                      <span className="alertDot" />
                      <div className="alertText">{formatAlert(a, language)}</div>
                      <time>{elapsed(a.at_s)}</time>
                    </div>
                  ))
                ) : consoleTab === "alerts" ? (
                  <p className="obsEmpty">{t.noAlerts}</p>
                ) : null)}
              {consoleTab !== "alerts" &&
                recentEvents.slice(0, 6).map((s) => (
                  <div key={"e-" + s.seq}>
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
