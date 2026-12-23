import { hexToAbgr, POV_PALETTE } from "../palette"
import { SpriteTemplate } from "../SpriteTemplate"

/**
 * 16-bit multirotor quadcopter sprite seen in-flight by another drone's PoV camera.
 * Supports alternating rotor blur frames for lively propeller animation.
 */
export class DroneSpriteTemplate extends SpriteTemplate {
  private readonly rotorPhase: number
  private readonly accentHex: string

  constructor(rotorPhase: number, accentHex: string) {
    super(28, 16)
    this.rotorPhase = rotorPhase
    this.accentHex = accentHex
  }

  protected paint(): void {
    const accent = hexToAbgr(this.accentHex)
    const metal = hexToAbgr("#9db4cc")
    const dark = POV_PALETTE.ink
    const rotor = this.rotorPhase % 2 === 0 ? hexToAbgr("#d9e9fb") : hexToAbgr("#7d9ab8")

    // Left & right propeller discs
    const rxOffset = this.rotorPhase % 2 === 0 ? 0 : 1
    this.fillRect(1 + rxOffset, 2, 8, 1, rotor)
    this.fillRect(19 - rxOffset, 2, 8, 1, rotor)
    this.fillRect(2, 3, 6, 1, dark)
    this.fillRect(20, 3, 6, 1, dark)

    // Motor pods & carbon arms
    this.fillRect(4, 3, 2, 4, metal)
    this.fillRect(22, 3, 2, 4, metal)
    this.fillRect(4, 6, 20, 2, dark)
    this.fillRect(5, 6, 18, 1, metal)

    // Fuselage & camera gimbal
    this.fillRect(9, 4, 10, 6, dark)
    this.fillRect(10, 5, 8, 4, accent)
    this.fillRect(12, 6, 4, 2, POV_PALETTE.white)
    // Gimbal lens underneath
    this.fillRect(12, 10, 4, 3, dark)
    this.fillRect(13, 11, 2, 1, hexToAbgr("#4bf2c4"))

    // Landing skids
    this.fillRect(8, 10, 1, 4, dark)
    this.fillRect(19, 10, 1, 4, dark)
    this.fillRect(6, 14, 5, 1, metal)
    this.fillRect(17, 14, 5, 1, metal)

    // Navigation LEDs (red port, green starboard)
    this.pixel(4, 7, hexToAbgr("#ff4c5b"))
    this.pixel(23, 7, hexToAbgr("#44f29c"))
  }
}
