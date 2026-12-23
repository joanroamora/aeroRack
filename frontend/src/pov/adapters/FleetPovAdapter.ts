import { formatLocation, type Fleet, type Frame } from "../../fleet/model"
import { fleetText } from "../../fleet/text"
import type { Language } from "../../model"
import type { NeighborDrone, PovActivity, PovSceneInput, Vec3 } from "../domain/types"
import type { WarehouseScene3D } from "../scene/WarehouseScene3D"
import { PovTelemetrySource, type PovDroneOption } from "./PovSource"

function nextWaypoint(frames: Frame[] | undefined, timeS: number, current: Vec3): Vec3 | null {
  if (!frames || frames.length < 2) return null
  const idx = frames.findIndex((f) => f.at_s > timeS)
  if (idx < 0) return null
  for (let i = idx; i < frames.length; i++) {
    const pos = frames[i].position
    if (!pos) continue
    if (
      Math.abs(pos[0] - current[0]) > 0.02 ||
      Math.abs(pos[1] - current[1]) > 0.02 ||
      Math.abs(pos[2] - current[2]) > 0.02
    ) {
      return [pos[0], pos[1], pos[2]]
    }
  }
  return null
}

function mapFleetActivity(state: Frame["state"], activity: string | undefined): PovActivity {
  if (activity === "inspecting") return "inspecting"
  if (activity === "verifying") return "verifying"
  if (activity === "patrolling") return "patrolling"
  if (activity === "transit") return "transit"
  if (state === "RETURNING") return "returning"
  if (state === "CHARGING") return "charging"
  if (state === "QUEUED") return "queued"
  if (state === "BLOCKED") return "blocked"
  if (state === "OUTBOUND" || state === "FLYING") return "transit"
  return "idle"
}

/**
 * Connects the Fleet (battery & task cycle) simulation to the reusable 16-bit PoV viewer.
 */
export class FleetPovAdapter extends PovTelemetrySource {
  private readonly fleet: Fleet
  private readonly language: Language

  constructor(fleet: Fleet, language: Language) {
    super()
    this.fleet = fleet
    this.language = language
  }

  getDroneOptions(): PovDroneOption[] {
    return this.fleet.rows.map((r) => ({ id: r.id, label: `${r.id} · ${r.model.model}` }))
  }

  getActiveDroneId(): string {
    return this.fleet.rows[this.fleet.selected]?.id ?? ""
  }

  selectDrone(id: string): void {
    const idx = this.fleet.rows.findIndex((r) => r.id === id)
    if (idx >= 0) this.fleet.select(idx)
  }

  getSceneInput(scene: WarehouseScene3D): PovSceneInput | null {
    const row = this.fleet.rows[this.fleet.selected]
    if (!row || !row.frame.position) return null
    const t = fleetText[this.language]
    const f = row.frame
    const pos: Vec3 = [f.position![0], f.position![1], f.position![2]]
    const activity = mapFleetActivity(f.state, f.activity)
    const stateLabel =
      f.state === "FLYING" && f.activity && f.activity in t
        ? t[f.activity as keyof typeof t]
        : t[f.state]

    const neighbors: NeighborDrone[] = this.fleet.rows
      .filter((other) => other.id !== row.id && other.frame.position !== null)
      .map((other) => ({
        id: other.id,
        position: [
          other.frame.position![0],
          other.frame.position![1],
          Math.max(0.35, other.frame.position![2]),
        ],
        state: other.frame.state,
        focused: false,
        colorHex: other.frame.state === "FLYING" ? "#ff9930" : "#5e90e6",
      }))

    const scanActive = activity === "inspecting" || activity === "verifying"
    const scanTarget = scanActive && f.location ? (scene.targets.get(f.location)?.position ?? null) : null
    const scanColor = activity === "verifying" ? "#45e8b0" : "#ffd147"

    return {
      active: {
        id: row.id,
        model: row.model.model,
        position: pos,
        nextPosition: nextWaypoint(row.result?.frames, this.fleet.time, pos),
        state: f.state,
        stateLabel,
        taskLabel: t[row.setup.task],
        activity,
        location: f.location ?? "",
        locationLabel: formatLocation(f.location, this.language),
        level: f.level ?? null,
        pct: f.pct,
        occluded: false,
        electrical:
          f.power_w !== undefined &&
          f.voltage_v !== undefined &&
          f.current_a !== undefined &&
          f.temp_c !== undefined
            ? {
                powerW: f.power_w,
                voltageV: f.voltage_v,
                currentA: f.current_a,
                tempC: f.temp_c,
                sohPct: row.result?.health?.soh_pct ?? 100,
                autonomyS: f.autonomy_s ?? 0,
              }
            : undefined,
      },
      neighbors,
      scanTarget,
      scanColor,
      scanActive,
      simTimeS: this.fleet.time,
      playing: this.fleet.playing,
    }
  }
}
