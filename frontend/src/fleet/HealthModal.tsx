import { useEffect, useRef } from "react"
import { Activity, Cpu, Play, Thermometer, Wrench, X, Zap } from "lucide-react"
import type { Language } from "../model"
import { elapsed, type Fleet, type HardwareUsage } from "./model"
import { fleetText } from "./text"

type Preset = {
  id: "presetNew" | "presetMid" | "presetHeavy" | "presetCold"
  usage: HardwareUsage
}

const PRESETS: Preset[] = [
  {
    id: "presetNew",
    usage: { battery_cycles: 0, flight_hours: 0, propeller_hours: 0, sensor_hours: 0, ambient_c: 22 },
  },
  {
    id: "presetMid",
    usage: {
      battery_cycles: 160,
      flight_hours: 140,
      propeller_hours: 45,
      sensor_hours: 80,
      ambient_c: 22,
    },
  },
  {
    id: "presetHeavy",
    usage: {
      battery_cycles: 340,
      flight_hours: 360,
      propeller_hours: 88,
      sensor_hours: 420,
      ambient_c: 26,
    },
  },
  {
    id: "presetCold",
    usage: {
      battery_cycles: 120,
      flight_hours: 90,
      propeller_hours: 30,
      sensor_hours: 60,
      ambient_c: -5,
    },
  },
]

const USAGE_FIELDS: {
  key: keyof HardwareUsage
  min: number
  max: number
  step: number
  unit: string
}[] = [
  { key: "battery_cycles", min: 0, max: 2000, step: 1, unit: "" },
  { key: "flight_hours", min: 0, max: 10000, step: 1, unit: "h" },
  { key: "propeller_hours", min: 0, max: 2000, step: 1, unit: "h" },
  { key: "sensor_hours", min: 0, max: 10000, step: 1, unit: "h" },
  { key: "ambient_c", min: -10, max: 50, step: 1, unit: "°C" },
]

