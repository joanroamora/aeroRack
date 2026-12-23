import { hexToAbgr, POV_PALETTE } from "../palette"
import { TextureTemplate } from "../TextureTemplate"

/**
 * 16-bit industrial concrete warehouse perimeter wall panel.
 */
export class WallTemplate extends TextureTemplate {
  constructor() {
    super(32, 64)
  }

  protected paint(): void {
    const upper = hexToAbgr("#3a4e67")
    const mid = hexToAbgr("#4f657e")
    const seam = hexToAbgr("#2c3c51")
    const trim = hexToAbgr("#6a829c")
    const base = hexToAbgr("#2f4056")

    // Main concrete panel
    this.fillRect(0, 0, 32, 64, mid)
    // Upper structural fascia band
    this.fillRect(0, 0, 32, 10, upper)
    this.fillRect(0, 10, 32, 2, trim)
    // Vertical structural expansion joints & rivets
    this.fillRect(0, 0, 2, 64, seam)
    this.fillRect(15, 12, 1, 40, seam)
    // Horizontal precast seams
    this.fillRect(2, 26, 30, 1, seam)
    this.fillRect(2, 41, 30, 1, seam)
    // Lower industrial dado & yellow safety stripe
    this.fillRect(0, 52, 32, 12, base)
    this.cautionStripe(0, 52, 32, 4, POV_PALETTE.ink, POV_PALETTE.floorCaution)
    // Small ventilation louver detail
    this.fillRect(6, 16, 6, 6, seam)
    for (let y = 17; y < 22; y += 2) {
      this.fillRect(7, y, 4, 1, trim)
    }
  }
}
