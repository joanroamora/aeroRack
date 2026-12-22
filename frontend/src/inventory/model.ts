import type { Moves, Plan } from "../model"

export type Scenario = { seed: number; occupancy: number; discrepancies: number }
export type Action = "receive" | "putaway" | "transfer" | "dispatch"
export type Command = {
  action: Action
  source: string
  destination: string
  post_wms: boolean
  sku?: string
  packs?: number
}
export type Layer = "physical" | "wms"
export type SKU = {
  id: string
  es: string
  en: string
  barcode: string
  packaging: "box" | "bin"
  units_per_pack: number
  width: number
  depth: number
  height: number
  capacity: number
  per_layer: number
}
export type Item = { id: string; sku: string; barcode: string; packs: number }
export type Ledger = { revision: number; slots: Record<string, Item> }
export type Difference = "missing" | "extra" | "identity" | "product" | "quantity"
export type Stock = {
  version: number
  scenario: Scenario
  catalog: Record<string, SKU>
  physical: Ledger
  wms: Ledger
  differences: Record<string, Difference>
  events: (Command & { item: Item; sequence: number; time_s: number; wms_revision: number })[]
  commands: Command[]
  adjustments: {
    after: number
    revision: number
    approved: true
    changes: Record<string, Item | null>
  }[]
}

export async function simulate(
  plan: Plan,
  moves: Moves,
  scenario: Scenario,
  commands: Command[],
  adjustments: Stock["adjustments"] = [],
): Promise<Stock> {
  const response = await fetch("/api/inventory/simulate", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ config: plan.config, moves, scenario, commands, adjustments }),
    signal: AbortSignal.timeout(30000),
  })
  if (response.status === 422) {
    const detail = (await response.json()).detail
    throw new Error(detail?.code ?? "parameters")
  }
  if (!response.ok) throw new Error("offline")
  return { ...(await response.json()), commands }
}

