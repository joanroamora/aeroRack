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
  private readonly baySlot: 1 | 2

  constructor(level: number, kind: "box" | "bin", layers: number, baySlot: 1 | 2 = 1) {
    super(32, 32)
    this.level = level
    this.kind = kind
    this.layers = Math.max(1, Math.min(3, layers))
    this.baySlot = baySlot
  }

  protected paint(): void {
    const pal = levelPalette(this.level)
    const accent = hslStringToAbgr(pal.accent)
    const light = hslStringToAbgr(pal.light)
    const back = shadeAbgr(hslStringToAbgr(pal.shadow), 0.5)

    // Recessed background
    const leftEdge = this.baySlot === 1 ? 3 : 0
    const rightEdge = this.baySlot === 2 ? 29 : 32
    this.fillRect(leftEdge, 0, rightEdge - leftEdge, 27, back)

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

    // Structural paral only on outer edge of the 2-slot cuerpo + continuous orange beam
    const uprightX = this.baySlot === 1 ? 0 : 29
    this.fillRect(uprightX, 0, 3, 32, accent)
    this.fillRect(uprightX + 1, 0, 1, 32, light)
    for (let y = 2; y < 28; y += 5) {
      this.pixel(uprightX + 2, y, POV_PALETTE.ink)
    }
    this.fillRect(0, 0, 32, 1, POV_PALETTE.ink)
    this.fillRect(0, 27, 32, 5, POV_PALETTE.ink)
    const beamStart = this.baySlot === 1 ? 2 : 0
    const beamEnd = this.baySlot === 2 ? 30 : 32
    this.fillRect(beamStart, 28, beamEnd - beamStart, 3, POV_PALETTE.beamOrange)
    this.fillRect(beamStart, 28, beamEnd - beamStart, 1, POV_PALETTE.beamHighlight)
    this.fillRect(this.baySlot === 1 ? 0 : 30, 28, 2, 3, light)
  }
}
