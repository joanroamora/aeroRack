import type { Unit, Language } from "../model"
import { display, fromMetric } from "../model"
import { stockText, type Layer, type Stock } from "./model"
import { Package, TriangleAlert, Check } from "lucide-react"

// EAN-13 left-hand digit encodings. Right digits are their complements.
const odd = [
  "0001101",
  "0011001",
  "0010011",
  "0111101",
  "0100011",
  "0110001",
  "0101111",
  "0111011",
  "0110111",
  "0001011",
]
const parity = [
  "LLLLLL",
  "LLGLGG",
  "LLGGLG",
  "LLGGGL",
  "LGLLGG",
  "LGGLLG",
  "LGGGLL",
  "LGLGLG",
  "LGLGGL",
  "LGGLGL",
]
const flip = (s: string) => Array.from(s, (d) => (d === "1" ? "0" : "1")).join("")
export function eanBits(value: string) {
  const digits = Array.from(value, Number)
  const pattern = parity[digits[0]]
  const left = digits
    .slice(1, 7)
    .map((d, i) => (pattern[i] === "L" ? odd[d] : flip(odd[d]).split("").reverse().join("")))
    .join("")
  const right = digits
    .slice(7)
    .map((d) => flip(odd[d]))
    .join("")
  return "101" + left + "01010" + right + "101"
}
export function Label({ value }: { value: string }) {
  const bits = eanBits(value)
  return (
    <div className="barcode">
      <svg aria-hidden="true" viewBox="0 0 115 23" shapeRendering="crispEdges">
        {Array.from(
          bits,
          (d, i) =>
            d === "1" && (
              <rect
                key={i}
                x={i + 11}
                width="1"
                height={i < 3 || i >= 92 || (i >= 45 && i < 50) ? 23 : 21}
                fill="#11233b"
              />
            ),
        )}
      </svg>
      <code>{value}</code>
    </div>
  )
}

export function Details({
  stock,
  id,
  language,
  unit,
  layer,
}: {
  stock: Stock
  id: string
  language: Language
  unit: Unit
  layer: Layer
}) {
  const s = stockText[language],
    item = stock[layer].slots[id],
    sku = item && stock.catalog[item.sku]
  const diff = stock.differences[id]
  const volume = sku && fromMetric(sku.width * sku.depth * sku.height * item.packs, unit, 3)
  return (
    <div className="stockDetails">
      <div className={"diffBadge " + (diff ? "warn" : "")}>
        {diff ? <TriangleAlert size={14} /> : <Check size={14} />}
        {diff ? s[diff] : s.match}
      </div>
      {(["physical", "wms"] as const).map((k) => {
        const row = stock[k].slots[id]
        return (
          <div className={"record " + (k === layer ? "active" : "")} key={k}>
            <strong>{s[k]}</strong>
            <span>
              {row ? (
                <>
                  {row.id} · {row.sku}
                  <br />
                  {row.packs} {s[stock.catalog[row.sku].packaging].toLowerCase()} ·{" "}
                  {row.packs * stock.catalog[row.sku].units_per_pack} {s.units.toLowerCase()}
                </>
              ) : (
                s.empty
              )}
            </span>
          </div>
        )
      })}
      {item ? (
        <>
          <div className="productTitle">
            <Package size={17} />
            {sku[language]}
          </div>
          <p>
            {sku.id} · {sku.units_per_pack} {s.unitsPerPack}
          </p>
          <dl>
            <dt>{s.dims}</dt>
            <dd>
              {[sku.width, sku.depth, sku.height].map((n) => display(n, unit)).join(" × ")} {unit}
            </dd>
            <dt>{s.volume}</dt>
            <dd>
              {Number(volume.toPrecision(5))} {unit}³
            </dd>
          </dl>
          <div className="stockLabel">
            <span>
              {s.label} · {item.id}
            </span>
            <Label value={item.barcode} />
          </div>
        </>
      ) : (
        <p>
          {s[layer]} · {s.noItem}
        </p>
      )}
    </div>
  )
}
