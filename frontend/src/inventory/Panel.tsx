import { useState } from "react"
import {
  Boxes,
  Dices,
  Shuffle,
  ArrowDownToLine,
  ArrowUpFromLine,
  ArrowRightLeft,
  PackagePlus,
  ChevronRight,
  Clock3,
  TriangleAlert,
} from "lucide-react"
import type { Language, Plan } from "../model"
import {
  stockText,
  type Stock,
  type Layer,
  type Command,
  type Action,
  type Scenario,
} from "./model"
import Operations from "./Operations"

type Props = {
  plan: Plan
  stock?: Stock
  language: Language
  busy: boolean
  pending: boolean
  layer: Layer
  setLayer: (v: Layer) => void
  selection: string
  choose: (s: string) => void
  run: (scenario: Scenario, commands: Command[]) => Promise<boolean>
  error: string
}

export default function Panel({
  plan,
  stock,
  language,
  busy,
  pending,
  layer,
  setLayer,
  selection,
  choose,
  run,
  error,
}: Props) {
  const [edit, setEdit] = useState(false)
  const [action, act] = useState<Action>()
  const [limit, more] = useState(8)
  const s = stockText[language]
  const [seed, setSeed] = useState(String(stock?.scenario.seed ?? 2026))
  const [occupancy, fill] = useState(stock?.scenario.occupancy ?? 75)
  const [discrepancies, invert] = useState(
    String(stock?.scenario.discrepancies ?? Math.min(6, plan.positions)),
  )
  const diffs = Object.entries(stock?.differences ?? {})
  const staged = Object.keys(stock?.[layer].slots ?? {}).filter((id) => id.startsWith("IN"))
  const occupied = Object.keys(stock?.[layer].slots ?? {}).length - staged.length
  const percent = Math.round((occupied * 1000) / plan.positions) / 10
  async function populate(empty = false) {
    if (busy || pending || (stock && !confirm(s.replace))) return
    const scenario = {
      seed: Number(seed),
      occupancy: empty ? 0 : occupancy,
      discrepancies: empty ? 0 : Number(discrepancies),
    }
    if (await run(scenario, [])) {
      setEdit(false)
      act(undefined)
      more(8)
      fill(scenario.occupancy)
      invert(String(scenario.discrepancies))
    }
  }
  return (
    <aside className="sidebar inventoryPane">
      <div className="settingsTitle">
        <Boxes size={19} />
        <h2>{s.inventory}</h2>
        {stock && !edit && !action && (
          <button
            className="changeSeed"
            onClick={() => {
              setEdit(true)
              setSeed(String(stock.scenario.seed))
              fill(stock.scenario.occupancy)
              invert(String(stock.scenario.discrepancies))
            }}
            disabled={busy}
          >
            <Shuffle size={14} />
            Randomize
          </button>
        )}
      </div>
      <div className="scroll">
        {error && (
          <div className="stockError" role="alert">
            {error}
          </div>
        )}
        {!stock || edit ? (
          <form
            className="stockForm"
            onSubmit={(e) => {
              e.preventDefault()
              void populate()
            }}
          >
            <h3>Randomize</h3>
            <p>{s.emptyState}</p>
            <label className="stockField" htmlFor="seed">
              {s.seed}
            </label>
            <div className="seedRow">
              <input
                id="seed"
                type="number"
                min="0"
                max="2147483647"
                required
                value={seed}
                onChange={(e) => setSeed(e.target.value)}
              />
              <button
                type="button"
                aria-label={s.shuffle}
                title={s.shuffle}
                onClick={() => setSeed(String(Math.floor(Math.random() * 2147483648)))}
              >
                <Dices size={18} />
              </button>
            </div>
            <label className="stockField">
              <span>
                {s.occupancy}
                <b>{occupancy}%</b>
              </span>
              <input
                type="range"
                aria-label={s.occupancy}
                value={occupancy}
                min="0"
                max="100"
                onChange={(e) => fill(Number(e.target.value))}
              />
            </label>
            <p>
              {Math.round((plan.positions * occupancy) / 100)} / {plan.positions}{" "}
              {s.occupied.toLowerCase()}
            </p>
            <label className="stockField">
              {s.induced}
              <input
                required
                type="number"
                min="0"
                max={plan.positions}
                value={discrepancies}
                onChange={(e) => invert(e.target.value)}
              />
            </label>
            <p>{s.seedInfo}</p>
            {pending && <p className="conflict">{s.pending}</p>}
            <button type="submit" className="primary" disabled={busy || pending}>
              <Shuffle size={17} />
              Randomize
            </button>
            <button
              type="button"
              className="secondary"
              disabled={
                busy ||
                pending ||
                !seed ||
                !Number.isInteger(Number(seed)) ||
                Number(seed) < 0 ||
                Number(seed) > 2147483647
              }
              onClick={() => void populate(true)}
            >
              {s.clear}
            </button>
            {stock && (
              <button type="button" className="cancel" onClick={() => setEdit(false)}>
                {s.cancel}
              </button>
            )}
          </form>
        ) : action ? (
          <Operations
            action={action}
            plan={plan}
            stock={stock}
            language={language}
            selection={selection}
            busy={busy}
            back={() => act(undefined)}
            submit={async (cmd) => {
              if (await run(stock.scenario, [...stock.commands, cmd])) act(undefined)
            }}
          />
        ) : (
          <div className="stockBody">
            <section className="stockSummary">
              <div className="seg">
                {(["physical", "wms"] as const).map((k) => (
                  <button key={k} aria-pressed={k === layer} onClick={() => setLayer(k)}>
                    {s[k]}
                  </button>
                ))}
              </div>
              <div className="stockRate">
                <b>{percent}%</b>
                <span>
                  {s.seed} {stock.scenario.seed}
                </span>
              </div>
              <div className="stockProgress">
                <div style={{ width: percent + "%" }} />
              </div>
              <div className="stockCounts">
                <span>
                  <b>{occupied}</b> {s.occupied}
                </span>
                <span>
                  <b>{plan.positions - occupied}</b> {s.free}
                </span>
              </div>
              <p>
                {s.staged} · {staged.length}
              </p>
              {staged.map((id) => (
                <button key={id} className="staged" onClick={() => choose(id)}>
                  {id} · {stock[layer].slots[id].id}
                  <ChevronRight size={14} />
                </button>
              ))}
            </section>
            <section>
              <h3>{s.operations}</h3>
              <div className="commands">
                {(
                  [
                    { id: "receive", icon: ArrowDownToLine },
                    { id: "putaway", icon: PackagePlus },
                    { id: "transfer", icon: ArrowRightLeft },
                    { id: "dispatch", icon: ArrowUpFromLine },
                  ] as const
                ).map(({ id, icon: Icon }) => (
                  <button
                    key={id}
                    disabled={busy}
                    onClick={() => {
                      setLayer("physical")
                      act(id)
                    }}
                  >
                    <Icon size={15} />
                    {s[id]}
                  </button>
                ))}
              </div>
            </section>
            <section className="diffList">
              <h3>
                <TriangleAlert size={15} />
                {s.differences}
                <b>{diffs.length}</b>
              </h3>
              <p>{diffs.length ? s.diagnostic : s.noDifferences}</p>
              {diffs.slice(0, limit).map(([id, kind]) => (
                <button key={id} aria-pressed={selection === id} onClick={() => choose(id)}>
                  <code>{id}</code>
                  <span>{s[kind]}</span>
                  <ChevronRight size={13} />
                </button>
              ))}
              {limit < diffs.length && (
                <button className="more" onClick={() => more(limit + 25)}>
                  {s.showMore}
                </button>
              )}
            </section>
            <section className="stockLog">
              <h3>
                <Clock3 size={15} />
                {s.history}
                <b>{stock.events.length}</b>
              </h3>
              {!stock.events.length ? (
                <p>{s.emptyLog}</p>
              ) : (
                stock.events
                  .slice()
                  .reverse()
                  .map((e) => (
                    <div className="logRow" key={e.sequence}>
                      <div>
                        <b>{s[e.action]}</b>
                        <span title={s.sim}>+{e.time_s / 60} min sim.</span>
                      </div>
                      <code>
                        {e.source || e.item.id} → {e.destination}
                      </code>
                      <p>
                        {e.item.id} · {e.post_wms ? s.posted : s.physical}
                      </p>
                    </div>
                  ))
              )}
            </section>
          </div>
        )}
      </div>
    </aside>
  )
}
