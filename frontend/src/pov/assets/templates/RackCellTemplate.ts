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

  constructor(level: number, empty = true) {
    super(32, 32)
    this.level = level
    this.empty = empty
  }

  protected paint(): void {
    const pal = levelPalette(this.level)
    const accent = hslStringToAbgr(pal.accent)
    const rail = hslStringToAbgr(pal.rail)
    const light = hslStringToAbgr(pal.light)
    const back = shadeAbgr(hslStringToAbgr(pal.shadow), 0.58)
    const backRib = shadeAbgr(hslStringToAbgr(pal.shadow), 0.78)

    // Recessed bay interior
    this.fillRect(3, 0, 26, 27, back)
    for (let y = 4; y < 26; y += 6) {
      this.fillRect(3, y, 26, 1, backRib)
    }
    if (this.empty) {
      // Subtle diagonal wire-deck / cross-brace on empty slots
      for (let i = 0; i < 22; i++) {
        this.pixel(4 + i, 3 + i, rail)
        this.pixel(27 - i, 3 + i, rail)
      }
    }

    // Left & right vertical steel uprights (punched slots)
    for (const ux of [0, 29]) {
      this.fillRect(ux, 0, 3, 32, accent)
      this.fillRect(ux + 1, 0, 1, 32, light)
      for (let y = 2; y < 28; y += 5) {
        this.pixel(ux + 2, y, POV_PALETTE.ink)
        this.pixel(ux + 2, y + 1, POV_PALETTE.ink)
      }
    }

    // Top thin tie bar
    this.fillRect(0, 0, 32, 1, POV_PALETTE.ink)

    // Bottom horizontal load beam (classic industrial orange with highlight)
    this.fillRect(0, 27, 32, 5, POV_PALETTE.ink)
    this.fillRect(2, 28, 28, 3, POV_PALETTE.beamOrange)
    this.fillRect(2, 28, 28, 1, POV_PALETTE.beamHighlight)
    // Beam connector clips
    this.fillRect(0, 28, 2, 3, light)
    this.fillRect(30, 28, 2, 3, light)
  }
}
