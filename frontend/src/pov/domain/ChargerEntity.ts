import type { Plan } from "../../model"
import { WorldObject3D, type Bounds2D } from "./WorldObject"

type PlanStation = Plan["stations"][number]

/**
 * OOP 3D entity for a drone charging station pad and dock kiosk.
 */
export class ChargerEntity extends WorldObject3D {
  readonly capacity: number
  readonly rect: PlanStation["rect"]
  readonly height = 1.4

  constructor(station: PlanStation) {
    const r = station.rect
    super(
      station.id,
      "charger",
      [r.x + r.w / 2, r.y + r.h / 2, 0.7],
      Math.hypot(r.w / 2, r.h / 2),
    )
    this.capacity = station.capacity
    this.rect = r
  }

  getBounds(): Bounds2D {
    const r = this.rect
    return { minX: r.x, minY: r.y, maxX: r.x + r.w, maxY: r.y + r.h }
  }
}
