import { useState, useEffect, useMemo } from "react"
import { ArrowLeft, ArrowRight } from "lucide-react"
import type { Plan, Language } from "../model"
import { stockText, type Action, type Command, type Stock, type StockCopy } from "./model"

function LocationSelect({
  label,
  ids,
  value,
  set,
  stock,
}: {
  label: string
  ids: string[]
  value: string
  set: (s: string) => void
  stock: Stock
}) {
  const text = (id: string) =>
    stock.physical.slots[id] ? id + " · " + stock.physical.slots[id].id : id
  return (
    <label className="stockField">
      {label}
      {ids.length > 500 ? (
        <>
          <input
            list={"positions-" + label}
            value={value}
            onChange={(e) => set(e.target.value)}
            required
          />
          <datalist id={"positions-" + label}>
            {ids
              .filter((id) => id.includes(value.toUpperCase()))
              .slice(0, 50)
              .map((id) => (
                <option value={id} key={id}>
                  {text(id)}
                </option>
              ))}
          </datalist>
        </>
      ) : (
        <select aria-label={label} value={value} onChange={(e) => set(e.target.value)}>
          {ids.map((id) => (
            <option key={id} value={id}>
              {text(id)}
            </option>
          ))}
        </select>
      )}
    </label>
  )
}

type Props = {
  plan: Plan
  stock: Stock
  language: Language
  action: Action
  selection: string
  back: () => void
  submit: (cmd: Command) => void
  busy: boolean
}
export default function Operations({
  plan,
  stock,
  language,
  action,
  selection,
  back,
  submit,
  busy,
}: Props) {
  const s = stockText[language]
  const receive = action === "receive",
    dispatch = action === "dispatch",
    put = action === "putaway"
  const [sku, setSku] = useState(Object.keys(stock.catalog)[0])
  const [packs, setPacks] = useState("1")
  const [post, approve] = useState(false)
  const product = stock.catalog[sku]
  const { sources, targets, reason } = useMemo(() => {
    const ids = plan.racks.flatMap((r) => r.levels.flatMap((l) => l.locations.map((a) => a.id)))
    const ins = plan.gates.filter((g) => g.role === "receiving").map((g) => g.id)
    const outs = plan.gates.filter((g) => g.role === "dispatch").map((g) => g.id)
    const occupied = (id: string) => Boolean(stock.physical.slots[id])
    const sources = receive ? [] : (put ? ins : ids).filter(occupied)
    const targets = dispatch ? outs : (receive ? ins : ids).filter((id) => !occupied(id))
    let reason: keyof StockCopy | undefined
    if (stock.commands.length >= 1000) reason = "maxEvents"
    else if (receive && !ins.length) reason = "noReceipt"
    else if (dispatch && !outs.length) reason = "noDispatch"
    else if (!receive && !sources.length) reason = put ? "noPutaway" : "noSource"
    else if (!targets.length) reason = receive ? "gatesBusy" : "full"
    return { sources, targets, reason }
  }, [plan, stock, receive, dispatch, put])
  const [source, from] = useState(sources[0] ?? "")
  const [destination, to] = useState(targets[0] ?? "")
  useEffect(() => {
    if (sources.includes(selection)) from(selection)
    if (targets.includes(selection)) to(selection)
  }, [selection, sources, targets])
  const current = stock.physical.slots[source]
  const conflict =
    post &&
    (!receive && current && stock.wms.slots[source]?.id !== current.id
      ? s.wms_source
      : stock.wms.slots[destination]
        ? s.wms_occupied
        : "")
  return (
    <form
      className="stockForm"
      onSubmit={(e) => {
        e.preventDefault()
        if (reason || conflict || busy) return
        submit({
          action,
          source,
          destination,
          post_wms: post,
          ...(receive ? { sku, packs: Number(packs) } : {}),
        })
      }}
    >
      <button className="back" type="button" onClick={back}>
        <ArrowLeft size={15} />
        {s.goBack}
      </button>
      <h3>{s[action]}</h3>
      {reason ? (
        <p role="status">{s[reason]}</p>
      ) : (
        <>
          {!receive && (
            <LocationSelect label={s.from} ids={sources} value={source} set={from} stock={stock} />
          )}
          {current && (
            <p className="currentItem">
              {stock.catalog[current.sku][language]} · {current.packs}{" "}
              {s[stock.catalog[current.sku].packaging].toLowerCase()}
            </p>
          )}
          <LocationSelect label={s.to} ids={targets} value={destination} set={to} stock={stock} />
          {receive ? (
            <>
              <label className="stockField">
                SKU
                <select
                  aria-label="SKU"
                  value={sku}
                  onChange={(e) => {
                    setSku(e.target.value)
                    setPacks("1")
                  }}
                >
                  {Object.values(stock.catalog).map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.id} · {v[language]}
                    </option>
                  ))}
                </select>
              </label>
              <label className="stockField">
                {s[product.packaging]} · {s.maximum} {product.capacity}
                <input
                  aria-label={s.packages}
                  required
                  type="number"
                  min={1}
                  max={product.capacity}
                  value={packs}
                  onChange={(e) => setPacks(e.target.value)}
                />
              </label>
              <p>
                {product.units_per_pack} {s.unitsPerPack} · {Number(packs) * product.units_per_pack}{" "}
                {s.units.toLowerCase()}
              </p>
            </>
          ) : (
            <p>{dispatch ? s.pickSource : s.pick}</p>
          )}
          <label className="approval">
            <input type="checkbox" checked={post} onChange={(e) => approve(e.target.checked)} />
            {s.approve}
          </label>
          {!post && <p>{s.onlyPhysical}</p>}
          {conflict && (
            <p className="conflict" role="alert">
              {conflict}
            </p>
          )}
          <button
            type="submit"
            className="primary"
            disabled={
              busy ||
              !!conflict ||
              (!receive && !sources.includes(source)) ||
              !targets.includes(destination)
            }
          >
            {s.confirm}
            <ArrowRight size={16} />
          </button>
        </>
      )}
    </form>
  )
}
