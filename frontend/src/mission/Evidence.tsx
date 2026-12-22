import { ScanLine } from "lucide-react"
import { Label, eanBits } from "../inventory/Details"
import type { Item } from "../inventory/model"
import { fromMetric, type Language, type Unit } from "../model"
import { elapsed } from "../fleet/model"
import type { Observation } from "./model"
import { copy } from "./text"
import { Level } from "./Level"

export function describe(item: Item | null, empty: string) {
  return item ? item.id + " · " + item.sku + " × " + item.packs : empty
}

export function Evidence({
  row,
  language,
  unit,
}: {
  row?: Observation
  language: Language
  unit: Unit
}) {
  const t = copy(language)
  if (!row)
    return (
      <div className="cameraEmpty">
        <ScanLine />
        {t.noImage}
      </div>
    )
  const { observed, expected, evidence: e, finding } = row
  const bin = e.scene === "bin",
    occluded = e.scene === "occluded"
  const n = observed ? Math.min(12, observed.packs) : 0
  return (
    <section className="capture">
      <div className="captureTitle">
        <ScanLine size={16} />
        {t.recentCapture}
        <small>{row.drone}</small>
      </div>
      <div className="camera">
        <svg viewBox="0 0 240 105" shapeRendering="crispEdges" aria-label={t.evidence} role="img">
          <path fill="#38475d" d="M0 0h240v105H0z" />
          <path fill="#253449" d="M26 6h188v84H26z" />
          {[10, 32, 54, 76].map((y) => (
            <rect key={y} x="26" y={y} width="188" height="2" fill="#3b5066" />
          ))}
          {[13, 214].map((x) => (
            <g key={x}>
              <rect x={x} width="13" height="105" fill="#4d82ba" />
              <rect x={x + 2} width="3" height="105" fill="#8bb8e3" />
              {Array.from({ length: 8 }, (_, i) => (
                <rect key={i} x={x + 7} y={i * 13 + 3} width="3" height="5" fill="#1f334b" />
              ))}
            </g>
          ))}
          <rect x="11" y="90" width="218" height="12" fill="#e77e32" />
          <rect x="11" y="90" width="218" height="3" fill="#ffba62" />
          {observed && (
            <g>
              <rect x="38" y="81" width="164" height="9" fill="#aa7648" />
              <path fill="#593b25" d="M56 85h53v5H56zM129 85h53v5h-53z" />
              {Array.from({ length: n }, (_, i) => (
                <g
                  key={i}
                  transform={
                    "translate(" + (44 + (i % 4) * 38) + " " + (57 - Math.floor(i / 4) * 23) + ")"
                  }
                >
                  <rect width="36" height="22" fill={bin ? "#419f91" : "#d59b54"} />
                  <rect width="36" height="4" fill={bin ? "#82d6c6" : "#f4bc71"} />
                  <rect
                    x={bin ? 9 : 15}
                    width={bin ? 18 : 6}
                    height={bin ? 6 : 22}
                    fill={bin ? "#215b5b" : "#f1cb91"}
                  />
                  <rect x="23" y="10" width="10" height="7" fill="#faf7e7" />
                </g>
              ))}
              <rect x="82" y="55" width="76" height="28" fill="white" />
              {Array.from(
                eanBits(observed.barcode),
                (bit, i) =>
                  bit === "1" && (
                    <rect key={i} x={87 + i * 0.7} y="60" width=".7" height="18" fill="#121c28" />
                  ),
              )}
            </g>
          )}
          {occluded && <path fill="#637180" d="M0 0h240v105H0z" />}
          <path
            fill="none"
            stroke="#baf7d5"
            strokeWidth="2"
            d="M34 23V11h14M192 11h14v12M34 71v13h14M192 84h14V71"
          />
          <path stroke="#61ffbc" strokeWidth="1" d="M50 68H190" />
        </svg>
        <code>{row.location}</code>
        {occluded && <strong>{t.unreadable}</strong>}
      </div>
      <div className={"outcome " + (finding === "match" ? "ok" : "")}>
        <Level number={row.level} language={language} />
        {t[finding]} {row.elsewhere}
        {row.attempt > 1 && " · " + t.attempt + " " + row.attempt}
        <time>{elapsed(row.at_s)}</time>
      </div>
      <dl>
        <dt>{t.observed}</dt>
        <dd>{describe(observed, occluded ? t.unreadable : t.empty)}</dd>
        <dt>WMS</dt>
        <dd>{describe(expected, t.empty)}</dd>
      </dl>
      {observed && <Label value={observed.barcode} />}
      <p>
        {t.confidence} {Math.round(e.confidence * 100)}%
        {observed && e.volume_m3 !== null && (
          <>
            {" "}
            · {t.volume} {Number(fromMetric(e.volume_m3, unit, 3).toPrecision(4))} {unit}³ ±
            {e.margin_pct}%
          </>
        )}
      </p>
    </section>
  )
}
