import {
  useEffect,
  useRef,
  useState,
  lazy,
  Suspense,
  type CSSProperties,
  type PointerEvent,
} from "react"
import {
  Box,
  Hand,
  Layers3,
  Maximize,
  Minus,
  MousePointer2,
  Plus,
  Redo2,
  Undo2,
  X,
  CircleHelp,
  Scan,
  Columns3,
} from "lucide-react"
import {
  SLOTS_PER_BAY,
  display,
  fromMetric,
  parseLocation,
  slotsPerLevel,
  validMove,
  type Plan,
  type Point,
  type Rect,
  type Copy,
  type Unit,
  type Rack,
  type Language,
} from "./model"
import { Details } from "./inventory/Details"
import { Markers, Playback } from "./fleet/Playback"
import type { Fleet } from "./fleet/model"
import { levelPalette } from "./rendering/levels"
import type { Mission } from "./mission/model"
import { MissionMap, MissionControls } from "./mission/Map"
import { copy } from "./mission/text"
import { stockText, type Layer, type Stock } from "./inventory/model"
import { FleetPovAdapter, MissionPovAdapter, PovViewport } from "./pov"
const PlanArt = lazy(() => import("./rendering/PlanArt"))

type Props = {
  plan: Plan
  fleet?: Fleet
  mission?: Mission
  openMission: () => void
  t: Copy
  unit: Unit
  level: number
  setLevel: (l: number) => void
  move: (id: string, p: Point) => void
  undo?: () => void
  redo?: () => void
  error: () => void
  busy: boolean
  stock?: Stock
  physicalStock?: Stock
  layer: Layer
  language: Language
  selection: string
  choose: (id: string) => void
}
type Drag = { id: number; start: Point; origin: Point; rack?: Rack }
const zero = { x: 0, y: 0 }
function levelStyle(level: number): CSSProperties {
  const { accent, face } = levelPalette(level)
  return { "--level-accent": accent, "--level-face": face } as CSSProperties
}
const limit = (z: number) => Math.min(8, Math.max(0.3, z))
function Inspector({
  rack,
  level,
  slot,
  t,
  unit,
  choose,
  close,
  stock,
  layer,
  language,
  alignLeft,
}: {
  rack: Rack
  level: number
  slot: number
  t: Copy
  unit: Unit
  choose: (l: number, i: number) => void
  close: () => void
  alignLeft: boolean
  stock?: Stock
  layer: Layer
  language: Language
}) {
  const location = rack.levels[level - 1].locations[slot] ?? rack.levels[level - 1].locations[0]
  const bayPrefix = language === "es" ? "C" : "B"
  return (
    <aside key={rack.id} className={"inspector floating" + (alignLeft ? " leftInspector" : "")}>
      <div className="inspectorHead">
        <b>Rack {rack.id}</b>
        <button className="icon" aria-label={t.close} onClick={close}>
          <X />
        </button>
      </div>
      <p>
        {t.aisle} {rack.aisle} · {rack.bays} {t.bayPlural} ·{" "}
        {rack.levels.length * rack.levels[0].locations.length} {t.positions.toLowerCase()}
      </p>
      <h3>{t.elevation}</h3>
      <div className="elevation">
        <div className="bayHeader">
          <strong aria-hidden="true" />
          {Array.from({ length: rack.bays }, (_, b) => (
            <span key={b} className="bayLabel">
              {bayPrefix}
              {String(b + 1).padStart(2, "0")}
            </span>
          ))}
        </div>
        {rack.levels
          .slice()
          .reverse()
          .map((l) => (
            <div
              className={l.number === level ? "current" : ""}
              key={l.number}
              style={levelStyle(l.number)}
            >
              <strong>{l.number}</strong>
              {Array.from({ length: rack.bays }, (_, b) => (
                <div key={b} className="bayGroup" data-bay={b + 1}>
                  {l.locations
                    .slice(b * SLOTS_PER_BAY, (b + 1) * SLOTS_PER_BAY)
                    .map((s, sIdx) => {
                      const flatIndex = b * SLOTS_PER_BAY + sIdx
                      return (
                        <button
                          aria-label={s.id}
                          title={`${s.id} · ${t.bay} ${s.bay} · ${t.slotNum} ${s.slot}`}
                          key={s.id}
                          className={
                            stock
                              ? (stock[layer].slots[s.id] ? "filled " : "unfilled ") +
                                (stock.differences[s.id] ? "mismatch" : "")
                              : undefined
                          }
                          aria-pressed={s.id === location.id}
                          onClick={() => choose(l.number, flatIndex)}
                        />
                      )
                    })}
                </div>
              ))}
            </div>
          ))}
      </div>
      <h3>{t.slot}</h3>
      <code>{location.id}</code>
      <p className="slotHierarchy">
        Rack {rack.id} · {t.level} {level} · {t.bay} {String(location.bay).padStart(2, "0")} ·{" "}
        {t.slotNum} {location.slot}
      </p>
      <div className="coords">
        {(["x", "y", "z"] as const).map((k) => (
          <span key={k}>
            {k.toUpperCase()}
            <b>
              {display(location[k], unit)} {unit}
            </b>
          </span>
        ))}
      </div>
      {stock ? (
        <Details stock={stock} layer={layer} id={location.id} language={language} unit={unit} />
      ) : (
        <p>{t.drag}</p>
      )}
    </aside>
  )
}

