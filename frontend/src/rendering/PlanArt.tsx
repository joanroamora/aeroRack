import { useEffect, useRef } from "react"
import { Application, Graphics, Container } from "pixi.js"
import { SLOTS_PER_BAY, type Plan, type Rect } from "../model"
import type { Layer, Stock } from "../inventory/model"
import { levelPalette } from "./levels"

// Draw at logical pixel resolution. The DOM layer supplies text and keyboard targets.
function tile(parent: Container, r: Rect, w: number, h: number, horizontal = false) {
  const g = new Graphics()
  parent.addChild(g)
  g.position.set(r.x, r.y)
  if (horizontal) g.rotation = Math.PI / 2
  g.scale.set((horizontal ? r.h : r.w) / w, (horizontal ? -r.w : r.h) / h)
  return (x: number, y: number, width: number, height: number, color: string, alpha = 1) => {
    g.rect(x, y, width, height).fill({ color, alpha })
  }
}
type Brush = ReturnType<typeof tile>
const ink = "#243855"
function caution(p: Brush, x: number, y: number, n: number) {
  p(x, y, n, 3, "#394457")
  for (let i = 0; i < n - 3; i += 6)
    for (let j = 0; j < 3; j++) p(x + i + 2 - j, y + j, 3, 1, "#ffbf39")
}
function gate(p: Brush, incoming: boolean) {
  const paint = incoming ? "#08a790" : "#ea7625"
  const light = incoming ? "#68e0bf" : "#ffc471"
  p(0, 0, 40, 24, ink)
  p(2, 2, 36, 20, "#53647a")
  p(3, 2, 34, 18, paint)
  for (let i = 3; i < 19; i += 4) p(4, i, 32, 1, light, 0.7)
  for (const x of [0, 36]) {
    p(x, 0, 4, 22, "#344861")
    p(x + 1, 1, 2, 19, "#95a8bd")
    p(x, 2, 4, 4, ink)
    p(x + 1, 3, 2, 2, light)
  }
  p(13, 3, 14, 15, paint)
  p(18, 7, 4, 9, "#ffffff")
  for (let i = 0; i < 5; i++) p(19 - i, incoming ? 5 + i : 16 - i, 2 + i * 2, 1, "#ffffff")
  caution(p, 3, 20, 34)
}
function charger(p: Brush) {
  p(0, 0, 24, 24, "#373267")
  p(1, 1, 22, 22, "#a7a0fb")
  p(3, 3, 18, 18, "#6852cb")
  for (const x of [0, 21]) for (const y of [0, 21]) p(x, y, 3, 3, "#382668")
  for (let i = 0; i < 8; i++) {
    p(11 - Math.floor(i * 0.65), 4 + i, 5, 1, "#fff")
    p(13 - Math.floor(i * 0.65), 12 + i, 5, 1, "#fff")
  }
  p(7, 11, 11, 2, "#fff")
}
function shelf(p: Brush, bays: number, simple: boolean, paint: ReturnType<typeof levelPalette>) {
  const columns = bays * SLOTS_PER_BAY
  const h = columns * 20
  p(1, 1, 20, h, "#314358", 0.25)
  p(0, 0, 20, h, ink)
  p(1, 1, 18, h - 2, simple ? paint.face : paint.rail)
  if (simple) return
  for (let i = 0; i < columns; i++) {
    const y = 20 * i
    const isBayEnd = (i + 1) % SLOTS_PER_BAY === 0
    p(2, y + 1, 16, 18, paint.shadow)
    p(3, y + 2, 14, 15, paint.edge)
    p(4, y + 3, 12, 13, paint.face)
    for (const x of [5, 10, 14]) {
      p(x, y + 3, 1, 13, paint.rail)
      p(x + 1, y + 3, 1, 13, paint.light)
    }
    p(1, y + 2, 2, 15, paint.light)
    p(17, y + 2, 2, 15, paint.rail)
    if (isBayEnd) {
      // Heavy structural upright/paral framing each 2-slot cuerpo.
      p(0, y + 16, 20, 4, ink)
      p(2, y + 16, 16, 3, "#da7029")
      p(2, y + 16, 16, 1, "#ffd181")
      p(0, y + 17, 2, 2, "#b8d7fb")
      p(18, y + 17, 2, 2, "#b8d7fb")
    } else {
      // Subtle internal slot divider between Slot 1 and Slot 2 inside the same cuerpo.
      p(2, y + 18, 16, 1, paint.rail, 0.75)
      p(3, y + 19, 14, 1, paint.light, 0.45)
    }
  }
  // Top structural upright (paral inicial).
  p(0, 0, 20, 3, ink)
  p(2, 1, 16, 1, "#ffbe59")
  p(0, 1, 2, 1, "#b8d7fb")
  p(18, 1, 2, 1, "#b8d7fb")
}
type Scene = { plan: Plan; level: number; stock?: Stock; layer: Layer }
function cargo(p: Brush, id: string, stock: Stock, layer: Layer, column: number, simple: boolean) {
  const item = stock[layer].slots[id]
  const y = column * 20
  if (item) {
    const bin = stock.catalog[item.sku].packaging === "bin"
    p(2, y + 1, 16, 15, bin ? "#1e696d" : "#8b5026")
    if (!simple) {
      p(3, y + 2, 14, 12, bin ? "#59bcae" : "#e8a44c")
      p(3, y + 2, 14, 2, bin ? "#9ae4ce" : "#ffcd73")
      if (bin) {
        p(5, y + 5, 10, 7, "#207c80")
        p(6, y + 6, 8, 6, "#459f98")
      } else {
        p(8, y + 2, 4, 12, "#f6d08a")
        p(10, y + 2, 1, 12, "#d4934c")
      }
      p(11, y + 9, 5, 4, "#fff9e3")
      p(12, y + 10, 1, 2, ink)
      p(14, y + 10, 1, 2, ink)
    }
  }
  if (stock.differences[id]) {
    p(0, y, 9, 9, "#a41b37")
    p(1, y + 1, 7, 7, "#e7394e")
    p(4, y + 1, 1, 4, "#ffffff")
    p(4, y + 6, 1, 1, "#ffffff")
  }
}
function draw(app: Application, { plan, stock, level, layer }: Scene) {
  const c = plan.config,
    h = c.orientation === "horizontal"
  const scale = Math.min(48, 3600 / Math.max(c.width, c.depth))
  app.renderer.resize(
    Math.max(1, Math.round(c.width * scale)),
    Math.max(1, Math.round(c.depth * scale)),
  )
  const root = app.stage
  root.scale.set(app.screen.width / c.width, app.screen.height / c.depth)
  const w = c.width * 16,
    d = c.depth * 16
  const p = tile(root, { x: 0, y: 0, w: c.width, h: c.depth }, w, d)
  p(0, 0, w, d, "#e1e6ec")
  for (let x = 0; x < w; x += 16) p(x, 0, 0.45, d, "#cdd6df")
  for (let y = 0; y < d; y += 16) p(0, y, w, 0.45, "#cdd6df")
  for (let i = 0; i < Math.min((w * d) / 1200, 1500); i++) {
    const x = Math.floor((i * 131.37) % w),
      y = Math.floor((i * 49.27) % d)
    p(x, y, 2, 1, "#b8c6d0", 0.46)
  }
  for (const a of plan.aisles) {
    const length = (h ? a.w : a.h) * 16
    const brush = tile(root, a, 48, length, h)
    brush(0, 0, 48, length, "#f6f8fc", 0.38)
    for (const x of [2, 45]) for (let y = 2; y < length - 4; y += 9) brush(x, y, 1, 5, "#fff")
    for (const f of [0.22, 0.77])
      for (let j = 0; j < 5; j++) {
        const y = length * f - j
        brush(18 + j, y, 3, 2, "#a6b3c2")
        brush(27 - j, y, 3, 2, "#a6b3c2")
      }
  }
  // Stepped wall profiles, expansion joints and reinforced corners.
  for (const side of [0, 1]) {
    for (const [edge, colour] of [
      ink,
      "#8194a9",
      "#f9fafc",
      "#b2bfcd",
      "#889ab0",
      "#596e86",
    ].entries()) {
      p(0, side ? d - 1 - edge : edge, w, 1, colour)
      p(side ? w - 1 - edge : edge, 0, 1, d, colour)
    }
    for (let i = 8; i < w - 8; i += 28) p(i, side ? d - 5 : 1, 1, 4, "#687c94")
    for (let i = 8; i < d - 8; i += 28) p(side ? w - 5 : 1, i, 1, 4, "#687c94")
  }
  for (const x of [0, w - 9])
    for (const y of [0, d - 9]) {
      p(x, y, 9, 9, ink)
      p(x + 1, y + 1, 7, 7, "#8799ad")
      p(x + 1, y + 1, 7, 2, "#dee5ed")
      p(x + 3, y + 3, 3, 3, "#50647a")
    }
  for (const g of plan.gates) {
    const incoming = g.role === "receiving"
    const paint = tile(root, g.rect, 40, 24, h)
    gate(
      (x, y, w, h, color, alpha) => paint(x, incoming ? y : 24 - y - h, w, h, color, alpha),
      incoming,
    )
  }
  for (const s of plan.stations) charger(tile(root, s.rect, 24, 24))
  const paint = levelPalette(level)
  const slotsPerLvl = c.bays * SLOTS_PER_BAY
  for (const r of plan.racks) {
    const brush = tile(root, r.rect, 20, slotsPerLvl * 20, h)
    const simple = slotsPerLvl * c.racks > 3500
    shelf(brush, c.bays, simple, paint)
    if (stock)
      r.levels[level - 1].locations.forEach((loc, i) =>
        cargo(brush, loc.id, stock, layer, i, simple),
      )
  }
  app.render()
}

export default function PlanArt({ plan, stock, level, layer }: Scene) {
  const host = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const app = new Application()
    let disposed = false,
      ready = false
    app
      .init({
        preference: ["canvas"],
        autoStart: false,
        antialias: false,
        roundPixels: false,
        backgroundAlpha: 0,
      })
      .then(() => {
        if (disposed) {
          app.destroy(true, true)
          return
        }
        ready = true
        draw(app, { plan, stock, level, layer })
        host.current?.replaceChildren(app.canvas)
      })
    return () => {
      disposed = true
      if (ready) app.destroy(true, true)
    }
  }, [plan, stock, level, layer])
  return <div ref={host} className="art" aria-hidden />
}
