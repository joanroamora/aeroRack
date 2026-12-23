export type PixelSurface = {
  readonly width: number
  readonly height: number
  readonly pixels: Uint32Array
}

/**
 * Abstract base template for 16-bit procedural textures.
 * Subclasses implement `paint()` using pixel primitives to build reusable cached surfaces.
 */
export abstract class TextureTemplate {
  readonly width: number
  readonly height: number
  protected readonly pixels: Uint32Array

  constructor(width: number, height: number) {
    this.width = width
    this.height = height
    this.pixels = new Uint32Array(width * height)
  }

  build(): PixelSurface {
    this.paint()
    return { width: this.width, height: this.height, pixels: this.pixels }
  }

  protected abstract paint(): void

  protected pixel(x: number, y: number, color: number): void {
    const ix = Math.floor(x)
    const iy = Math.floor(y)
    if (ix < 0 || ix >= this.width || iy < 0 || iy >= this.height) return
    this.pixels[iy * this.width + ix] = color
  }

  protected fillRect(x: number, y: number, w: number, h: number, color: number): void {
    const x0 = Math.max(0, Math.floor(x))
    const y0 = Math.max(0, Math.floor(y))
    const x1 = Math.min(this.width, Math.floor(x + w))
    const y1 = Math.min(this.height, Math.floor(y + h))
    for (let py = y0; py < y1; py++) {
      const row = py * this.width
      for (let px = x0; px < x1; px++) {
        this.pixels[row + px] = color
      }
    }
  }

  protected cautionStripe(x: number, y: number, w: number, h: number, dark: number, yellow: number): void {
    this.fillRect(x, y, w, h, dark)
    for (let py = 0; py < h; py++) {
      for (let px = 0; px < w; px++) {
        if ((px + py) % 6 < 3) {
          this.pixel(x + px, y + py, yellow)
        }
      }
    }
  }
}
