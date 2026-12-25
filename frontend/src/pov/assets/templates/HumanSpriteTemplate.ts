import { hexToAbgr, POV_PALETTE } from "../palette"
import { SpriteTemplate } from "../SpriteTemplate"

/**
 * 16-bit warehouse operator sprite (hard hat + high-visibility safety vest).
 * Rendered whenever a human obstacle is active in an aisle (no-overflight zone).
 */
export class HumanSpriteTemplate extends SpriteTemplate {
  private readonly phase: number

  constructor(phase: number) {
    super(24, 36)
    this.phase = phase % 2
  }

  protected paint(): void {
    const ink = POV_PALETTE.ink
    const helmet = hexToAbgr("#ffd426")
    const helmetShade = hexToAbgr("#d49e10")
    const skin = hexToAbgr("#e8b896")
    const vest = hexToAbgr("#d9ff2e")
    const vestDark = hexToAbgr("#9ec412")
    const reflect = hexToAbgr("#eef7ff")
    const pants = hexToAbgr("#283d59")
    const boot = hexToAbgr("#18212e")
    const beacon = this.phase === 0 ? hexToAbgr("#ff4c5b") : hexToAbgr("#ff9e3d")

    // Safety beacon halo above hard hat for clear 16-bit visibility
    this.fillRect(10, 1, 4, 2, beacon)

    // Hard hat
    this.fillRect(8, 3, 8, 4, ink)
    this.fillRect(9, 4, 6, 2, helmet)
    this.fillRect(7, 6, 10, 1, helmetShade)

    // Head
    this.fillRect(9, 7, 6, 4, ink)
    this.fillRect(10, 7, 4, 3, skin)
    this.pixel(11, 8, ink)
    this.pixel(13, 8, ink)

    // Torso & high-vis safety vest with silver reflective stripes
    this.fillRect(6, 11, 12, 11, ink)
    this.fillRect(7, 12, 10, 9, vest)
    this.fillRect(7, 18, 10, 3, vestDark)
    // Reflective H-stripes
    this.fillRect(7, 14, 10, 1, reflect)
    this.fillRect(7, 17, 10, 1, reflect)
    this.fillRect(9, 12, 1, 9, reflect)
    this.fillRect(14, 12, 1, 9, reflect)

    // Arms (subtle idle motion between phases)
    const armShift = this.phase === 0 ? 0 : 1
    this.fillRect(4, 12 + armShift, 2, 8, ink)
    this.fillRect(5, 13 + armShift, 1, 6, vest)
    this.fillRect(18, 12, 2, 8, ink)
    this.fillRect(18, 13, 1, 6, vest)
    this.fillRect(4, 20 + armShift, 2, 2, skin)
    this.fillRect(18, 20, 2, 2, skin)

    // Legs & work boots
    this.fillRect(7, 22, 4, 11, ink)
    this.fillRect(8, 22, 2, 9, pants)
    this.fillRect(13, 22, 4, 11, ink)
    this.fillRect(14, 22, 2, 9, pants)
    this.fillRect(6, 32, 5, 3, boot)
    this.fillRect(13, 32, 5, 3, boot)
  }
}
