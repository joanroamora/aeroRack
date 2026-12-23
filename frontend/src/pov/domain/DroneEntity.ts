import type { NeighborDrone } from "./types"
import { WorldObject3D, type Bounds2D } from "./WorldObject"

/**
 * OOP 3D dynamic entity representing a neighboring drone visible in the PoV feed.
 */
export class DroneEntity extends WorldObject3D {
  readonly state: string
  readonly focused: boolean
  readonly colorHex: string

  constructor(neighbor: NeighborDrone) {
    super(neighbor.id, "drone", neighbor.position, 0.45)
    this.state = neighbor.state
    this.focused = neighbor.focused
    this.colorHex = neighbor.colorHex
  }

  getBounds(): Bounds2D {
    const [x, y] = this.center
    return { minX: x - 0.45, minY: y - 0.45, maxX: x + 0.45, maxY: y + 0.45 }
  }
}
