import { levelPalette } from "../../../rendering/levels"
import { hslStringToAbgr, POV_PALETTE, shadeAbgr } from "../palette"
import { TextureTemplate } from "../TextureTemplate"

/**
 * 16-bit rack bay with loaded pallet, stacked cardboard boxes or reusable bins, and barcode label.
 */
export class CargoTemplate extends TextureTemplate {
  private readonly level: number
  private readonly kind: "box" | "bin"
  private readonly layers: number

  constructor(level: number, kind: "box" | "bin", layers: number) {
    super(32, 32)
    this.level = level
    this.kind = kind
    this.layers = Math.max(1, Math.min(3, layers))
  }

  protected paint(): void {
    const pal = levelPalette(this.level)
    const accent = hslStringToAbgr(pal.accent)
    const light = hslStringToAbgr(pal.light)
    const back = shadeAbgr(hslStringToAbgr(pal.shadow), 0.5)

    // Recessed background
    this.fillRect(3, 0, 26, 27, back)

    // Wooden pallet sitting on top of the load beam (y = 24..26)
    this.fillRect(4, 24, 24, 3, POV_PALETTE.palletWood)
    this.fillRect(7, 25, 6, 2, POV_PALETTE.palletShadow)
    this.fillRect(19, 25, 6, 2, POV_PALETTE.palletShadow)

    // Stacked packages (1..3 layers, 2 packages across)
    const isBin = this.kind === "bin"
    const body = isBin ? POV_PALETTE.binBase : POV_PALETTE.boxBase
    const top = isBin ? POV_PALETTE.binTop : POV_PALETTE.boxTop
    const detail = isBin ? POV_PALETTE.binRecess : POV_PALETTE.boxTape
    const outline = isBin ? POV_PALETTE.binOutline : POV_PALETTE.boxOutline

    const pkgH = 6
    for (let layer = 0; layer < this.layers; layer++) {
      const y = 24 - (layer + 1) * pkgH
      for (const x of [5, 16]) {
        this.fillRect(x, y, 11, pkgH, outline)
        this.fillRect(x + 1, y + 1, 9, pkgH - 2, body)
        this.fillRect(x + 1, y + 1, 9, 1, top)
        if (isBin) {
          this.fillRect(x + 3, y + 2, 5, 2, detail)
        } else {
          this.fillRect(x + 5, y + 1, 2, pkgH - 2, detail)
        }
      }
    }

    // Prominent simulated EAN-13 label placard on bottom-center pallet load
    this.fillRect(11, 17, 10, 6, POV_PALETTE.labelWhite)
    for (let bx = 12; bx < 20; bx += 2) {
      this.fillRect(bx, 18, 1, 4, POV_PALETTE.ink)
    }
    this.pixel(15, 18, POV_PALETTE.ink)
    this.pixel(15, 19, POV_PALETTE.ink)
    this.pixel(15, 20, POV_PALETTE.ink)

    // Frame uprights & orange load beam in foreground
    for (const ux of [0, 29]) {
      this.fillRect(ux, 0, 3, 32, accent)
      this.fillRect(ux + 1, 0, 1, 32, light)
      for (let y = 2; y < 28; y += 5) {
        this.pixel(ux + 2, y, POV_PALETTE.ink)
      }
    }
    this.fillRect(0, 0, 32, 1, POV_PALETTE.ink)
    this.fillRect(0, 27, 32, 5, POV_PALETTE.ink)
    this.fillRect(2, 28, 28, 3, POV_PALETTE.beamOrange)
    this.fillRect(2, 28, 28, 1, POV_PALETTE.beamHighlight)
    this.fillRect(0, 28, 2, 3, light)
    this.fillRect(30, 28, 2, 3, light)
  }
}
