import { useState } from "react"
import { BatteryCharging, Drone, ExternalLink, Play, RotateCcw, Wrench } from "lucide-react"
import { display, fromMetric, toMetric, type Unit, type Language } from "../model"
import { levelPalette } from "../rendering/levels"
import { HealthModal } from "./HealthModal"
import {
  elapsed,
  formatLocation,
  type Fleet,
  type Hardware,
  type Settings,
  type TaskType,
} from "./model"
import { fleetText } from "./text"

type Props = { fleet: Fleet; language: Language; unit: Unit }
const tasks: TaskType[] = ["rack_inspection", "gate_verification", "aisle_patrol"]
const limits = {
  initial_pct: [0, 100, "%"],
  reserve_pct: [0, 95, "%"],
  endurance_min: [1, 240, "min"],
  charge_min: [1, 1440, "min"],
  speed_m_s: [0.05, 20, "m/s"],
  climb_m_s: [0.05, 10, "m/s"],
  energy_wh: [1, 5000, "Wh"],
  price_usd: [0, 10000000, "USD"],
} as const

function activityLabel(
  t: (typeof fleetText)["es"],
  state: Fleet["rows"][number]["frame"]["state"],
  activity: string | undefined,
  enabled: boolean,
) {
  if (!enabled) return t.disabled
  if (state === "FLYING" && activity && activity in t) return t[activity as keyof typeof t]
  return t[state]
}