export function HealthModal({
  fleet: f,
  language,
  onClose,
}: {
  fleet: Fleet
  language: Language
  onClose: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const t = fleetText[language]
  const row = f.rows[f.selected]

  useEffect(() => {
    dialog.current?.showModal()
  }, [])

  if (!row) return null
  const { id, model, setup, result, frame } = row
  const health = result?.health
  const u = setup.usage

  function updateUsage(patch: Partial<HardwareUsage>) {
    f.edit({ usage: { ...u, ...patch } })
  }

  return (
    <dialog
      ref={dialog}
      className="healthModal"
      aria-label={t.healthTitle}
      onCancel={onClose}
    >
      <div className="healthHead">
        <Wrench size={19} />
        <div>
          <h2>
            {t.healthTitle} · {id}
          </h2>
          <p>
            {model.maker} {model.model} · {t.healthSubtitle}
          </p>
        </div>
        {health && (
          <span className={"healthBadge " + health.status}>
            {health.overall_pct.toFixed(1)}% · {t[health.status]}
          </span>
        )}
        <button type="button" className="icon" aria-label={t.closeHealth} onClick={onClose}>
          <X />
        </button>
      </div>

      <div className="healthBody">
        <section className="healthCard">
          <h3>
            <Cpu size={15} />
            {t.presets}
          </h3>
          <div className="presetRow">
            {PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                className="secondary"
                onClick={() => f.edit({ usage: { ...preset.usage } })}
              >
                {t[preset.id]}
              </button>
            ))}
          </div>
          <div className="usageGrid">
            {USAGE_FIELDS.map(({ key, min, max, step, unit }) => (
              <label key={key} className="stockField">
                {t[key]}
                <span className="fleetInput">
                  <input
                    type="number"
                    min={min}
                    max={max}
                    step={step}
                    value={u[key]}
                    aria-label={t[key]}
                    onChange={(e) => {
                      const val = e.currentTarget.valueAsNumber
                      if (!Number.isFinite(val)) return
                      const clamped = Math.min(max, Math.max(min, val))
                      updateUsage({ [key]: key === "battery_cycles" ? Math.round(clamped) : clamped })
                    }}
                  />
                  {unit}
                </span>
              </label>
            ))}
          </div>
          <div className="healthActions">
            <button
              type="button"
              className="primary"
              disabled={f.busy}
              onClick={async () => {
                await f.run()
              }}
            >
              <Play size={15} fill="currentColor" />
              {t.applyHealth}
            </button>
          </div>
        </section>

        {!health ? (
          <p className="healthNotice">{t.runToSeeHealth}</p>
        ) : (
          <>
            <p className={"healthRec " + health.status}>
              <Activity size={15} />
              {t[("rec_" + health.recommendation) as keyof typeof t]}
            </p>

            <section className="healthCard">
              <h3>
                <Zap size={15} />
                {t.liveElectrical}
              </h3>
              <dl className="elecGrid">
                <div>
                  <dt>{t.powerNow}</dt>
                  <dd>{(frame.power_w ?? 0).toFixed(1)} W</dd>
                </div>
                <div>
                  <dt>{t.voltageNow}</dt>
                  <dd>
                    {(frame.voltage_v ?? health.min_voltage_v).toFixed(2)} V ({health.cells}S)
                  </dd>
                </div>
                <div>
                  <dt>{t.currentNow}</dt>
                  <dd>{(frame.current_a ?? 0).toFixed(1)} A</dd>
                </div>
                <div>
                  <dt>{t.tempNow}</dt>
                  <dd>
                    <Thermometer size={13} /> {(frame.temp_c ?? health.ambient_c).toFixed(1)} °C
                    <small> (máx. {health.peak_temp_c.toFixed(1)} °C)</small>
                  </dd>
                </div>
                <div>
                  <dt>{t.sohLabel}</dt>
                  <dd>
                    {health.soh_pct.toFixed(1)}% ({health.effective_wh.toFixed(1)}/{health.nominal_wh}{" "}
                    Wh)
                  </dd>
                </div>
                <div>
                  <dt>{t.resistanceLabel}</dt>
                  <dd>{health.internal_resistance_mohm.toFixed(1)} mΩ</dd>
                </div>
                <div>
                  <dt>{t.autonomyImpact}</dt>
                  <dd>
                    {health.autonomy_impact_pct > 0 ? "+" : ""}
                    {health.autonomy_impact_pct.toFixed(1)}%
                  </dd>
                </div>
                <div>
                  <dt>{t.autonomyLeft}</dt>
                  <dd>{elapsed(frame.autonomy_s ?? 0)}</dd>
                </div>
              </dl>

              <div className="breakdownSplit">
                <div>
                  <h4>{t.powerProfile}</h4>
                  <div className="pillList">
                    <span>
                      {t.hover}: <b>{health.power_profile_w.hover} W</b>
                    </span>
                    <span>
                      {t.cruise}: <b>{health.power_profile_w.cruise} W</b>
                    </span>
                    <span>
                      {t.climb}: <b>{health.power_profile_w.climb} W</b>
                    </span>
                    <span>
                      {t.descent}: <b>{health.power_profile_w.descent} W</b>
                    </span>
                    <span>
                      +{t.sensors}: <b>{health.power_profile_w.sensor_extra} W</b>
                    </span>
                  </div>
                </div>
                <div>
                  <h4>{t.energyBreakdown}</h4>
                  <div className="pillList">
                    {(["cruise", "climb", "descent", "hover", "sensors"] as const).map((k) => (
                      <span key={k}>
                        {t[k]}: <b>{health.energy_breakdown_wh[k].toFixed(2)} Wh</b>
                      </span>
                    ))}
                    <span>
                      {t.gridEnergy}: <b>{health.grid_charged_wh.toFixed(2)} Wh</b>
                    </span>
                  </div>
                </div>
              </div>
            </section>

            <section className="healthCard">
              <h3>
                <Wrench size={15} />
                {t.componentsTitle}
              </h3>
              <div className="compGrid">
                {health.components.map((c) => {
                  const uLabel = c.unit === "cycles" ? t.cyclesUnit : t.hoursUnit
                  return (
                    <div key={c.id} className={"compItem " + c.status}>
                      <div className="compHead">
                        <b>{t[c.id]}</b>
                        <span className={"healthBadge " + c.status}>
                          {c.health_pct.toFixed(1)}% · {t[c.status]}
                        </span>
                      </div>
                      <div className="compBar">
                        <div style={{ width: Math.min(100, Math.max(0, c.health_pct)) + "%" }} />
                      </div>
                      <div className="compMeta">
                        <span>
                          {c.used} / {c.rated} {uLabel}
                        </span>
                        <span>
                          {t.cycleWear}: +{c.delta.toFixed(3)} {uLabel}
                        </span>
                        <span>
                          {t.remainingLife}: {c.remaining} {uLabel}
                        </span>
                      </div>
                    </div>
                  )
                })}
              </div>
            </section>
          </>
        )}
      </div>
    </dialog>
  )
}
