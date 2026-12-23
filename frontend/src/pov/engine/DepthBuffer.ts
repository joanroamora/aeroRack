/**
 * Per-pixel 3D depth buffer for accurate multi-level occlusion in the software renderer.
 */
export class DepthBuffer {
  readonly width: number
  readonly height: number
  readonly data: Float32Array

  constructor(width: number, height: number) {
    this.width = width
    this.height = height
    this.data = new Float32Array(width * height)
  }

  clear(farPlane = 1e6): void {
    this.data.fill(farPlane)
  }

  testAndSet(index: number, depth: number): boolean {
    if (depth < this.data[index]) {
      this.data[index] = depth
      return true
    }
    return false
  }
}
