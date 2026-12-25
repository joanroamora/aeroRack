import { hexToAbgr, POV_PALETTE } from "../palette"
import { SpriteTemplate } from "../SpriteTemplate"

/**
 * 16-bit industrial forklift sprite occupying levels L01–L02 with steel mast and beacon.
 */
export class ForkliftSpriteTemplate extends SpriteTemplate {
  private readonly phase: number

  constructor(phase: number) {
    super(32, 36)
    this.phase = phase % 2
  }

  protected paint(): void {
    const ink = POV_PALETTE.ink
    const yellow = hexToAbgr("#f2b71d")
    const yellowDark = hexToAbgr("#c2860e")
    const steel = hexToAbgr("#7e92a8")
    const steelLight = hexToAbgr("#b6c8dc")
    const cage = hexToAbgr("#273445")
    const tire = hexToAbgr("#161d26")
    const hub = hexToAbgr("#8fa4ba")
    const beacon = this.phase === 0 ? hexToAbgr("#ff9f1c") : hexToAbgr("#ffe66d")

    // Vertical forklift mast (extends to L02 height)
    this.fillRect(10, 2, 3, 28, ink)
    this.fillRect(11, 3, 1, 26, steelLight)
    this.fillRect(19, 2, 3, 28, ink)
    this.fillRect(20, 3, 1, 26, steelLight)
    // Mast crossbars
    this.fillRect(10, 4, 12, 2, steel)
    this.fillRect(10, 11, 12, 2, steel)
    this.fillRect(10, 18, 12, 2, steel)

    // Flashing amber warning beacon on roof
    this.fillRect(14, 9, 4, 3, ink)
    this.fillRect(15, 10, 2, 2, beacon)

    // Overhead ROPS safety cage
    this.fillRect(6, 12, 20, 2, cage)
    this.fillRect(6, 12, 2, 11, cage)
    this.fillRect(24, 12, 2, 11, cage)

    // Counterweight chassis body (yellow/black industrial stripes)
    this.fillRect(4, 22, 24, 9, ink)
    this.fillRect(5, 23, 22, 7, yellow)
    this.fillRect(5, 28, 22, 2, yellowDark)
    // Caution stripes on front bumper
    for (let x = 7; x < 24; x += 4) {
      this.fillRect(x, 27, 2, 2, ink)
    }
    // Headlights
    this.fillRect(6, 24, 3, 2, POV_PALETTE.white)
    this.fillRect(23, 24, 3, 2, POV_PALETTE.white)

    // Heavy rubber wheels
    this.fillRect(4, 29, 6, 6, tire)
    this.fillRect(6, 31, 2, 2, hub)
    this.fillRect(22, 29, 6, 6, tire)
    this.fillRect(24, 31, 2, 2, hub)

    // Steel forks at ground level
    this.fillRect(9, 32, 3, 3, steel)
    this.fillRect(20, 32, 3, 3, steel)
  }
}
