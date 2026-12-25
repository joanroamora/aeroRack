import { hexToAbgr, POV_PALETTE } from "../palette"
import { SpriteTemplate } from "../SpriteTemplate"

/**
 * 16-bit floor pallet & stacked crates obstructing Level 1 while upper levels remain clear.
 */
export class FloorPalletTemplate extends SpriteTemplate {
  constructor() {
    super(28, 24)
  }

  protected paint(): void {
    const ink = POV_PALETTE.ink
    const box = hexToAbgr("#c9975b")
    const boxLight = hexToAbgr("#e0b379")
    const boxDark = hexToAbgr("#966c3c")
    const tape = hexToAbgr("#f2d599")
    const wood = hexToAbgr("#8a5f32")
    const woodDark = hexToAbgr("#5e3e1e")
    const cone = hexToAbgr("#ff6b2b")
    const stripe = POV_PALETTE.white

    // Upper crate
    this.fillRect(6, 2, 16, 8, ink)
    this.fillRect(7, 3, 14, 6, box)
    this.fillRect(7, 3, 14, 2, boxLight)
    this.fillRect(12, 3, 4, 6, tape)
    // Shipping label
    this.fillRect(8, 5, 3, 2, stripe)

    // Lower wider cargo boxes
    this.fillRect(3, 10, 22, 8, ink)
    this.fillRect(4, 11, 10, 6, box)
    this.fillRect(14, 11, 10, 6, boxDark)
    this.fillRect(4, 11, 20, 1, boxLight)
    this.fillRect(13, 10, 2, 8, ink)

    // Wooden Euro-pallet base
    this.fillRect(2, 18, 24, 5, ink)
    this.fillRect(3, 19, 22, 2, wood)
    this.fillRect(3, 21, 4, 2, woodDark)
    this.fillRect(12, 21, 4, 2, woodDark)
    this.fillRect(21, 21, 4, 2, woodDark)

    // Orange safety cone beside pallet
    this.fillRect(22, 13, 4, 5, cone)
    this.fillRect(23, 12, 2, 1, cone)
    this.fillRect(22, 15, 4, 1, stripe)
  }
}
