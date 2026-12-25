import { display, type Language, type Unit } from "../../model"
import type { CameraPose, DronePovSnapshot } from "../domain/types"
import { povText } from "./text"

function compassLabel(yawRad: number): string {
  // In AeroRack coordinates: -Y is North (0°), +X is East (90°), +Y is South (180°), -X is West (270°)
  const deg = (Math.round(((yawRad * 180) / Math.PI + 90) % 360) + 360) % 360
  const dirs = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"]
  const dir = dirs[Math.round(deg / 45) % 8]
  return `${dir} ${String(deg).padStart(3, "0")}°`
}

/**
 * Renders the crisp retro drone-camera tactical HUD overlay onto the PoV canvas.
 */
export class HudRenderer {
  render(
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    pose: CameraPose,
    snapshot: DronePovSnapshot,
    language: Language,
    unit: Unit,
  ): void {
    const t = povText(language)
    ctx.save()
    ctx.font = "bold 9px monospace"
    ctx.textBaseline = "middle"

    // Top telemetry strip
    ctx.fillStyle = "rgba(11, 20, 34, 0.72)"
    ctx.fillRect(0, 0, width, 16)

    // Recording dot + Drone ID + Task
    ctx.fillStyle = snapshot.occluded
      ? "#ff5566"
      : snapshot.activity === "inspecting" || snapshot.activity === "verifying"
        ? "#ffd147"
        : "#45e8b0"
    ctx.fillRect(5, 5, 5, 5)

    ctx.fillStyle = "#eef6ff"
    const headerLeft = `${snapshot.id} · ${snapshot.stateLabel.toUpperCase()}`
    ctx.fillText(headerLeft, 14, 8)

    // Compass heading centered
    const hdg = compassLabel(pose.yaw)
    ctx.fillStyle = "#9ac2eb"
    const hdgW = ctx.measureText(hdg).width
    ctx.fillText(hdg, (width - hdgW) / 2, 8)

    // Right SIM tag + level pill
    const rightTag = snapshot.level ? `${t.levelShort}${snapshot.level} · ${t.sim}` : t.sim
    const rightW = ctx.measureText(rightTag).width
    ctx.fillStyle = "#b9d5f4"
    ctx.fillText(rightTag, width - rightW - 5, 8)

    // Subtle center crosshair when navigating/patrolling
    if (
      !snapshot.occluded &&
      snapshot.activity !== "inspecting" &&
      snapshot.activity !== "verifying"
    ) {
      const cx = Math.floor(width / 2)
      const cy = Math.floor(height / 2)
      ctx.fillStyle = "rgba(186, 247, 213, 0.65)"
      ctx.fillRect(cx - 5, cy, 3, 1)
      ctx.fillRect(cx + 3, cy, 3, 1)
      ctx.fillRect(cx, cy - 5, 1, 3)
      ctx.fillRect(cx, cy + 3, 1, 3)
    }

    // Command center status banner (RTH or active aisle obstacle policy)
    if (snapshot.banner && !snapshot.occluded) {
      const bg =
        snapshot.banner.severity === "critical"
          ? "rgba(155, 24, 38, 0.86)"
          : snapshot.banner.severity === "warning"
            ? "rgba(162, 92, 12, 0.86)"
            : "rgba(16, 84, 128, 0.82)"
      const border =
        snapshot.banner.severity === "critical"
          ? "#ff7c8a"
          : snapshot.banner.severity === "warning"
            ? "#ffd166"
            : "#6ecbff"
      const textW = ctx.measureText(snapshot.banner.text).width
      const boxW = Math.min(width - 12, textW + 14)
      const boxX = (width - boxW) / 2
      ctx.fillStyle = bg
      ctx.fillRect(boxX, 19, boxW, 14)
      ctx.strokeStyle = border
      ctx.lineWidth = 1
      ctx.strokeRect(boxX + 0.5, 19.5, boxW - 1, 13)
      ctx.fillStyle = "#ffffff"
      ctx.fillText(snapshot.banner.text, (width - textW) / 2, 26)
    }

    // Occlusion alert banner in center
    if (snapshot.occluded) {
      ctx.fillStyle = "rgba(130, 20, 36, 0.85)"
      ctx.fillRect(36, height / 2 - 11, width - 72, 22)
      ctx.strokeStyle = "#ff7c8a"
      ctx.lineWidth = 1
      ctx.strokeRect(36.5, height / 2 - 10.5, width - 73, 21)
      ctx.fillStyle = "#ffffff"
      const msgW = ctx.measureText(t.occluded).width
      ctx.fillText(t.occluded, (width - msgW) / 2, height / 2)
    }

    // Bottom telemetry strip
    ctx.fillStyle = "rgba(11, 20, 34, 0.78)"
    ctx.fillRect(0, height - 17, width, 17)

    const altStr = `${t.altitude} ${display(snapshot.position[2], unit)}${unit}`
    const locStr = snapshot.locationLabel ? `${t.target} ${snapshot.locationLabel}` : ""
    const batStr = `${t.battery} ${Math.round(snapshot.pct)}%`
    const elec = snapshot.electrical
    const elecStr = elec ? ` ${Math.round(elec.powerW)}W ${elec.voltageV.toFixed(1)}V` : ""

    ctx.fillStyle = "#d9ebff"
    ctx.fillText(altStr, 6, height - 8)
    if (locStr) {
      ctx.fillStyle = "#ffd66b"
      ctx.fillText(locStr, 80, height - 8)
    }
    const rightBottom = batStr + elecStr
    const rbW = ctx.measureText(rightBottom).width
    ctx.fillStyle = snapshot.pct <= 25 ? "#ff7b6b" : "#7ff2c2"
    ctx.fillText(rightBottom, width - rbW - 6, height - 8)

    ctx.restore()
  }
}
