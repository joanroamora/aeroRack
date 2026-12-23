import type { Plan } from "../../model"
import { WorldObject3D, type Bounds2D } from "./WorldObject"

type PlanGate = Plan["gates"][number]

/**
 * OOP 3D entity for a warehouse receiving (IN) or shipping (OUT) dock gate.
 */
export class GateEntity extends WorldObject3D {
  readonly role: "receiving" | "dispatch"
  readonly x0: number
  readonly y0: number
  readonly x1: number
  readonly y1: number
  readonly height: number
  readonly rect: PlanGate["rect"]

  constructor(gate: PlanGate, horizontal: boolean, warehouseHeight: number) {
    const r = gate.rect
    const doorHeight = Math.min(warehouseHeight * 0.72, 3.6)
    super(
      gate.id,
      "gate",
      [r.x + r.w / 2, r.y + r.h / 2, doorHeight / 2],
      Math.hypot(r.w / 2, r.h / 2),
    )
    this.role = gate.role
    this.rect = r
    this.height = doorHeight
    if (!horizontal) {
      // Receiving sits on bottom wall (maxY), dispatch sits on top wall (minY).
      const wallY = gate.role === "receiving" ? r.y + r.h - 0.06 : r.y + 0.06
      this.x0 = r.x
      this.y0 = wallY
      this.x1 = r.x + r.w
      this.y1 = wallY
    } else {
      const wallX = gate.role === "receiving" ? r.x + r.w - 0.06 : r.x + 0.06
      this.x0 = wallX
      this.y0 = r.y
      this.x1 = wallX
      this.y1 = r.y + r.h
    }
  }

  getBounds(): Bounds2D {
    const r = this.rect
    return { minX: r.x, minY: r.y, maxX: r.x + r.w, maxY: r.y + r.h }
  }
}
