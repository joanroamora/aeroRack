import { levelPalette } from "../../../rendering/levels"
import { hslStringToAbgr, POV_PALETTE, shadeAbgr } from "../palette"
import { TextureTemplate } from "../TextureTemplate"

/**
 * 16-bit selective rack bay template tinted by storage level color.
 * Transparent interior (`alpha = 0`) lets recessed cargo or background show naturally,
 * OR optional solid dark recessed back for solid shelf depth.
 */
export class RackCellTemplate extends TextureTemplate {
  private readonly level: number
  private readonly empty: boolean
  private readonly baySlot: 1 | 2

  constructor(level: number, empty = true, baySlot: 1 | 2 = 1) {
    super(32, 32)
    this.level = level
    this.empty = empty
    this.baySlot = baySlot
  }

  protected paint(): void {
    const pal = levelPalette(this.level)
    const accent = hslStringToAbgr(pal.accent)
    const rail = hslStringToAbgr(pal.rail)
    const light = hslStringToAbgr(pal.light)
    const back = shadeAbgr(hslStringToAbgr(pal.shadow), 0.58)
    const backRib = shadeAbgr(hslStringToAbgr(pal.shadow), 0.78)

    // Recessed bay interior (extends cleanly across the twin-slot opening inside the cuerpo)
    const leftEdge = this.baySlot === 1 ? 3 : 0
    const rightEdge = this.baySlot === 2 ? 29 : 32
    this.fillRect(leftEdge, 0, rightEdge - leftEdge, 27, back)
    for (let y = 4; y < 26; y += 6) {
      this.fillRect(leftEdge, y, rightEdge - leftEdge, 1, backRib)
    }
    if (this.empty) {
      // Subtle diagonal wire-deck / cross-brace on empty slots
      for (let i = 0; i < 22; i++) {
        this.pixel(4 + i, 3 + i, rail)
        this.pixel(27 - i, 3 + i, rail)
      }
    }

    // Structural steel upright (paral): left edge on Slot 1, right edge on Slot 2.
    const uprightX = this.baySlot === 1 ? 0 : 29
    this.fillRect(uprightX, 0, 3, 32, accent)
    this.fillRect(uprightX + 1, 0, 1, 32, light)
    for (let y = 2; y < 28; y += 5) {
      this.pixel(uprightX + 2, y, POV_PALETTE.ink)
      this.pixel(uprightX + 2, y + 1, POV_PALETTE.ink)
    }

    // Top thin tie bar
    this.fillRect(0, 0, 32, 1, POV_PALETTE.ink)

    // Bottom horizontal load beam spanning continuously from paral to paral
    this.fillRect(0, 27, 32, 5, POV_PALETTE.ink)
    const beamStart = this.baySlot === 1 ? 2 : 0
    const beamEnd = this.baySlot === 2 ? 30 : 32
    this.fillRect(beamStart, 28, beamEnd - beamStart, 3, POV_PALETTE.beamOrange)
    this.fillRect(beamStart, 28, beamEnd - beamStart, 1, POV_PALETTE.beamHighlight)
    // Beam connector clip only on the paral side
    this.fillRect(this.baySlot === 1 ? 0 : 30, 28, 2, 3, light)
  }
}
