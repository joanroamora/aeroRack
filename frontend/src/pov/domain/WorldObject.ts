import type { Vec3 } from "./types"

export type Bounds2D = {
  minX: number
  minY: number
  maxX: number
  maxY: number
}

export type WorldObjectKind = "rack" | "gate" | "charger" | "drone" | "obstacle"

/**
 * Abstract base class for every 3D entity rendered in the warehouse PoV world.
 */
export abstract class WorldObject3D {
  readonly id: string
  readonly kind: WorldObjectKind
  readonly center: Vec3
  readonly radius: number

  constructor(id: string, kind: WorldObjectKind, center: Vec3, radius: number) {
    this.id = id
    this.kind = kind
    this.center = center
    this.radius = radius
  }

  abstract getBounds(): Bounds2D

  distanceSq2D(x: number, y: number): number {
    const dx = this.center[0] - x
    const dy = this.center[1] - y
    return dx * dx + dy * dy
  }

  isWithinRange(x: number, y: number, maxRange: number): boolean {
    const limit = maxRange + this.radius
    return this.distanceSq2D(x, y) <= limit * limit
  }
}
