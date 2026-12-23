import { hexToAbgr, POV_PALETTE } from "../palette"
import { TextureTemplate } from "../TextureTemplate"

/**
 * 16-bit receiving (IN) or shipping (OUT) roll-up dock gate texture.
 */
export class GateTemplate extends TextureTemplate {
  private readonly role: "receiving" | "dispatch"

  constructor(role: "receiving" | "dispatch") {
    super(40, 48)
    this.role = role
  }

  protected paint(): void {
    const incoming = this.role === "receiving"
    const paint = incoming ? POV_PALETTE.gateIn : POV_PALETTE.gateOut
    const light = incoming ? POV_PALETTE.gateInLight : POV_PALETTE.gateOutLight
    const frame = hexToAbgr("#344861")
    const rail = hexToAbgr("#95a8bd")

    // Outer frame
    this.fillRect(0, 0, 40, 48, POV_PALETTE.ink)
    this.fillRect(1, 1, 38, 46, frame)
    // Roll-up shutter door slats
    this.fillRect(4, 5, 32, 37, paint)
    for (let y = 7; y < 41; y += 4) {
      this.fillRect(5, y, 30, 1, light)
      this.fillRect(5, y + 2, 30, 1, POV_PALETTE.ink)
    }
    // Side dock bumpers & status beacons
    for (const x of [1, 36]) {
      this.fillRect(x, 2, 3, 44, frame)
      this.fillRect(x + 1, 3, 1, 42, rail)
      this.fillRect(x, 6, 3, 4, light)
    }
    // Directional dock arrow emblem
    this.fillRect(14, 14, 12, 16, paint)
    this.fillRect(18, 18, 4, 9, POV_PALETTE.white)
    for (let i = 0; i < 5; i++) {
      const y = incoming ? 16 + i : 28 - i
      this.fillRect(19 - i, y, 2 + i * 2, 1, POV_PALETTE.white)
    }
    // Bottom caution bumper
    this.cautionStripe(3, 42, 34, 5, POV_PALETTE.ink, POV_PALETTE.floorCaution)
  }
}
