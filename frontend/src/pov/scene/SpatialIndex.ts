import type { WorldObject3D } from "../domain/WorldObject"

/**
 * Lightweight 2D spatial hash grid for O(visible) range queries in large warehouses.
 */
export class SpatialIndex<T extends WorldObject3D> {
  private readonly cellSize: number
  private readonly cells = new Map<string, T[]>()

  constructor(cellSize = 8) {
    this.cellSize = cellSize
  }

  insert(item: T): void {
    const b = item.getBounds()
    const x0 = Math.floor(b.minX / this.cellSize)
    const x1 = Math.floor(b.maxX / this.cellSize)
    const y0 = Math.floor(b.minY / this.cellSize)
    const y1 = Math.floor(b.maxY / this.cellSize)
    for (let cx = x0; cx <= x1; cx++) {
      for (let cy = y0; cy <= y1; cy++) {
        const key = `${cx},${cy}`
        const bucket = this.cells.get(key)
        if (bucket) bucket.push(item)
        else this.cells.set(key, [item])
      }
    }
  }

  queryRange(x: number, y: number, range: number): T[] {
    const x0 = Math.floor((x - range) / this.cellSize)
    const x1 = Math.floor((x + range) / this.cellSize)
    const y0 = Math.floor((y - range) / this.cellSize)
    const y1 = Math.floor((y + range) / this.cellSize)
    const seen = new Set<T>()
    const result: T[] = []
    for (let cx = x0; cx <= x1; cx++) {
      for (let cy = y0; cy <= y1; cy++) {
        const bucket = this.cells.get(`${cx},${cy}`)
        if (!bucket) continue
        for (const item of bucket) {
          if (!seen.has(item) && item.isWithinRange(x, y, range)) {
            seen.add(item)
            result.push(item)
          }
        }
      }
    }
    return result
  }
}