export default function Workspace({
  plan,
  fleet,
  mission,
  openMission,
  t,
  unit,
  level,
  setLevel,
  move,
  undo,
  redo,
  error,
  busy,
  stock,
  physicalStock,
  layer,
  language,
  selection,
  choose,
}: Props) {
  const view = useRef<HTMLDivElement>(null)
  const [size, resize] = useState({ w: 0, h: 0 })
  const [tool, setTool] = useState<"select" | "pan">("select")
  const [zoom, setZoom] = useState(1)
  const [pan, setPan] = useState(zero)
  const selected = selection.split("-")[0]
  const parsedSelection = parseLocation(selection)
  const slot = parsedSelection ? parsedSelection.slotIndex : 0
  const s = stockText[language]
  const [help, toggle] = useState(false)
  const [ghost, preview] = useState<{ r: Rack; p: Point; valid: boolean } | null>(null)
  const drag = useRef<Drag | null>(null)
  const c = plan.config,
    h = c.orientation === "horizontal",
    totalSlots = slotsPerLevel(c)
  const active = plan.racks.find((r) => r.id === selected)
  const ratio =
    Math.max(
      0.01,
      Math.min((size.w - (size.w < 600 ? 63 : 107)) / c.width, (size.h - 195) / c.depth),
    ) * zoom
  const width = c.width * ratio,
    height = c.depth * ratio
  function style(r: Rect): CSSProperties {
    return { left: r.x * ratio, top: r.y * ratio, width: r.w * ratio, height: r.h * ratio }
  }
  useEffect(() => {
    const obs = new ResizeObserver((entries) => {
      const box = entries[0].contentRect
      resize({ w: box.width, h: box.height })
    })
    const el = view.current!
    obs.observe(el)
    const wheel = (e: WheelEvent) => {
      e.preventDefault()
      const rect = el.getBoundingClientRect()
      const next = limit(zoom * (e.deltaY > 0 ? 1 / 1.15 : 1.15))
      const x = e.clientX - rect.left - rect.width / 2,
        y = e.clientY - rect.top - rect.height / 2
      setPan((p) => ({ x: x - ((x - p.x) * next) / zoom, y: y - ((y - p.y) * next) / zoom }))
      setZoom(next)
    }
    el.addEventListener("wheel", wheel, { passive: false })
    return () => {
      obs.disconnect()
      el.removeEventListener("wheel", wheel)
    }
  }, [zoom])
  function begin(e: PointerEvent<HTMLDivElement>) {
    if (busy || drag.current || e.button !== 0) return
    if ((e.target as Element).closest("[data-drone]")) return
    toggle(false)
    const id = (e.target as HTMLElement).closest<HTMLElement>("[data-rack]")?.dataset.rack
    const rack = tool === "select" ? plan.racks.find((r) => r.id === id) : undefined
    if (stock && tool === "select" && (e.target as HTMLElement).closest("[data-inbound]")) return
    if (!rack) choose("")
    drag.current = {
      id: e.pointerId,
      start: { x: e.clientX, y: e.clientY },
      origin: rack ? rack.rect : pan,
      rack,
    }
    e.currentTarget.setPointerCapture(e.pointerId)
  }
  function track(e: PointerEvent<HTMLDivElement>) {
    const d = drag.current
    if (!d || e.pointerId !== d.id) return
    const dx = e.clientX - d.start.x,
      dy = e.clientY - d.start.y
    if (!d.rack) {
      setPan({ x: d.origin.x + dx, y: d.origin.y + dy })
      return
    }
    if (mission || Math.hypot(dx, dy) < 3) {
      preview(null)
      return
    }
    const snap = (n: number) => Math.round(n * 10) / 10
    const p = {
      x: d.origin.x + (h || Math.abs(dx) > Math.min(12, ratio * 0.45) ? snap(dx / ratio) : 0),
      y: d.origin.y + (!h || Math.abs(dy) > Math.min(12, ratio * 0.45) ? snap(dy / ratio) : 0),
    }
    preview({ r: d.rack, p, valid: validMove(plan, d.rack, p) })
  }
  function finish(e: PointerEvent<HTMLDivElement>) {
    const d = drag.current
    if (!d || d.id !== e.pointerId) return
    drag.current = null
    if (d.rack) {
      if (ghost) {
        if (ghost.valid) move(d.rack.id, ghost.p)
        else error()
      } else {
        const rect = view
          .current!.querySelector('[data-rack="' + d.rack.id + '"]')!
          .getBoundingClientRect()
        const offset = h
          ? (e.clientX - rect.left) / rect.width
          : (e.clientY - rect.top) / rect.height
        const column = Math.min(totalSlots - 1, Math.max(0, Math.floor(offset * totalSlots)))
        choose(d.rack.levels[level - 1].locations[column].id)
      }
    }
    preview(null)
  }
  function changeZoom(factor: number) {
    const next = limit(zoom * factor)
    setPan({ x: (pan.x * next) / zoom, y: (pan.y * next) / zoom })
    setZoom(next)
  }
  const tools = [
    { id: "select", icon: MousePointer2 },
    { id: "pan", icon: Hand },
  ] as const
  return (
    <>
      <div
        className={mission ? "workspace missionMap" : "workspace"}
        style={levelStyle(level)}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            choose("")
            toggle(false)
            drag.current = null
            preview(null)
          }
        }}
      >
        <div
          className={"view " + tool}
          ref={view}
          onPointerDown={begin}
          onPointerMove={track}
          onPointerUp={finish}
          onPointerCancel={() => {
            drag.current = null
            preview(null)
          }}
          aria-label={t.floor}
        >
          <div
            className="board"
            style={{
              width,
              height,
              left: (size.w - width) / 2 + pan.x + 9,
              top: (size.h - height) / 2 + pan.y + 11,
            }}
          >
            <Suspense fallback={null}>
              <PlanArt plan={plan} stock={stock} level={level} layer={layer} />
            </Suspense>
            <div className="measure horizontal">
              <span>
                {display(c.width, unit)} {unit}
              </span>
            </div>
            <div className="measure vertical" style={{ width: height }}>
              <span>
                {display(c.depth, unit)} {unit}
              </span>
            </div>
            {plan.aisles.map((a, i) => (
              <div key={i} className="aisle" style={style(a)}>
                {Math.min(a.w, a.h) * ratio > 33 && (
                  <span>
                    {t.aisle.slice(0, 1)}
                    {String(i + 1).padStart(2, "0")}
                  </span>
                )}
              </div>
            ))}
            {plan.racks.map((r) => (
              <button
                type="button"
                data-rack={r.id}
                className={"rack " + (h ? "horiz " : "") + (selected === r.id ? "chosen" : "")}
                key={r.id}
                style={style(r.rect)}
                aria-label={"Rack " + r.id}
                title={"Rack " + r.id + " · " + t.level + " " + level}
                onClick={(e) => {
                  if (e.detail === 0) {
                    choose(r.levels[level - 1].locations[0].id)
                  }
                }}
                onKeyDown={(e) => {
                  const delta = (
                    {
                      ArrowUp: [0, -1],
                      ArrowDown: [0, 1],
                      ArrowLeft: [-1, 0],
                      ArrowRight: [1, 0],
                    } as Record<string, number[]>
                  )[e.key]
                  if (!delta || busy || mission) return
                  e.preventDefault()
                  const p = { x: r.rect.x + delta[0] * 0.1, y: r.rect.y + delta[1] * 0.1 }
                  if (validMove(plan, r, p)) move(r.id, p)
                  else error()
                }}
              >
                {ratio * c.pallet_depth > 12 &&
                  ratio * (c.pallet_width + c.slot_gap) * totalSlots > 30 && <span>{r.id}</span>}
                {selected === r.id && (
                  <i
                    className="slotCursor"
                    style={
                      h
                        ? { left: (slot * 100) / totalSlots + "%", width: 100 / totalSlots + "%" }
                        : { top: (slot * 100) / totalSlots + "%", height: 100 / totalSlots + "%" }
                    }
                  />
                )}
              </button>
            ))}
            {ghost && (
              <div
                className={"ghost " + (ghost.valid ? "valid" : "invalid")}
                style={style({ ...ghost.r.rect, ...ghost.p })}
              />
            )}
            {plan.gates.map((g) =>
              stock && g.role === "receiving" ? (
                <button
                  className={"gate inbound " + (selected === g.id ? "chosen" : "")}
                  data-inbound={g.id}
                  key={g.id}
                  aria-label={t.receiving + " " + g.id}
                  onClick={() => choose(g.id)}
                  style={style(g.rect)}
                >
                  {stock[layer].slots[g.id] && <Box size={16} />}
                </button>
              ) : (
                <div
                  className="gate"
                  key={g.id}
                  title={t[g.role] + " " + g.id}
                  style={style(g.rect)}
                />
              ),
            )}
            {plan.stations.map((s) => (
              <div
                className="gate"
                key={s.id}
                title={t.chargers + " · " + t.capacity + " " + s.capacity}
                style={style(s.rect)}
              />
            ))}
            {fleet && (
              <Markers fleet={fleet} plan={plan} level={level} ratio={ratio} language={language} />
            )}
            {mission && (
              <MissionMap m={mission} ratio={ratio} level={level} language={language} plan={plan} />
            )}
          </div>
        </div>
        <div className="tools floating">
          {tools.map(({ id, icon: Icon }) => (
            <button
              key={id}
              className="icon"
              title={t[id]}
              aria-label={t[id]}
              aria-pressed={tool === id}
              onClick={() => {
                setTool(id)
                choose("")
              }}
            >
              <Icon />
            </button>
          ))}
          <i />
          <button
            className="icon"
            title={t.undo}
            aria-label={t.undo}
            disabled={!!mission || !undo || busy}
            onClick={undo}
          >
            <Undo2 />
          </button>
          <button
            className="icon"
            title={t.redo}
            aria-label={t.redo}
            disabled={!!mission || !redo || busy}
            onClick={redo}
          >
            <Redo2 />
          </button>
        </div>
        <div className="levels floating">
          <Layers3 />
          <b>{t.level}</b>
          {c.levels <= 6 ? (
            Array.from({ length: c.levels }, (_, i) => (
              <button
                aria-pressed={level === i + 1}
                style={levelStyle(i + 1)}
                aria-label={t.level + " " + (i + 1)}
                key={i}
                onClick={() => setLevel(i + 1)}
              >
                {i + 1}
              </button>
            ))
          ) : (
            <select
              aria-label={t.level}
              value={level}
              onChange={(e) => setLevel(Number(e.target.value))}
            >
              {plan.racks[0].levels.map((l) => (
                <option key={l.number} style={levelStyle(l.number)}>
                  {l.number}
                </option>
              ))}
            </select>
          )}
        </div>
        <div className="legend floating">
          {mission ? (
            (["target", "current", "covered"] as const).map((key) => (
              <span key={key}>
                <i className={key} />
                {copy(language)[key]}
              </span>
            ))
          ) : stock ? (
            <>
              <span>
                <i className="racks" />
                {s.free}
              </span>
              <span>
                <i className="loaded" />
                {s.occupiedKey}
              </span>
              <span>
                <i className="issue" />
                {s.differences}
              </span>
            </>
          ) : (
            (["racks", "receiving", "dispatch", "chargers"] as const).map((k) => (
              <span key={k}>
                <i className={k} />
                {t[k]}
              </span>
            ))
          )}
        </div>
        <div className="zoom floating">
          <button
            className="icon"
            title={t.zoomOut}
            aria-label={t.zoomOut}
            onClick={() => changeZoom(1 / 1.2)}
          >
            <Minus />
          </button>
          <b>{Math.round(zoom * 100)}%</b>
          <button
            className="icon"
            title={t.zoomIn}
            aria-label={t.zoomIn}
            onClick={() => changeZoom(1.2)}
          >
            <Plus />
          </button>
          <i />
          <button
            className="icon"
            title={t.fit}
            aria-label={t.fit}
            onClick={() => {
              setZoom(1)
              setPan(zero)
            }}
          >
            <Maximize />
          </button>
          <button className="icon" title={t.help} aria-label={t.help} onClick={() => toggle(!help)}>
            <CircleHelp />
          </button>
        </div>
        {help && <p className="help floating">{t.helpText}</p>}
        {(fleet || (mission && mission.run)) && (
          <PovViewport
            plan={plan}
            stock={physicalStock ?? stock}
            source={
              mission && mission.run
                ? new MissionPovAdapter(mission, language)
                : new FleetPovAdapter(fleet!, language)
            }
            language={language}
            unit={unit}
          />
        )}
        {stock && selection.startsWith("IN") && (
          <aside className="inspector floating">
            <div className="inspectorHead">
              <b>
                {t.receiving} {selection}
              </b>
              <button className="icon" aria-label={t.close} onClick={() => choose("")}>
                <X />
              </button>
            </div>
            <Details stock={stock} layer={layer} id={selection} language={language} unit={unit} />
          </aside>
        )}
        {active && (
          <Inspector
            rack={active}
            t={t}
            slot={slot}
            unit={unit}
            level={level}
            alignLeft={
              size.w > 680 &&
              pan.x + (active.levels[level - 1].locations[slot].x - c.width / 2) * ratio > 0
            }
            stock={stock}
            layer={layer}
            language={language}
            choose={(l, i) => {
              choose(active.levels[l - 1].locations[i].id)
            }}
            close={() => choose("")}
          />
        )}
      </div>
      {mission ? (
        <MissionControls m={mission} language={language} open={openMission} />
      ) : fleet ? (
        <Playback
          fleet={fleet}
          language={language}
          unit={unit}
          ports={plan.stations.length * plan.config.capacity}
        />
      ) : (
        <footer>
          <span>
            <Scan />
            {t.area}
            <b>
              {Number(fromMetric(c.width * c.depth, unit, 2).toFixed(1))} {unit}²
            </b>
          </span>
          <span>
            <Columns3 />
            {t.racks}
            <b>{c.racks}</b>
          </span>
          <span>
            <Layers3 />
            {t.levels}
            <b>{c.levels}</b>
          </span>
          <span>
            <Box />
            {t.positions}
            <b>{plan.positions}</b>
          </span>
        </footer>
      )}
    </>
  )
}
