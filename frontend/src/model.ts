export type Language = "es" | "en"
export type Unit = "m" | "ft"
export type Profile = "CO" | "US"
export const locales = {
  es: { region: "CO", tag: "es-CO" },
  en: { region: "US", tag: "en-US" },
} as const
export const preferredUnits: Record<Profile, Unit> = { CO: "m", US: "ft" }
const metresPerUnit = { m: 1, ft: 0.3048 }
export function fromMetric(value: number, unit: Unit, power: 1 | 2 | 3 = 1) {
  return value / metresPerUnit[unit] ** power
}
export function toMetric(value: number, unit: Unit) {
  return value * metresPerUnit[unit]
}
export const SLOTS_PER_BAY = 2
export type Config = {
  width: number
  depth: number
  height: number
  orientation: "vertical" | "horizontal"
  aisles: number
  aisle_width: number
  racks: number
  rack_gap: number
  bays: number
  levels: number
  level_pitch: number
  pallet_width: number
  pallet_depth: number
  slot_gap: number
  receiving: number
  dispatch: number
  chargers: number
  capacity: number
  drones: number
}
export function slotsPerLevel(c: Pick<Config, "bays">) {
  return c.bays * SLOTS_PER_BAY
}
export function parseLocation(id: string) {
  const m = /^([^-]+)-L(\d+)-B(\d+)-S(\d+)$/.exec(id)
  if (!m) return null
  const level = Number(m[2])
  const bay = Number(m[3])
  const slot = Number(m[4])
  return {
    rack: m[1],
    level,
    bay,
    slot,
    slotIndex: (bay - 1) * SLOTS_PER_BAY + (slot - 1),
  }
}
export type Numeric = Exclude<keyof Config, "orientation">
export type Point = { x: number; y: number }
export type Moves = Record<string, Point>
export type Rect = Point & { w: number; h: number }
export type Rack = {
  id: string
  rect: Rect
  aisle: number
  side: number
  bays: number
  levels: {
    number: number
    locations: (Point & { id: string; bay: number; slot: number; z: number })[]
  }[]
}
export type Plan = {
  config: Config
  minimum: Pick<Config, "width" | "depth" | "height">
  positions: number
  racks: Rack[]
  aisles: Rect[]
  gates: { id: string; rect: Rect; role: "dispatch" | "receiving" }[]
  stations: { id: string; rect: Rect; capacity: number }[]
}
export type Issue = {
  code: string
  minimum?: Plan["minimum"]
  rack?: string
  field?: Numeric
  lower?: number
  upper?: number
}
export const initial: Config = {
  width: 30,
  depth: 20,
  height: 8,
  orientation: "vertical",
  aisles: 4,
  aisle_width: 3,
  racks: 8,
  rack_gap: 0.4,
  bays: 5,
  levels: 3,
  level_pitch: 1.8,
  pallet_width: 1,
  pallet_depth: 1.2,
  slot_gap: 0.2,
  receiving: 2,
  dispatch: 2,
  chargers: 1,
  capacity: 2,
  drones: 2,
}
export const lengths: Numeric[] = [
  "width",
  "depth",
  "height",
  "aisle_width",
  "rack_gap",
  "level_pitch",
  "pallet_width",
  "pallet_depth",
  "slot_gap",
]
export function display(m: number, unit: Unit) {
  return Number(fromMetric(m, unit).toFixed(3))
}
export async function generate(config: Config, moves: Moves): Promise<Plan> {
  const res = await fetch("/api/warehouses", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ config, moves }),
    signal: AbortSignal.timeout(15000),
  })
  if (res.status === 422) {
    const { detail } = await res.json()
    throw detail?.code ? detail : { code: "invalid" }
  }
  if (!res.ok) throw new Error("API offline")
  return res.json()
}
export function validMove(plan: Plan, r: Rack, p: Point) {
  const c = plan.config,
    h = c.orientation === "horizontal",
    a = plan.aisles[r.aisle - 1]
  const u = h ? p.y : p.x,
    v = h ? p.x : p.y,
    origin = (h ? a.y : a.x) + (r.side === 1 ? c.aisle_width : -c.pallet_depth)
  const delta = (u - origin) * r.side
  if (
    u < 0.6 ||
    u + c.pallet_depth > (h ? c.depth : c.width) - 0.599999 ||
    v < 2.5 ||
    v + (h ? r.rect.w : r.rect.h) > (h ? c.width : c.depth) - 2.499999 ||
    delta < -0.000001 ||
    delta > c.rack_gap + 0.000001
  )
    return false
  function overlap(b: Rect, gap: number) {
    return (
      Math.min(p.x + r.rect.w - b.x, b.x + b.w - p.x, p.y + r.rect.h - b.y, b.y + b.h - p.y) + gap >
      1e-7
    )
  }
  return (
    !plan.aisles.some((a) => overlap(a, 0)) &&
    !plan.racks.some(
      (b) =>
        b.id !== r.id && overlap(b.rect, b.aisle === r.aisle && b.side !== r.side ? 0 : c.rack_gap),
    )
  )
}
export const strings = {
  es: {
    warehouse: "Bodega",
    export: "Exportar",
    title: "Diseñador de bodegas",
    name: "Cambiar nombre",
    reset: "Restablecer valores",
    config: "Configuración",
    dimensions: "Dimensiones",
    width: "Ancho",
    depth: "Largo",
    height: "Altura",
    region: "País",
    country: "Colombia",
    usa: "Estados Unidos",
    units: "Unidades",
    layout: "Distribución",
    orientation: "Orientación",
    vertical: "Vertical",
    horizontal: "Horizontal",
    aisles: "Pasillos",
    racks: "Racks",
    bays: "Cuerpos por rack",
    bay: "Cuerpo",
    bayPlural: "cuerpos",
    bayHint: "2 slots por cuerpo (paral a paral)",
    slotNum: "Slot",
    levels: "Niveles",
    aisle_width: "Ancho de pasillo",
    rack_gap: "Separación",
    pallets: "Estibas y alturas",
    level_pitch: "Altura por nivel",
    pallet_width: "Frente",
    pallet_depth: "Fondo",
    slot_gap: "Holgura entre estibas",
    services: "Puertas y equipos",
    receiving: "Recepción",
    dispatch: "Despacho",
    chargers: "Recarga",
    capacity: "Capacidad por estación",
    drones: "Drones previstos",
    generate: "Generar bodega",
    generating: "Generando…",
    level: "Nivel",
    select: "Seleccionar y mover racks",
    pan: "Desplazar plano",
    undo: "Deshacer",
    redo: "Rehacer",
    fit: "Ajustar al plano",
    area: "Área",
    positions: "Posiciones",
    aisle: "Pasillo",
    zoomIn: "Acercar",
    zoomOut: "Alejar",
    close: "Cerrar",
    elevation: "Vista frontal",
    slot: "Posición",
    column: "Columna",
    drag: "Arrastra el rack a lo largo de su pasillo o usa las flechas del teclado.",
    from: "de",
    selectRack: "Selecciona un rack para inspeccionarlo.",
    saved: "Plano exportado",
    pending: "Cambios sin generar",
    expand: "Ajustar dimensiones",
    clear: "Borrar ajustes manuales",
    remove: "Regenerar reemplazará los ajustes manuales. ¿Continuar?",
    resetQuestion: "¿Restablecer la configuración de ejemplo y el plano?",
    space: "Espacio insuficiente. Mínimo (ancho × largo × altura)",
    bounds: "El rack invade el perímetro o una zona de servicio.",
    access: "Mantén el rack junto a su pasillo y deja libre el acceso.",
    collision: "No hay separación suficiente entre racks.",
    limit: "Máximo de 50.000 posiciones por plano.",
    invalid: "Revisa los números y completa todos los campos.",
    range: "Fuera del intervalo",
    offline: "No se pudo contactar el servidor local. Vuelve a generar el plano.",
    few: "Se necesita al menos un rack por pasillo.",
    loading: "Preparando el plano…",
    floor: "Plano de la bodega",
    moveError: "Movimiento rechazado. Conserva el acceso al pasillo y la separación entre racks.",
    settings: "Editar configuración",
    file: "Descargar plano JSON",
    help: "Ayuda",
    helpText:
      "Selecciona un rack para ver sus posiciones y niveles. Arrástralo junto a su pasillo. Usa la rueda para acercar y la mano para desplazar el plano.",
    doors: "Puertas",
    language: "Idioma",
    edit: "Editar",
    plan: "Plano",
    example: "Ejemplo",
    rackUnits: "Por rack",
    mode: "Herramientas",
    levelHeight: "Altura del nivel",
  },
  en: {
    warehouse: "Warehouse",
    export: "Export",
    title: "Warehouse designer",
    name: "Rename",
    reset: "Reset values",
    config: "Configuration",
    dimensions: "Dimensions",
    width: "Width",
    depth: "Length",
    height: "Height",
    region: "Country",
    country: "Colombia",
    usa: "United States",
    units: "Units",
    layout: "Layout",
    orientation: "Orientation",
    vertical: "Vertical",
    horizontal: "Horizontal",
    aisles: "Aisles",
    racks: "Racks",
    bays: "Bays per rack",
    bay: "Bay",
    bayPlural: "bays",
    bayHint: "2 slots per bay (upright to upright)",
    slotNum: "Slot",
    levels: "Levels",
    aisle_width: "Aisle width",
    rack_gap: "Rack gap",
    pallets: "Pallets and heights",
    level_pitch: "Height per level",
    pallet_width: "Frontage",
    pallet_depth: "Depth",
    slot_gap: "Pallet clearance",
    services: "Gates and equipment",
    receiving: "Receiving",
    dispatch: "Shipping",
    chargers: "Charging",
    capacity: "Capacity per station",
    drones: "Planned drones",
    generate: "Generate warehouse",
    generating: "Generating…",
    level: "Level",
    select: "Select and move racks",
    pan: "Pan plan",
    undo: "Undo",
    redo: "Redo",
    fit: "Fit to view",
    area: "Area",
    positions: "Positions",
    aisle: "Aisle",
    zoomIn: "Zoom in",
    zoomOut: "Zoom out",
    close: "Close",
    elevation: "Front elevation",
    slot: "Location",
    column: "Column",
    drag: "Drag the rack along its aisle or use the arrow keys.",
    from: "of",
    selectRack: "Select a rack to inspect it.",
    saved: "Plan exported",
    pending: "Unapplied changes",
    expand: "Fit dimensions",
    clear: "Clear manual moves",
    remove: "Regenerating will replace manual adjustments. Continue?",
    resetQuestion: "Reset the configuration and plan to the example?",
    space: "Insufficient space. Minimum (width × length × height)",
    bounds: "The rack crosses a perimeter or service area.",
    access: "Keep the rack beside its aisle without blocking access.",
    collision: "Insufficient clearance between racks.",
    limit: "Maximum 50,000 positions per plan.",
    invalid: "Check numbers and complete all fields.",
    range: "Out of range",
    offline: "Could not reach the local server. Try generating again.",
    few: "Each aisle needs at least one rack.",
    loading: "Preparing the plan…",
    floor: "Warehouse plan",
    moveError: "Move rejected. Keep aisle access and rack clearance.",
    settings: "Edit configuration",
    file: "Download plan JSON",
    help: "Help",
    helpText:
      "Select a rack to see its levels and positions. Drag it along its aisle. Scroll to zoom and use the hand to pan.",
    doors: "Gates",
    language: "Language",
    edit: "Edit",
    plan: "Plan",
    example: "Example",
    rackUnits: "Per rack",
    mode: "Tools",
    levelHeight: "Level height",
  },
}
export type Copy = typeof strings.es
