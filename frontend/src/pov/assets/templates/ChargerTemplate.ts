import { POV_PALETTE } from "../palette"
import { TextureTemplate } from "../TextureTemplate"

/**
 * 16-bit drone charging station kiosk texture.
 */
export class ChargerTemplate extends TextureTemplate {
  constructor() {
    super(24, 32)
  }

  protected paint(): void {
    this.fillRect(0, 0, 24, 32, POV_PALETTE.chargerDark)
    this.fillRect(1, 1, 22, 30, POV_PALETTE.chargerLight)
    this.fillRect(3, 3, 18, 26, POV_PALETTE.chargerMid)
    // Corner status brackets
    for (const x of [0, 21]) {
      for (const y of [0, 29]) {
        this.fillRect(x, y, 3, 3, POV_PALETTE.ink)
      }
    }
    // Lightning bolt emblem
    for (let i = 0; i < 7; i++) {
      this.fillRect(12 - Math.floor(i * 0.6), 7 + i, 4, 1, POV_PALETTE.white)
      this.fillRect(13 - Math.floor(i * 0.6), 14 + i, 4, 1, POV_PALETTE.white)
    }
    this.fillRect(8, 13, 9, 2, POV_PALETTE.white)
    // Green power status LED bar at bottom
    this.fillRect(6, 25, 12, 2, POV_PALETTE.gateInLight)
  }
}
