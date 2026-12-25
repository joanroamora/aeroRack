import type { PovObstacleKind } from "../domain/types"
import type { PixelSurface } from "./TextureTemplate"
import { CargoTemplate } from "./templates/CargoTemplate"
import { ChargerTemplate } from "./templates/ChargerTemplate"
import { DroneSpriteTemplate } from "./templates/DroneSpriteTemplate"
import { FloorPalletTemplate } from "./templates/FloorPalletTemplate"
import { ForkliftSpriteTemplate } from "./templates/ForkliftSpriteTemplate"
import { GateTemplate } from "./templates/GateTemplate"
import { HazardBarrierTemplate } from "./templates/HazardBarrierTemplate"
import { HumanSpriteTemplate } from "./templates/HumanSpriteTemplate"
import { RackCellTemplate } from "./templates/RackCellTemplate"
import { WallTemplate } from "./templates/WallTemplate"

/**
 * Centralized OOP registry that lazily builds and caches all 16-bit procedural
 * textures and sprites so every PoV viewport reuses identical memory surfaces.
 */
export class AssetRegistry {
  private readonly cache = new Map<string, PixelSurface>()

  private memo(key: string, factory: () => PixelSurface): PixelSurface {
    const hit = this.cache.get(key)
    if (hit) return hit
    const built = factory()
    this.cache.set(key, built)
    return built
  }

  getWall(): PixelSurface {
    return this.memo("wall", () => new WallTemplate().build())
  }

  getRackBay(level: number, baySlot: 1 | 2 = 1): PixelSurface {
    return this.memo(`rack:${level}:${baySlot}`, () =>
      new RackCellTemplate(level, true, baySlot).build(),
    )
  }

  getCargoBay(
    level: number,
    kind: "box" | "bin",
    fillRatio: number,
    baySlot: 1 | 2 = 1,
  ): PixelSurface {
    const layers = fillRatio > 0.66 ? 3 : fillRatio > 0.33 ? 2 : 1
    return this.memo(`cargo:${level}:${kind}:${layers}:${baySlot}`, () =>
      new CargoTemplate(level, kind, layers, baySlot).build(),
    )
  }

  getGate(role: "receiving" | "dispatch"): PixelSurface {
    return this.memo(`gate:${role}`, () => new GateTemplate(role).build())
  }

  getCharger(): PixelSurface {
    return this.memo("charger", () => new ChargerTemplate().build())
  }

  getDroneSprite(phase: number, accentHex: string): PixelSurface {
    const p = phase % 2
    return this.memo(`drone:${p}:${accentHex}`, () =>
      new DroneSpriteTemplate(p, accentHex).build(),
    )
  }

  getObstacleSprite(kind: PovObstacleKind, phase: number): PixelSurface {
    const p = phase % 2
    if (kind === "human") {
      return this.memo(`obs:human:${p}`, () => new HumanSpriteTemplate(p).build())
    }
    if (kind === "forklift") {
      return this.memo(`obs:forklift:${p}`, () => new ForkliftSpriteTemplate(p).build())
    }
    if (kind === "pallet_floor") {
      return this.memo("obs:pallet", () => new FloorPalletTemplate().build())
    }
    return this.memo(`obs:barrier:${p}`, () => new HazardBarrierTemplate(p).build())
  }
}

export const sharedAssets = new AssetRegistry()
