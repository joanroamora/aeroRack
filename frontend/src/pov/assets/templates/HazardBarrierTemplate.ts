import { hexToAbgr, POV_PALETTE } from "../palette"
import { SpriteTemplate } from "../SpriteTemplate"

/**
 * 16-bit full-aisle closure barricade with hazard stripes and flashing red beacon.
 */
export class HazardBarrierTemplate extends SpriteTemplate {
  private readonly phase: number

  constructor(phase: number) {
    super(32, 36)
    this.phase = phase % 2
  }

  protected paint(): void {
    const ink = POV_PALETTE.ink
    const red = hexToAbgr("#d9383a")
    const white = hexToAbgr("#eef5fc")
    const metal = hexToAbgr("#64768a")
    const beacon = this.phase === 0 ? hexToAbgr("#ff3b4e") : hexToAbgr("#ffaa44")

    // Vertical stanchions
    this.fillRect(4, 6, 4, 29, ink)
    this.fillRect(5, 7, 2, 27, metal)
    this.fillRect(24, 6, 4, 29, ink)
    this.fillRect(25, 7, 2, 27, metal)

    // Warning beacons on top of both posts
    this.fillRect(4, 2, 4, 4, ink)
    this.fillRect(5, 3, 2, 2, beacon)
    this.fillRect(24, 2, 4, 4, ink)
    this.fillRect(25, 3, 2, 2, beacon)

    // Two horizontal red/white striped barrier rails
    for (const ry of [12, 22]) {
      this.fillRect(2, ry, 28, 7, ink)
      for (let x = 3; x < 29; x++) {
        for (let y = ry + 1; y < ry + 6; y++) {
          const band = Math.floor((x + y) / 4) % 2 === 0
          this.pixel(x, y, band ? red : white)
        }
      }
    }

    // Weighted feet
    this.fillRect(2, 33, 8, 2, ink)
    this.fillRect(22, 33, 8, 2, ink)
  }
}