function Published({
  model: m,
  language,
  unit,
}: {
  model: Hardware
  language: Language
  unit: Unit
}) {
  const t = fleetText[language]
  const weight =
    m.mass_kg && (unit === "ft" ? (m.mass_kg / 0.45359237).toFixed(2) + " lb" : m.mass_kg + " kg")
  const data = [
    m.camera_mp && m.camera_mp + " MP",
    m.processor,
    weight,
    m.published_wh && m.published_wh + " Wh",
  ].filter(Boolean)
  return (
    <details className="published">
      <summary>
        {t.hardware} · {m.maker}
      </summary>
      <p>{data.join(" · ")}</p>
      {m.dimensions_m && (
        <p>
          {m.dimensions_m.map((d) => display(d, unit)).join(" × ")} {unit}
        </p>
      )}
      {m.published_flight_min && (
        <p>
          {t.flight} {m.published_flight_min} min {t.max}{" "}
          {m.published_charge_min && " · " + t.recharge + " " + m.published_charge_min + " min"}
        </p>
      )}
      <p>{t[m.id]}</p>
      <a href={m.source} target="_blank" rel="noreferrer">
        {t.sheet} <ExternalLink size={12} />
      </a>
      <a href={m.inventory_source} target="_blank" rel="noreferrer">
        {t.use} <ExternalLink size={12} />
      </a>
    </details>
  )
}
function Editor({
  fleet: f,
  unit,
  language,
  gates,
  openHealth,
}: Props & { gates: number; openHealth: () => void }) {
  const t = fleetText[language]
  const { setup, model, result, id } = f.rows[f.selected]
  const p = setup.profile
  const power = (p.energy_wh * 60) / p.endurance_min
  const health = result?.health
  function field(key: keyof typeof limits) {
    const [lo, hi, label] = limits[key]
    const speed = label === "m/s"
    const val = key === "initial_pct" ? setup.initial_pct : p[key]
    const convert = (v: number) => (speed ? fromMetric(v, unit) : v)
    // Inward rounding keeps the displayed speed within the API's accepted interval.
    const min = Math.ceil(convert(lo) * 1e6) / 1e6,
      max = Math.floor(convert(hi) * 1e6) / 1e6
    const shown = val === null ? "" : speed ? Math.min(max, Math.max(min, display(val, unit))) : val
    return (
      <label className="stockField" key={key}>
        {t[key]}
        <span className="fleetInput">
          <input
            type="number"
            required={key !== "price_usd"}
            min={min}
            max={max}
            step="any"
            defaultValue={shown}
            placeholder="—"
            aria-label={t[key]}
            onChange={(e) => {
              const el = e.currentTarget
              if (!el.validity.valid) return
              if (key === "initial_pct") f.edit({ initial_pct: el.valueAsNumber })
              else {
                const n =
                  el.value === ""
                    ? null
                    : speed
                      ? toMetric(el.valueAsNumber, unit)
                      : el.valueAsNumber
                f.edit({ profile: { ...p, [key]: n } })
              }
            }}
          />
          {speed ? unit + "/s" : label}
        </span>
      </label>
    )
  }
  return (
    <div className="fleetEditor">
      {result?.reason && <p className="flightWarning">{t[result.reason]}</p>}
      {setup.task === "gate_verification" && gates === 0 && !result?.reason && (
        <p className="flightWarning">{t.no_gates}</p>
      )}
      {result && (
        <div className="totals">
          <h3>
            {t.totals} · {id}
          </h3>
          <dl>
            {[
              [t.flight, elapsed(result.flight_s)],
              [t.wait, elapsed(result.wait_s)],
              [t.recharge, elapsed(result.charge_s)],
              [t.energy, Number(result.consumed_wh.toFixed(2)) + " Wh"],
              [t.stops, result.stops + " / " + result.assigned],
              [t.task, t[result.task]],
            ].map(([k, v]) => (
              <div key={k}>
                <dt>{k}</dt>
                <dd>{v}</dd>
              </div>
            ))}
          </dl>
        </div>
      )}
      <label className="stockField">
        {t.profile} · {id}
        <select
          value={model.id}
          aria-label={t.profile}
          onChange={(e) => {
            const next = f.models.find((m) => m.id === e.target.value)!
            f.edit({ model_id: next.id, profile: next.defaults })
          }}
        >
          {f.models.map((m) => (
            <option key={m.id} value={m.id}>
              {m.maker} · {m.model}
            </option>
          ))}
        </select>
      </label>
      <label className="stockField">
        {t.task}
        <select
          value={setup.task}
          aria-label={t.task}
          onChange={(e) => f.edit({ task: e.target.value as TaskType })}
        >
          {tasks.map((task) => (
            <option key={task} value={task}>
              {t[task]}
            </option>
          ))}
        </select>
      </label>
      <label className="includeUnit">
        <input
          type="checkbox"
          checked={setup.enabled}
          onChange={(e) => f.edit({ enabled: e.target.checked })}
        />
        {t.enabled}
      </label>
      <button type="button" className="secondary healthTrigger" onClick={openHealth}>
        <Wrench size={15} />
        <span>{t.healthButton}</span>
        {health && (
          <strong className={"healthBadge " + health.status}>
            {health.overall_pct.toFixed(0)}%
          </strong>
        )}
      </button>
      <Published model={model} language={language} unit={unit} />
      <div>
        <h3>{t.settings}</h3>
        <p>{t.estimates}</p>
      </div>
      <div className="fleetGrid" key={id + model.id + unit}>
        {(Object.keys(limits) as (keyof typeof limits)[]).map(field)}
      </div>
      <p>
        {t.power} · <b>{Number(power.toFixed(2))} W</b>
      </p>
      <label className="stockField">
        {t.tier}
        <select
          aria-label={t.tier}
          value={p.scenario_tier ?? ""}
          onChange={(e) =>
            f.edit({
              profile: {
                ...p,
                scenario_tier: (e.target.value || null) as Settings["scenario_tier"],
              },
            })
          }
        >
          <option value="">{t.unspecified}</option>
          {(["budget", "mid", "advanced"] as const).map((k) => (
            <option value={k} key={k}>
              {t[k]}
            </option>
          ))}
        </select>
      </label>
    </div>
  )
}
export function FleetPanel({
  fleet: f,
  language,
  unit,
  pending,
  close,
  ports,
  gates,
  levels,
}: Props & {
  pending: boolean
  close: () => void
  ports: number
  gates: number
  levels: number
}) {
  const t = fleetText[language]
  const [showHealth, setShowHealth] = useState(false)
  return (
    <>
      <form
        className="sidebar fleetPane"
        onSubmit={async (e) => {
          e.preventDefault()
          if (await f.run()) close()
        }}
      >
      <div className="settingsTitle">
        <Drone size={20} />
        <h2>{t.cycle}</h2>
        {f.rows[f.selected]?.result && (
          <button
            type="button"
            className="icon"
            title={t.reset}
            aria-label={t.reset}
            onClick={f.clear}
          >
            <RotateCcw />
          </button>
        )}
      </div>
      <div className="scroll">
        <div className="fleetBody">
          {f.error && (
            <p className="flightWarning" role="alert">
              {t.error}{" "}
              <button type="button" onClick={() => (f.models.length ? f.run() : f.load())}>
                {t.retry}
              </button>
            </p>
          )}
          {pending && <p className="flightWarning">{t.pending}</p>}
          {f.models.length === 0 ? (
            f.busy && <p>{t.loading}</p>
          ) : !f.rows.length ? (
            <p>{t.empty}</p>
          ) : (
            <>
              <p>{ports ? t.description : t.no_station}</p>
              <div className="field">
                <span>{t.level1Policy}</span>
                <div className="seg">
                  <button
                    type="button"
                    data-fleet-l1="omit"
                    disabled={levels <= 1 || f.busy}
                    aria-pressed={!f.includeLevel1}
                    onClick={() => f.setIncludeLevel1(false)}
                  >
                    {t.omitLevel1}
                  </button>
                  <button
                    type="button"
                    data-fleet-l1="authorize"
                    disabled={f.busy}
                    aria-pressed={f.includeLevel1}
                    onClick={() => f.setIncludeLevel1(true)}
                  >
                    {t.authorizeLevel1}
                  </button>
                </div>
                <small className="bayNote">
                  {levels <= 1
                    ? t.singleLevelNote
                    : f.includeLevel1
                      ? t.level1AuthorizedNote
                      : t.level1OmittedNote}
                </small>
              </div>
              <div className="droneList">
                {f.rows.map(({ id, setup, model, station, frame }, i) => {
                  const loc = formatLocation(frame.location, language)
                  const status = activityLabel(t, frame.state, frame.activity, setup.enabled)
                  return (
                    <button
                      key={id}
                      type="button"
                      data-unit={id}
                      aria-pressed={i === f.selected}
                      onClick={() => f.select(i)}
                    >
                      <b>{id}</b>
                      <span>
                        {model.model}
                        <small>
                          {t[setup.task]}
                          {" · "}
                          {status}
                          {loc && loc !== station ? " · " + loc : station ? " · " + station : ""}
                        </small>
                      </span>
                      <span className="batteryReadout">
                        {Math.round(frame.pct)}%
                        <meter
                          min="0"
                          max="100"
                          low={setup.profile.reserve_pct}
                          optimum={100}
                          value={frame.pct}
                        />
                      </span>
                    </button>
                  )
                })}
              </div>
              <fieldset disabled={f.busy}>
                <Editor
                  fleet={f}
                  unit={unit}
                  language={language}
                  gates={gates}
                  openHealth={() => setShowHealth(true)}
                />
              </fieldset>
            </>
          )}
        </div>
      </div>
      <div className="apply">
        <button
          className="primary"
          disabled={f.busy || !ports || !f.rows.some((r) => r.setup.enabled)}
        >
          <Play size={16} fill="currentColor" />
          {t.simulate}
        </button>
      </div>
    </form>
    {showHealth && <HealthModal fleet={f} language={language} onClose={() => setShowHealth(false)} />}
    </>
  )
}
export function Status({ fleet: f, unit, language, ports }: Props & { ports: number }) {
  const row = f.rows[f.selected]
  if (!row) return null
  const t = fleetText[language]
  const { id, frame, setup } = row
  const loc = formatLocation(frame.location, language)
  const label = activityLabel(t, frame.state, frame.activity, setup.enabled)
  return (
    <div className="flightStatus">
      <Drone size={18} />
      <b>{id}</b>
      <strong>{setup.enabled ? t[frame.state] : t.disabled}</strong>
      {setup.enabled && frame.state === "FLYING" && label !== t.FLYING && (
        <span className="taskActivity">{label}</span>
      )}
      {frame.level && (
        <span
          className="flightLevel"
          style={{ background: levelPalette(frame.level).accent }}
        >
          {(language === "es" ? "N" : "L") + frame.level}
        </span>
      )}
      {loc && <code className="taskLoc">{loc}</code>}
      <span>{Math.round(frame.pct)}%</span>
      {frame.power_w !== undefined && frame.power_w > 0 && (
        <span className="elecInline">
          {Math.round(frame.power_w)} W · {(frame.voltage_v ?? 0).toFixed(1)} V ·{" "}
          {(frame.temp_c ?? 22).toFixed(0)} °C
        </span>
      )}
      {frame.position && (
        <span>
          {t.altitude} {display(frame.position[2], unit)} {unit}
        </span>
      )}
      <span>
        <BatteryCharging size={16} />
        {f.rows.filter((r) => r.frame.state === "CHARGING").length}/{ports} {t.ports}
      </span>
    </div>
  )
}
