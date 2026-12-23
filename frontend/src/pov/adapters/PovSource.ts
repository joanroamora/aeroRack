import type { PovSceneInput } from "../domain/types"
import type { WarehouseScene3D } from "../scene/WarehouseScene3D"

export type PovDroneOption = {
  id: string
  label: string
}

/**
 * Abstract OOP adapter contract connecting any drone simulation (Fleet, Mission, etc.)
 * to the reusable 16-bit PoV Vision renderer.
 */
export abstract class PovTelemetrySource {
  abstract getDroneOptions(): PovDroneOption[]
  abstract getActiveDroneId(): string
  abstract selectDrone(id: string): void
  abstract getSceneInput(scene: WarehouseScene3D): PovSceneInput | null
}
