import type { Stock } from "../../inventory/model"
import type { Plan, Rect } from "../../model"
import { ChargerEntity } from "../domain/ChargerEntity"
import { GateEntity } from "../domain/GateEntity"
import { RackEntity } from "../domain/RackEntity"
import type { CargoVisual, Vec3 } from "../domain/types"
import { SpatialIndex } from "./SpatialIndex"

export type TargetLookup = {
  position: Vec3
  kind: "rack" | "gate" | "aisle" | "station"
}

/**
 * Dynamic 3D warehouse world constructed from any Plan configuration and physical stock.
 * Never reads WMS records or diagnostic difference maps (honors observation boundary).
 */
export class WarehouseScene3D {
  readonly width: number
  readonly depth: number
  readonly height: number
  readonly horizontal: boolean
  readonly racks: RackEntity[]
  readonly gates: GateEntity[]
  readonly chargers: ChargerEntity[]
  readonly aisles: Rect[]
  readonly rackIndex: SpatialIndex<RackEntity>
  readonly targets = new Map<string, TargetLookup>()

  constructor(plan: Plan, stock?: Stock) {
    const c = plan.config
    this.width = c.width
    this.depth = c.depth
    this.height = c.height
    this.horizontal = c.orientation === "horizontal"
    this.aisles = plan.aisles
    this.rackIndex = new SpatialIndex<RackEntity>(8)

    const cargoLookup = (slotId: string): CargoVisual | null => {
      // Only physical inventory is observable by the drone's camera.
      const item = stock?.physical.slots[slotId]
      if (!item || !stock) return null
      const sku = stock.catalog[item.sku]
      if (!sku) return null
      return {
        packaging: sku.packaging,
        fillRatio: Math.min(1, Math.max(0.15, item.packs / sku.capacity)),
        barcode: item.barcode,
      }
    }

    this.racks = plan.racks.map((rack) => {
      const entity = new RackEntity(rack, c, cargoLookup)
      this.rackIndex.insert(entity)
      for (const bay of entity.bays) {
        this.targets.set(bay.id, {
          position: [bay.centerX, bay.centerY, bay.centerZ],
          kind: "rack",
        })
      }
      return entity
    })

    this.gates = plan.gates.map((gate) => {
      const entity = new GateEntity(gate, this.horizontal, c.height)
      this.targets.set(gate.id, {
        position: [(entity.x0 + entity.x1) / 2, (entity.y0 + entity.y1) / 2, Math.min(1.8, entity.height * 0.5)],
        kind: "gate",
      })
      return entity
    })

    this.chargers = plan.stations.map((station) => {
      const entity = new ChargerEntity(station)
      this.targets.set(station.id, {
        position: entity.center,
        kind: "station",
      })
      return entity
    })

    plan.aisles.forEach((aisle, idx) => {
      const key = "AISLE-" + String(idx + 1).padStart(2, "0")
      this.targets.set(key, {
        position: [aisle.x + aisle.w / 2, aisle.y + aisle.h / 2, Math.min(c.height / 2, 2.5)],
        kind: "aisle",
      })
    })
  }

  isInsideAisle(x: number, y: number): boolean {
    for (const a of this.aisles) {
      if (x >= a.x && x <= a.x + a.w && y >= a.y && y <= a.y + a.h) return true
    }
    return false
  }

  queryVisibleRacks(x: number, y: number, viewDistance: number): RackEntity[] {
    return this.rackIndex.queryRange(x, y, viewDistance)
  }
}
