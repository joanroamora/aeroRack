import { useState, type ReactNode } from "react"
import {
  ArrowRight,
  ChevronDown,
  RotateCcw,
  Minus,
  Plus,
  SlidersHorizontal,
  Globe2,
  Warehouse,
  Columns3,
  Package,
  DoorOpen,
  ArrowDownUp,
  ArrowLeftRight,
} from "lucide-react"
import {
  display,
  lengths,
  preferredUnits,
  toMetric,
  type Config,
  type Numeric,
  type Copy,
  type Profile,
  type Unit,
} from "./model"

type Props = {
  config: Config
  update: (c: Config) => void
  unit: Unit
  units: (u: Unit) => void
  region: Profile
  country: (p: Profile) => void
  t: Copy
  reset: () => void
  apply: () => void
  busy: boolean
  pending: boolean
}
function Group({
  icon,
  title,
  children,
  open = false,
}: {
  icon: ReactNode
  title: string
  children: ReactNode
  open?: boolean
}) {
  const [expanded, toggle] = useState(open)
  return (
    <section className="section">
      <button
        type="button"
        className="sectionToggle"
        aria-expanded={expanded}
        onClick={(e) => {
          const section = e.currentTarget.parentElement
          if (!expanded) requestAnimationFrame(() => section?.scrollIntoView({ block: "nearest" }))
          toggle(!expanded)
        }}
      >
        {icon}
        {title}
        <ChevronDown size={16} />
      </button>
      <div className="fields" hidden={!expanded}>
        {children}
      </div>
    </section>
  )
}
function Value({
  value,
  unit,
  onChange,
  label,
  id,
}: {
  value: number
  unit?: Unit
  onChange: (v: number) => void
  label: string
  id: string
}) {
  const [raw, edit] = useState<string | null>(null)
  const shown = unit ? display(value, unit) : value
  return (
    <input
      id={id}
      aria-label={label}
      type="number"
      step={unit ? "any" : 1}
      value={raw ?? (Number.isFinite(shown) ? shown : "")}
      onChange={(e) => {
        edit(e.target.value)
        const n = e.target.valueAsNumber
        onChange(unit === "ft" ? Number(toMetric(n, unit).toFixed(3)) : n)
      }}
      onBlur={() => edit(null)}
    />
  )
}
export default function Settings({
  config: c,
  update,
  unit,
  units,
  region,
  country,
  t,
  reset,
  apply,
  busy,
  pending,
}: Props) {
  const field = (key: Numeric, min = 1) => {
    const metric = lengths.includes(key)
    const change = (n: number) => update({ ...c, [key]: n })
    const step = (delta: number) =>
      change(Math.max(min, (Number.isFinite(c[key]) ? c[key] : 0) + delta))
    return (
      <div key={key} className="field">
        <label htmlFor={key}>{t[key]}</label>
        <div className={metric ? "number" : "number count"}>
          {!metric && (
            <button
              type="button"
              disabled={c[key] <= min}
              onClick={() => step(-1)}
              aria-label={t[key] + " −"}
            >
              <Minus />
            </button>
          )}
          <Value
            value={c[key]}
            unit={metric ? unit : undefined}
            label={t[key]}
            id={key}
            onChange={change}
          />
          {metric ? (
            <span>{unit}</span>
          ) : (
            <button type="button" onClick={() => step(1)} aria-label={t[key] + " +"}>
              <Plus />
            </button>
          )}
        </div>
      </div>
    )
  }
  return (
    <form
      className="sidebar"
      noValidate
      onSubmit={(e) => {
        e.preventDefault()
        apply()
      }}
    >
      <div className="settingsTitle">
        <SlidersHorizontal size={18} />
        <h2>{t.config}</h2>
        <button className="icon" aria-label={t.reset} title={t.reset} type="button" onClick={reset}>
          <RotateCcw size={16} />
        </button>
      </div>
      <div className="scroll">
        <Group icon={<Warehouse />} title={t.dimensions} open>
          <div className="triple">
            {field("width")}
            {field("depth")}
            {field("height")}
          </div>
        </Group>
        <Group icon={<Columns3 />} title={t.layout} open>
          <div className="pair">
            {field("racks")}
            {field("aisles")}
          </div>
          <div className="pair">
            {field("levels")}
            {field("bays")}
          </div>
          <small className="bayNote">
            {c.bays * 2} slots / {t.level.toLowerCase()} · {t.bayHint}
          </small>
          <div className="pair">
            {field("aisle_width")}
            {field("rack_gap")}
          </div>
          <div className="field">
            <span>{t.orientation}</span>
            <div className="seg">
              {(["vertical", "horizontal"] as const).map((o) => (
                <button
                  key={o}
                  type="button"
                  aria-pressed={c.orientation === o}
                  onClick={() => update({ ...c, orientation: o })}
                >
                  {o === "horizontal" ? <ArrowLeftRight /> : <ArrowDownUp />}
                  {t[o]}
                </button>
              ))}
            </div>
          </div>
        </Group>
        <Group icon={<Package />} title={t.pallets}>
          <div className="pair">
            {field("pallet_width")}
            {field("pallet_depth")}
          </div>
          <div className="pair">
            {field("level_pitch")}
            {field("slot_gap")}
          </div>
        </Group>
        <Group icon={<DoorOpen />} title={t.services}>
          <div className="pair">
            {field("receiving", 0)}
            {field("dispatch", 0)}
          </div>
          <div className="pair">
            {field("chargers", 0)}
            {field("capacity")}
          </div>
          {field("drones", 0)}
        </Group>
        <Group icon={<Globe2 />} title={t.region + " / " + t.units}>
          <div className="pair">
            <label className="field">
              {t.region}
              <select
                aria-label={t.region}
                value={region}
                onChange={(e) => {
                  const r = e.target.value as Profile
                  country(r)
                  units(preferredUnits[r])
                }}
              >
                <option value="CO">{t.country}</option>
                <option value="US">{t.usa}</option>
              </select>
            </label>
            <label className="field">
              {t.units}
              <select
                aria-label={t.units}
                value={unit}
                onChange={(e) => units(e.target.value as Unit)}
              >
                <option value="m">m</option>
                <option value="ft">ft</option>
              </select>
            </label>
          </div>
        </Group>
      </div>
      <div className="apply">
        {pending && <small>{t.pending}</small>}
        <button type="submit" className="primary" disabled={busy}>
          {busy ? t.generating : t.generate}
          <ArrowRight size={18} />
        </button>
      </div>
    </form>
  )
}
