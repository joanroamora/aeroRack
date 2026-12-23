import type { CameraPose, DronePovSnapshot, Vec3 } from "../domain/types"
import type { WarehouseScene3D } from "./WarehouseScene3D"

function normalizeAngle(rad: number): number {
  let a = rad
  while (a > Math.PI) a -= Math.PI * 2
  while (a < -Math.PI) a += Math.PI * 2
  return a
}

function lerpAngle(from: number, to: number, t: number): number {
  const diff = normalizeAngle(to - from)
  return normalizeAngle(from + diff * t)
}

/**
 * Smooth 60 FPS first-person camera controller driven by drone pose and active operation.
 */
export class CameraController {
  private pose: CameraPose = { x: 0, y: 0, z: 1, yaw: -Math.PI / 2, pitch: 0, fov: (72 * Math.PI) / 180 }
  private initialized = false
  private lastDroneId = ""
  private lastMoveYaw = -Math.PI / 2

  reset(): void {
    this.initialized = false
    this.lastDroneId = ""
  }

  private desiredPose(snapshot: DronePovSnapshot, scene: WarehouseScene3D): CameraPose {
    const [px, py, pz] = snapshot.position
    // Camera sits at least 0.65m above the floor when landed on the charging pad so the warehouse is visible.
    const camZ = Math.max(0.65, Math.min(scene.height - 0.25, pz))
    let yaw = this.lastMoveYaw
    let pitch = 0

    const target = snapshot.location ? scene.targets.get(snapshot.location) : undefined
    const isDocked =
      snapshot.activity === "idle" ||
      snapshot.activity === "queued" ||
      snapshot.activity === "charging" ||
      snapshot.activity === "blocked"

    if ((snapshot.activity === "inspecting" || snapshot.activity === "verifying") && target) {
      // Lock camera directly onto the rack cell or gate being scanned/verified.
      const [tx, ty, tz] = target.position
      const dx = tx - px
      const dy = ty - py
      const horiz = Math.hypot(dx, dy)
      if (horiz > 0.05) {
        yaw = Math.atan2(dy, dx)
        pitch = Math.max(-0.42, Math.min(0.42, Math.atan2(tz - camZ, horiz)))
      }
    } else if (isDocked) {
      // On the pad, face inward toward the warehouse center.
      yaw = Math.atan2(scene.depth / 2 - py, scene.width / 2 - px)
      pitch = 0.06
    } else if (snapshot.nextPosition) {
      const [nx, ny, nz] = snapshot.nextPosition
      const dx = nx - px
      const dy = ny - py
      const dz = nz - pz
      const horiz = Math.hypot(dx, dy)
      if (horiz > 0.04) {
        yaw = Math.atan2(dy, dx)
        this.lastMoveYaw = yaw
      }
      if (Math.abs(dz) > 0.08) {
        pitch = Math.max(-0.32, Math.min(0.32, Math.atan2(dz, Math.max(horiz, 1.5)) * 0.65))
      }
    } else if (target) {
      const [tx, ty] = target.position
      const dx = tx - px
      const dy = ty - py
      if (Math.hypot(dx, dy) > 0.05) {
        yaw = Math.atan2(dy, dx)
        this.lastMoveYaw = yaw
      }
    }

    return {
      x: px,
      y: py,
      z: camZ,
      yaw,
      pitch,
      fov: (72 * Math.PI) / 180,
    }
  }

  update(snapshot: DronePovSnapshot, scene: WarehouseScene3D, dtSeconds: number): CameraPose {
    const desired = this.desiredPose(snapshot, scene)
    const switchedDrone = snapshot.id !== this.lastDroneId
    const jumpDist = Math.hypot(
      desired.x - this.pose.x,
      desired.y - this.pose.y,
      desired.z - this.pose.z,
    )

    if (!this.initialized || switchedDrone || jumpDist > 2.5) {
      this.pose = { ...desired }
      this.initialized = true
      this.lastDroneId = snapshot.id
      this.lastMoveYaw = desired.yaw
      return this.pose
    }

    const posAlpha = Math.min(1, dtSeconds * 16)
    const rotAlpha = Math.min(1, dtSeconds * 10)
    this.pose = {
      x: this.pose.x + (desired.x - this.pose.x) * posAlpha,
      y: this.pose.y + (desired.y - this.pose.y) * posAlpha,
      z: this.pose.z + (desired.z - this.pose.z) * posAlpha,
      yaw: lerpAngle(this.pose.yaw, desired.yaw, rotAlpha),
      pitch: this.pose.pitch + (desired.pitch - this.pose.pitch) * rotAlpha,
      fov: desired.fov,
    }
    return this.pose
  }

  getScanTargetPoint(snapshot: DronePovSnapshot, scene: WarehouseScene3D): Vec3 | null {
    if (snapshot.activity !== "inspecting" && snapshot.activity !== "verifying") return null
    return scene.targets.get(snapshot.location)?.position ?? null
  }
}
