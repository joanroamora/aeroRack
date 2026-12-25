import { useEffect, useState, useRef } from "react"
import { Check, Download, X, FileChartColumn, RotateCcw } from "lucide-react"
import type { Common } from "./Panel"
import { Evidence, describe } from "./Evidence"
import { copy, errorText } from "./text"
import { elapsed } from "../fleet/model"
import { locales } from "../model"

function save(data: string, file: string, type: string) {
  const url = URL.createObjectURL(new Blob([data], { type }))
  const a = document.createElement("a")
  a.href = url
  a.download = file
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export function Report({ m, unit, language }: Common) {
  const t = copy(language),
    run = m.run!,
    r = run.result.report
  const [filter, filterBy] = useState(r.detected + r.unreadable > 0)
  const [page, go] = useState(0)
  const list = Array.from(m.latest.values()).filter((row) => !filter || row.finding !== "match")
  const eligible = [...m.latest.values()]
    .filter((o) => o.finding !== "match" && o.finding !== "unreadable")
    .map((o) => o.location)
  const [selected, select] = useState<string[]>([])
  const pending = [...m.latest.values()]
    .filter((o) => o.finding === "unreadable")
    .slice(0, 1000 - run.input.rechecks.length)
    .map((o) => o.location)
  const [detail, show] = useState(list[0]?.location)
  const row = m.latest.get(detail)
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    dialog.current?.showModal()
  }, [])
  const region = locales[language].tag
  const number = (n: number | null) =>
    n === null ? "—" : n.toLocaleString(region, { maximumFractionDigits: 2 })
  const pct = (n: number | null) => (n === null ? "—" : number(n * 100) + "%")
  const usd = (n: number | null) =>
    n === null
      ? "—"
      : n.toLocaleString(region, {
          style: "currency",
          currency: "USD",
          minimumFractionDigits: 2,
          maximumFractionDigits: 4,
        })
  function csv() {
    const data = run.result.observations.map((o) =>
      [
        o.seq,
        o.at_s,
        o.drone,
        o.location,
        o.level,
        o.bay ?? "",
        o.slot ?? "",
        o.attempt,
        o.finding,
        o.elsewhere,
        o.expected?.id,
        o.expected?.sku,
        o.expected?.packs,
        o.observed?.id,
        o.observed?.barcode,
        o.observed?.sku,
        o.observed?.packs,
        o.evidence.confidence,
        o.evidence.volume_m3,
        o.evidence.margin_pct,
        !!run.posted?.includes(o.location) && m.latest.get(o.location)?.seq === o.seq,
        true,
      ].join(","),
    )
    save(
      [
        "event,time_s,drone,location,level,bay,slot,attempt,finding,registered_at,wms_pallet,wms_sku,wms_packs,observed_pallet,barcode,observed_sku,observed_packs,confidence,volume_m3,margin_pct,posted,simulated",
        ...data,
      ].join("\r\n"),
      "aerorack-observations.csv",
      "text/csv;charset=utf-8",
    )
  }
  const kpis = [
    [t.duration, elapsed(r.duration_s)],
    [t.performance, number(r.positions_hour) + " " + t.hour],
    [t.accuracy, pct(r.accuracy)],
    [t.detected, number(r.detected)],
    [t.pendingReads, number(r.unreadable)],
    ...((r.blocked ?? 0) > 0 ? [[t.blockedSlots, number(r.blocked ?? 0)]] : []),
    [t.utilization, pct(r.utilization)],
    [t.energy, number(r.consumed_wh) + " Wh"],
    [t.recharge, elapsed(r.charge_s)],
  ]
  const blockedRack = (run.result.blocked_locations ?? []).filter(
    (b) => b.task === "rack_inspection",
  )
  const money = [
    "manual_usd",
    "revenue_usd",
    "customer_savings_usd",
    "operating_usd",
    "unit_usd",
    "capex_usd",
    "full_cost_usd",
    "annual_margin_usd",
  ] as const
  return (
    <dialog
      ref={dialog}
      className="missionReport"
      aria-label={t.report}
      onCancel={() => m.showReport(false)}
    >
      <div className="reportTitle">
        <FileChartColumn size={20} />
        <h2>{t.report}</h2>
        <button className="secondary" onClick={csv}>
          <Download size={15} />
          CSV
        </button>
        <button
          className="secondary"
          onClick={() =>
            save(JSON.stringify(m.snapshot, null, 2), "aerorack-mission.json", "application/json")
          }
        >
          <Download size={15} />
          JSON
        </button>
        <button
          className="icon"
          aria-label={language === "es" ? "Cerrar reporte" : "Close report"}
          onClick={() => m.showReport(false)}
        >
          <X />
        </button>
      </div>
      <div className="reportBody">
        <p>
          {t.simulation} · {r.positions}
          {r.requested && r.requested !== r.positions ? `/${r.requested}` : ""}{" "}
          {t.positions.toLowerCase()} · {run.result.observations.length} {t.readings}
          {r.include_level_1 === false ? ` · ${t.level1OmittedBadge}` : ""}
          {!!r.blocked && ` · ${r.blocked} ${t.blockedSlots.toLowerCase()}`}
          {!!r.deferred && ` · ${r.deferred} ${t.deferredCount}`}
          {!!r.rth_count && ` · ${r.rth_count} ${t.rthCount}`}
          {!!r.gate_checks && ` · ${r.gate_checks} ${t.gateChecks}`}
          {!!r.aisle_patrols && ` · ${r.aisle_patrols} ${t.aislePatrols}`} · WMS v
          {run.result.wms_revision}
        </p>
        <dl className="reportGrid">
          {kpis.map(([k, v]) => (
            <div key={k}>
              <dt>{k}</dt>
              <dd>{v}</dd>
            </div>
          ))}
        </dl>
        {r.unreadable > 0 && (
          <div className="missionWarning">
            <b>
              {r.readable}/{r.positions} {t.readable.toLowerCase()}.
            </b>{" "}
            {t.reviewPending}
            {!run.posted && pending.length > 0 && (
              <button
                className="secondary retryPending"
                disabled={m.busy}
                onClick={() => m.reinspect(...pending)}
              >
                <RotateCcw size={14} />
                {t.retryPending} ({pending.length})
              </button>
            )}
          </div>
        )}
        {blockedRack.length > 0 && (
          <details className="blockedSummary">
            <summary>
              {t.blockedListTitle} ({blockedRack.length})
            </summary>
            <div className="blockedChips">
              {blockedRack.slice(0, 60).map((b) => (
                <span key={b.location}>
                  {b.location}
                  {b.obstacle_id ? ` · ${b.obstacle_id}` : ""}
                </span>
              ))}
              {blockedRack.length > 60 && <span>+{blockedRack.length - 60}</span>}
            </div>
          </details>
        )}
        <p className="scoring">
          {t.tp} {r.tp} · {t.fp} {r.fp} · {t.fn} {r.fn} · {t.precision} {pct(r.precision)} ·{" "}
          {t.recall} {pct(r.recall)}
        </p>
        <div className="reportScroll">
          <table>
            <thead>
              <tr>
                {[
                  language === "es" ? "Dron" : "Drone",
                  t.assigned,
                  t.visits,
                  t.flight,
                  t.recharge,
                  t.wait,
                  t.energy,
                  t.utilization,
                  language === "es" ? "Salud HW" : "HW Health",
                ].map((k) => (
                  <th key={k}>{k}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {r.drones.map((d) => (
                <tr key={d.id}>
                  <td>
                    {d.id} · {d.model_id} · {d.station}
                  </td>
                  <td>{d.assigned}</td>
                  <td>{d.visits}</td>
                  <td>{elapsed(d.flight_s)}</td>
                  <td>{elapsed(d.charge_s)}</td>
                  <td>{elapsed(d.wait_s)}</td>
                  <td>{number(d.consumed_wh)} Wh</td>
                  <td>{pct(d.utilization)}</td>
                  <td>
                    {d.health
                      ? `${d.health.overall_pct.toFixed(0)}% · SoH ${d.health.soh_pct.toFixed(0)}%`
                      : "—"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <h3>{t.costsReport}</h3>
        <dl className="reportGrid money">
          <div>
            <dt>{t.manual_s}</dt>
            <dd>{elapsed(r.manual_s)}</dd>
          </div>
          {money.map((k) => (
            <div key={k}>
              <dt>{t[k]}</dt>
              <dd>{usd(r[k])}</dd>
            </div>
          ))}
          <div>
            <dt>{t.roi_year1}</dt>
            <dd>{pct(r.roi_year1)}</dd>
          </div>
          <div>
            <dt>{t.payback_months}</dt>
            <dd>{number(r.payback_months)}</dd>
          </div>
        </dl>
        <p>
          {t.manualUnit} <b>{usd(r.manual_unit_usd)}</b> · {t.breakEven}{" "}
          <b>{usd(r.break_even_usd)}</b>
        </p>
        <p>
          {t.assumptions} {r.capex_usd === null && t.noPrice} {t.trialCosts}
        </p>
        <details>
          <summary>{t.costs}</summary>
          {Object.entries(run.input.costs).map(([k, v]) => (
            <p key={k}>
              {t[k as keyof typeof t]} · {v}
            </p>
          ))}
        </details>
        <div className="reviewHead">
          <h3>
            {t.positions} · {list.length}
          </h3>
          <select
            aria-label={t.exceptions}
            value={filter ? "exceptions" : "all"}
            onChange={(e) => {
              filterBy(e.target.value === "exceptions")
              const first = [...m.latest.values()].find(
                (o) => e.target.value === "all" || o.finding !== "match",
              )
              show(first?.location ?? "")
              go(0)
            }}
          >
            <option value="exceptions">{t.exceptions}</option>
            <option value="all">{t.allRows}</option>
          </select>
        </div>
        <div className="reviewGrid">
          <div>
            {!list.length && <p>{t.none}</p>}
            {list.slice(page * 8, page * 8 + 8).map((o) => (
              <div className="reviewRow" key={o.location}>
                {eligible.includes(o.location) && !run.posted ? (
                  <input
                    type="checkbox"
                    aria-label={"WMS " + o.location}
                    checked={selected.includes(o.location)}
                    onChange={(e) =>
                      select(
                        e.target.checked
                          ? [...selected, o.location]
                          : selected.filter((k) => k !== o.location),
                      )
                    }
                  />
                ) : (
                  <span />
                )}
                <button aria-pressed={detail === o.location} onClick={() => show(o.location)}>
                  <b>{o.location}</b>
                  <strong>
                    {t[o.finding]} {o.elsewhere}
                  </strong>
                  <small>WMS · {describe(o.expected, t.empty)}</small>
                  <small>
                    {o.drone} ·{" "}
                    {describe(o.observed, o.finding === "unreadable" ? t.unreadable : t.empty)}
                  </small>
                </button>
              </div>
            ))}
            {list.length > 8 && (
              <div className="pageRow">
                <button
                  disabled={!page}
                  onClick={() => {
                    show(list[(page - 1) * 8].location)
                    go(page - 1)
                  }}
                >
                  {t.back}
                </button>
                {page + 1} / {Math.ceil(list.length / 8)}
                <button
                  disabled={(page + 1) * 8 >= list.length}
                  onClick={() => {
                    show(list[(page + 1) * 8].location)
                    go(page + 1)
                  }}
                >
                  {t.forward}
                </button>
              </div>
            )}
          </div>
          {row && (
            <div className="reviewCapture">
              <Evidence row={row} language={language} unit={unit} />
              {!run.posted && (
                <button
                  className="secondary"
                  disabled={m.busy || run.input.rechecks.length >= 1000}
                  onClick={() => m.reinspect(row.location)}
                >
                  <RotateCcw size={14} />
                  {t.retry} · {row.location}
                </button>
              )}
            </div>
          )}
        </div>
        {m.error && (
          <p className="missionWarning" role="alert">
            {errorText(language, m.error)}
          </p>
        )}
        {run.posted ? (
          <div className="missionNote" role="status">
            {t.posted} · {run.posted.length} · WMS v{run.result.wms_revision + 1}
          </div>
        ) : (
          eligible.length > 0 && (
            <div className="approveBox">
              <p>{t.permission}</p>
              <label>
                <input
                  type="checkbox"
                  checked={selected.length === eligible.length}
                  onChange={(e) => select(e.target.checked ? eligible : [])}
                />
                {t.mark} ({eligible.length})
              </label>
              <button
                className="primary"
                disabled={m.busy || !selected.length}
                onClick={() => {
                  if (confirm(t.confirm)) void m.approve(selected)
                }}
              >
                <Check size={16} />
                {t.apply} ({selected.length})
              </button>
            </div>
          )
        )}
      </div>
    </dialog>
  )
}
