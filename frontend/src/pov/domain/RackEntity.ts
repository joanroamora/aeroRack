import type { Config, Rack } from "../../model"
import type { CargoVisual } from "./types"
import { WorldObject3D, type Bounds2D } from "./WorldObject"

export type RackBay3D = {
  id: string
  level: number
  bay: number
  slot: 1 | 2
  column: number
  // Segment along the rack face visible from its assigned aisle.
  x0: number
  y0: number
  x1: number
  y1: number
  // Back edge of the bay for side/end caps and depth.
  bx0: number
  by0: number
  bx1: number
  by1: number
  zBottom: number
  zTop: number
  centerX: number
  centerY: number
  centerZ: number
  cargo: CargoVisual | null
}

/**
 * OOP 3D representation of a selective warehouse rack with all storage levels and bays.
 */
export class RackEntity extends WorldObject3D {
  readonly rack: Rack
  readonly bays: RackBay3D[]
  readonly totalHeight: number
  readonly horizontal: boolean
  readonly faceNormalX: number
  readonly faceNormalY: number

  constructor(
    rack: Rack,
    config: Config,
    cargoLookup: (slotId: string) => CargoVisual | null,
  ) {
    const r = rack.rect
    const totalHeight = config.levels * config.level_pitch
    const radius = Math.hypot(r.w / 2, r.h / 2)
    super(rack.id, "rack", [r.x + r.w / 2, r.y + r.h / 2, totalHeight / 2], radius)
    this.rack = rack
    this.totalHeight = totalHeight
    this.horizontal = config.orientation === "horizontal"
    // side === -1 sits on the negative side of the aisle, so its front face points +cross.
    // side === +1 sits on the positive side of the aisle, so its front face points -cross.
    this.faceNormalX = this.horizontal ? 0 : -rack.side
    this.faceNormalY = this.horizontal ? -rack.side : 0
    this.bays = this.buildBays(config, cargoLookup)
  }

  private buildBays(
    config: Config,
    cargoLookup: (slotId: string) => CargoVisual | null,
  ): RackBay3D[] {
    const r = this.rack.rect
    const pitch = config.pallet_width + config.slot_gap
    const bays: RackBay3D[] = []
    for (const level of this.rack.levels) {
      const zBottom = (level.number - 1) * config.level_pitch
      const zTop = level.number * config.level_pitch
      for (let col = 0; col < level.locations.length; col++) {
        const loc = level.locations[col]
        const s0 = col * pitch
        const s1 = (col + 1) * pitch
        let x0: number, y0: number, x1: number, y1: number
        let bx0: number, by0: number, bx1: number, by1: number
        if (!this.horizontal) {
          // Vertical aisle: face runs along Y; front X depends on rack.side
          const frontX = this.rack.side < 0 ? r.x + r.w : r.x
          const backX = this.rack.side < 0 ? r.x : r.x + r.w
          x0 = frontX
          x1 = frontX
          y0 = r.y + s0
          y1 = r.y + s1
          bx0 = backX
          bx1 = backX
          by0 = y0
          by1 = y1
        } else {
          // Horizontal aisle: face runs along X; front Y depends on rack.side
          const frontY = this.rack.side < 0 ? r.y + r.h : r.y
          const backY = this.rack.side < 0 ? r.y : r.y + r.h
          x0 = r.x + s0
          x1 = r.x + s1
          y0 = frontY
          y1 = frontY
          bx0 = x0
          bx1 = x1
          by0 = backY
          by1 = backY
        }
        bays.push({
          id: loc.id,
          level: level.number,
          bay: loc.bay,
          slot: loc.slot === 2 ? 2 : 1,
          column: col + 1,
          x0,
          y0,
          x1,
          y1,
          bx0,
          by0,
          bx1,
          by1,
          zBottom,
          zTop,
          centerX: loc.x,
          centerY: loc.y,
          centerZ: zBottom + config.level_pitch / 2,
          cargo: cargoLookup(loc.id),
        })
      }
    }
    return bays
  }

  getBounds(): Bounds2D {
    const r = this.rack.rect
    return { minX: r.x, minY: r.y, maxX: r.x + r.w, maxY: r.y + r.h }
  }
}
