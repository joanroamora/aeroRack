import type { PovObstacle } from "./types"
import { WorldObject3D, type Bounds2D } from "./WorldObject"

/**
 * OOP 3D entity representing a live aisle obstacle rendered inside the 16-bit PoV scene.
 */
export class ObstacleEntity extends WorldObject3D {
  readonly obstacleKind: PovObstacle["kind"]
  readonly worldWidth: number
  readonly worldHeight: number
  readonly forbidOverflight: boolean

  constructor(obstacle: PovObstacle, center: [number, number, number]) {
    const worldWidth =
      obstacle.kind === "human"
        ? 0.9
        : obstacle.kind === "pallet_floor"
          ? 1.5
          : obstacle.kind === "forklift"
            ? 1.9
            : 2.2
    super(obstacle.id, "obstacle", center, worldWidth * 0.6)
    this.obstacleKind = obstacle.kind
    this.worldWidth = worldWidth
    this.worldHeight = obstacle.heightM
    this.forbidOverflight = obstacle.forbidOverflight
  }

  getBounds(): Bounds2D {
    const [x, y] = this.center
    return {
      minX: x - this.radius,
      minY: y - this.radius,
      maxX: x + this.radius,
      maxY: y + this.radius,
    }
  }
}