export const stockText = {
  es: {
    inventory: "Inventario",
    emptyState:
      "Genera mercancía para las posiciones del plano actual o empieza con una bodega vacía.",
    seed: "Semilla",
    shuffle: "Cambiar semilla",
    occupancy: "Ocupación inicial",
    induced: "Discrepancias iniciales",
    seedInfo: "La misma semilla y los mismos parámetros reproducen el inventario inicial.",
    clear: "Empezar sin mercancía",
    replace: "Se reemplazará el inventario y su historial de movimientos. ¿Continuar?",
    clearPlan:
      "Al generar otro plano se borrarán el inventario, los movimientos y los ajustes manuales. ¿Continuar?",
    regenerate: "Cambiar escenario",
    pending:
      "Hay cambios pendientes en el plano. Genera la bodega antes de iniciar otro escenario.",
    physical: "Físico",
    wms: "WMS",
    occupied: "Ocupadas",
    free: "Libres",
    occupiedKey: "Con carga",
    differences: "Diferencias",
    missing: "Faltante físico",
    extra: "Sin registro WMS",
    identity: "Pallet distinto",
    product: "SKU distinto",
    quantity: "Cantidad distinta",
    match: "Coincide",
    load: "Pallet",
    box: "Cajas",
    bin: "Contenedores",
    units: "Unidades",
    empty: "Vacía",
    gateEmpty: "Puerta libre",
    dims: "Dimensiones por empaque",
    volume: "Volumen de mercancía",
    label: "Etiqueta simulada",
    staged: "En recepción",
    operations: "Operaciones",
    receive: "Recibir",
    putaway: "Almacenar",
    transfer: "Trasladar",
    dispatch: "Despachar",
    history: "Movimientos",
    from: "Origen",
    to: "Destino",
    confirm: "Confirmar",
    cancel: "Cancelar",
    approve: "Registrar también en el WMS",
    onlyPhysical: "Solo cambiará el inventario físico.",
    posted: "Físico y WMS",
    noReceipt: "Configura al menos una puerta de recepción.",
    noDispatch: "Configura al menos una puerta de despacho.",
    noSource: "No hay pallets almacenados.",
    full: "No hay posiciones libres.",
    noPutaway: "Recibe primero un pallet.",
    gatesBusy: "Todas las puertas de recepción están ocupadas.",
    pick: "También puedes elegir una posición libre en el plano.",
    pickSource: "Selecciona un pallet en el plano o en la lista.",
    packages: "Empaques",
    maximum: "Máx.",
    emptyLog: "Aún no hay movimientos.",
    noDifferences: "El inventario físico y el WMS coinciden.",
    diagnostic: "Comparación de simulación",
    showMore: "Ver más",
    change: "Cambiar",
    wms_source:
      "El WMS no tiene ese pallet en el origen. Revisa el registro o realiza solo el movimiento físico.",
    wms_occupied:
      "El destino está ocupado en el WMS. Elige otro destino o realiza solo el movimiento físico.",
    parameters: "Revisa los números, la capacidad y la cantidad de discrepancias.",
    offline: "No se pudo completar la operación. Verifica la conexión local.",
    maxEvents: "Se alcanzaron 1.000 movimientos. Exporta y genera otro escenario.",
    unitsPerPack: "unid. por empaque",
    loadHeight: "Altura de carga",
    sim: "Tiempo virtual",
    gates: "Puertas de recepción",
    goBack: "Volver al inventario",
    noItem: "Sin mercancía",
    location: "Posición",
    contents: "Contenido",
    positionNote: "Elige una posición del plano para ver su etiqueta y comparar ambos registros.",
  },
  en: {
    inventory: "Inventory",
    emptyState: "Generate stock for the current layout or start with an empty warehouse.",
    seed: "Seed",
    shuffle: "Change seed",
    occupancy: "Initial occupancy",
    induced: "Initial discrepancies",
    seedInfo: "Reuse the same seed and settings to reproduce the initial stock.",
    clear: "Start empty",
    replace: "Replace the current inventory and movement history?",
    clearPlan:
      "Regenerating the plan will clear stock, movement history and manual adjustments. Continue?",
    regenerate: "Change scenario",
    pending: "The layout has pending edits. Generate the warehouse before starting a new scenario.",
    physical: "Physical",
    wms: "WMS",
    occupied: "Occupied",
    free: "Free",
    occupiedKey: "Loaded",
    differences: "Differences",
    missing: "Physically missing",
    extra: "No WMS record",
    identity: "Different pallet",
    product: "Different SKU",
    quantity: "Different quantity",
    match: "Match",
    load: "Pallet",
    box: "Boxes",
    bin: "Containers",
    units: "Units",
    empty: "Empty",
    gateEmpty: "Available gate",
    dims: "Dimensions per pack",
    volume: "Cargo volume",
    label: "Simulated label",
    staged: "At receiving",
    operations: "Operations",
    receive: "Receive",
    putaway: "Put away",
    transfer: "Transfer",
    dispatch: "Dispatch",
    history: "Movements",
    from: "Source",
    to: "Destination",
    confirm: "Confirm",
    cancel: "Cancel",
    approve: "Also post to WMS",
    onlyPhysical: "Only physical stock will change.",
    posted: "Physical and WMS",
    noReceipt: "Add at least one receiving gate.",
    noDispatch: "Add at least one shipping gate.",
    noSource: "There are no stored pallets.",
    full: "No free positions.",
    noPutaway: "Receive a pallet first.",
    gatesBusy: "All receiving gates are occupied.",
    pick: "You can also select a free position on the plan.",
    pickSource: "Choose a pallet on the plan or from the list.",
    packages: "Packs",
    maximum: "Max.",
    emptyLog: "No movements yet.",
    noDifferences: "Physical and WMS stock match.",
    diagnostic: "Simulation comparison",
    showMore: "Show more",
    change: "Change",
    wms_source:
      "WMS does not have this pallet at the source. Review it or perform a physical-only move.",
    wms_occupied: "Destination occupied in WMS. Pick another slot or perform a physical-only move.",
    parameters: "Check numeric settings, capacity and discrepancy count.",
    offline: "Operation failed. Check the local connection.",
    maxEvents: "1,000 movement limit reached. Export and start another scenario.",
    unitsPerPack: "units per pack",
    loadHeight: "Load height",
    sim: "Virtual time",
    gates: "Receiving gates",
    goBack: "Back to inventory",
    noItem: "No stock",
    location: "Location",
    contents: "Contents",
    positionNote: "Choose a position to inspect its label and compare both records.",
  },
}
export type StockCopy = typeof stockText.es
