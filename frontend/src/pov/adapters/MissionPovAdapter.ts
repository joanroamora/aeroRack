import { formatLocation } from "../../fleet/model"
import type { Mission, Step } from "../../mission/model"
import { copy } from "../../mission/text"
import type { Language } from "../../model"
import type { NeighborDrone, PovActivity, PovSceneInput, Vec3 } from "../domain/types"
import type { WarehouseScene3D } from "../scene/WarehouseScene3D"
import { PovTelemetrySource, type PovDroneOption } from "./PovSource"

function nextMissionWaypoint(path: Step[] | undefined, seqLimit: number, current: Vec3): Vec3 | null {
  if (!path || path.length < 2) return null
  const idx = path.findIndex((s) => s.seq > seqLimit)
  if (idx < 0) return null
  for (let i = idx; i < path.length; i++) {
    const pos = path[i].position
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

function mapMissionActivity(state: Step["state"], task: Step["task"]): PovActivity {
  if (state === "SCANNING" || state === "PROCESSING") {
    if (task === "gate_verification") return "verifying"
    if (task === "aisle_patrol") return "patrolling"
    return "inspecting"
  }
  if (state === "RETURNING") return "returning"
  if (state === "CHARGING") return "charging"
  if (state === "QUEUED" || state === "WAITING") return "queued"
  if (state === "NAVIGATING" || state === "ASSIGNED") return "transit"
  return "idle"
}

/**
 * Connects the Mission simulation (inspection + zone checks + synthetic occlusion) to the PoV viewer.
 */
export class MissionPovAdapter extends PovTelemetrySource {
  private readonly mission: Mission
  private readonly language: Language

  constructor(mission: Mission, language: Language) {
    super()
    this.mission = mission
    this.language = language
  }

  getDroneOptions(): PovDroneOption[] {
    return this.mission.frames.map((f) => ({ id: f.id, label: f.id }))
  }

  getActiveDroneId(): string {
    return this.mission.tracked?.id ?? this.mission.frames[0]?.id ?? ""
  }

  selectDrone(id: string): void {
    if (!this.mission.followEvent) {
      this.mission.select(id)
    }
  }

  getSceneInput(scene: WarehouseScene3D): PovSceneInput | null {
    const frame = this.mission.tracked ?? this.mission.frames[0]
    if (!frame || !frame.position) return null
    const t = copy(this.language)
    const pos: Vec3 = [frame.position[0], frame.position[1], frame.position[2]]
    const activity = mapMissionActivity(frame.state, frame.task)
    const path = this.mission.paths.get(frame.id)
    const activeSeq = this.mission.active?.seq ?? 0

    // Reflect synthetic occlusion coherently when the active reading for this slot is occluded.
    const latestObs = frame.location ? this.mission.latest.get(frame.location) : undefined
    const occluded =
      (frame.state === "PROCESSING" || this.mission.phase === "review") &&
      latestObs?.drone === frame.id &&
      latestObs?.evidence.scene === "occluded"

    const neighbors: NeighborDrone[] = this.mission.frames
      .filter((other) => other.id !== frame.id && other.position.length === 3)
      .map((other) => ({
        id: other.id,
        position: [other.position[0], other.position[1], Math.max(0.35, other.position[2])],
        state: other.state,
        focused: false,
        colorHex: other.state === "SCANNING" ? "#ffd147" : "#45dcf5",
      }))

    const scanActive = activity === "inspecting" || activity === "verifying"
    const scanTarget =
      scanActive && frame.location ? (scene.targets.get(frame.location)?.position ?? null) : null
    const scanColor = activity === "verifying" ? "#45e8b0" : "#ffd147"

    return {
      active: {
        id: frame.id,
        model: frame.id,
        position: pos,
        nextPosition: nextMissionWaypoint(path, activeSeq, pos),
        state: frame.state,
        stateLabel: t[frame.state],
        taskLabel: frame.task ? t[frame.task] : t.rack_inspection,
        activity,
        location: frame.location,
        locationLabel: formatLocation(frame.location, this.language),
        level: frame.target_level,
        pct: frame.pct,
        occluded,
        electrical:
          frame.power_w !== undefined &&
          frame.voltage_v !== undefined &&
          frame.current_a !== undefined &&
          frame.temp_c !== undefined
            ? {
                powerW: frame.power_w,
                voltageV: frame.voltage_v,
                currentA: frame.current_a,
                tempC: frame.temp_c,
                sohPct: frame.soh_pct ?? 100,
                autonomyS: frame.autonomy_s ?? 0,
              }
            : undefined,
      },
      neighbors,
      scanTarget,
      scanColor,
      scanActive,
      simTimeS: this.mission.time,
      playing: this.mission.phase === "running",
    }
  }
}
