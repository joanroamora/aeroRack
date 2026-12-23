import { hexToAbgr, mixAbgr } from "../assets/palette"

/**
 * 16-bit camera sensor effects: scan laser sweep, reticle lock, and occlusion noise.
 */
export class ScanEffects {
  applyScanBeam(
    pixels: Uint32Array,
    width: number,
    height: number,
    colorHex: string,
    timeS: number,
    targetScreen: { x: number; y: number } | null,
  ): void {
    const beamColor = hexToAbgr(colorHex)
    const cx = targetScreen ? Math.round(targetScreen.x) : Math.floor(width / 2)
    const cy = targetScreen ? Math.round(targetScreen.y) : Math.floor(height / 2)
    const boxW = 34
    const boxH = 26
    const x0 = Math.max(4, cx - boxW)
    const x1 = Math.min(width - 5, cx + boxW)
    const y0 = Math.max(4, cy - boxH)
    const y1 = Math.min(height - 5, cy + boxH)

    // Animated laser sweep line moving vertically across target box
    const sweepRatio = (Math.sin(timeS * 5.2) + 1) * 0.5
    const sweepY = Math.round(y0 + sweepRatio * (y1 - y0))
    if (sweepY >= 0 && sweepY < height) {
      const row = sweepY * width
      for (let x = x0; x <= x1; x++) {
        pixels[row + x] = mixAbgr(pixels[row + x], beamColor, 0.72)
      }
      if (sweepY > 0) {
        const prev = (sweepY - 1) * width
        for (let x = x0; x <= x1; x++) {
          pixels[prev + x] = mixAbgr(pixels[prev + x], beamColor, 0.25)
        }
      }
    }

    // Retro corner lock brackets
    const arm = 7
    const drawPx = (x: number, y: number) => {
      if (x >= 0 && x < width && y >= 0 && y < height) {
        pixels[y * width + x] = beamColor
      }
    }
    for (let i = 0; i < arm; i++) {
      drawPx(x0 + i, y0)
      drawPx(x0, y0 + i)
      drawPx(x1 - i, y0)
      drawPx(x1, y0 + i)
      drawPx(x0 + i, y1)
      drawPx(x0, y1 - i)
      drawPx(x1 - i, y1)
      drawPx(x1, y1 - i)
    }
  }

  applyOcclusion(pixels: Uint32Array, width: number, height: number, timeS: number): void {
    const shade = hexToAbgr("#3c4b5c")
    const grain = hexToAbgr("#728396")
    const seed = Math.floor(timeS * 12) * 1664525
    for (let y = 0; y < height; y++) {
      const row = y * width
      const band = (y + Math.floor(timeS * 20)) % 8 === 0
      for (let x = 0; x < width; x++) {
        const hash = ((x * 73856093) ^ (y * 19349663) ^ seed) & 255
        const base = mixAbgr(pixels[row + x], shade, 0.72)
        pixels[row + x] = band || hash > 224 ? mixAbgr(base, grain, 0.45) : base
      }
    }
  }
}
