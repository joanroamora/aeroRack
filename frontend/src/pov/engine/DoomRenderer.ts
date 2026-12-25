import { AssetRegistry, sharedAssets } from "../assets/AssetRegistry"
import { mixAbgr, POV_PALETTE, shadeAbgr } from "../assets/palette"
import type { PixelSurface } from "../assets/TextureTemplate"
import { DroneEntity } from "../domain/DroneEntity"
import { ObstacleEntity } from "../domain/ObstacleEntity"
import type { CameraPose, PovSceneInput, Vec3 } from "../domain/types"
import type { WarehouseScene3D } from "../scene/WarehouseScene3D"
import { DepthBuffer } from "./DepthBuffer"
import { ScanEffects } from "./ScanEffects"

const NEAR_PLANE = 0.14
const VIEW_DISTANCE = 26

/**
 * Doom/2.5D-style 16-bit software renderer with real multi-level Z height,
 * perspective floor/ceiling scanlines, depth fog, and a per-pixel Z-buffer.
 */
export class DoomRenderer {
  readonly width: number
  readonly height: number
  private readonly imageData: ImageData
  private readonly pixels: Uint32Array
  private readonly zBuffer: DepthBuffer
  private readonly assets: AssetRegistry
  private readonly effects: ScanEffects

  constructor(width = 320, height = 180, assets: AssetRegistry = sharedAssets) {
    this.width = width
    this.height = height
    this.imageData = new ImageData(width, height)
    this.pixels = new Uint32Array(this.imageData.data.buffer)
    this.zBuffer = new DepthBuffer(width, height)
    this.assets = assets
    this.effects = new ScanEffects()
  }

  render(
    ctx: CanvasRenderingContext2D,
    scene: WarehouseScene3D,
    pose: CameraPose,
    input: PovSceneInput,
    animTimeS: number,
  ): void {
    const W = this.width
    const H = this.height
    const halfW = W * 0.5
    const halfH = H * 0.5
    const focal = halfW / Math.tan(pose.fov * 0.5)
    const horizonY = halfH + Math.tan(pose.pitch) * focal
    const fx = Math.cos(pose.yaw)
    const fy = Math.sin(pose.yaw)
    // Right vector in AeroRack's world frame (+X right, +Y down, +Z up)
    const rx = -fy
    const ry = fx

    this.zBuffer.clear(1e6)

    // 1. Render perspective floor & ceiling scanlines (Doom visplane style)
    this.renderPlanes(scene, pose, fx, fy, rx, ry, focal, horizonY)

    // 2. Render perimeter warehouse walls
    const wallTex = this.assets.getWall()
    this.drawTiledWall(0, 0, scene.width, 0, 0, scene.height, wallTex, 2.6, 0.92, pose, fx, fy, rx, ry, focal, horizonY)
    this.drawTiledWall(scene.width, scene.depth, 0, scene.depth, 0, scene.height, wallTex, 2.6, 0.92, pose, fx, fy, rx, ry, focal, horizonY)
    this.drawTiledWall(0, scene.depth, 0, 0, 0, scene.height, wallTex, 2.6, 0.82, pose, fx, fy, rx, ry, focal, horizonY)
    this.drawTiledWall(scene.width, 0, scene.width, scene.depth, 0, scene.height, wallTex, 2.6, 0.82, pose, fx, fy, rx, ry, focal, horizonY)

    // 3. Render gates (IN / OUT) slightly inset from perimeter walls
    for (const gate of scene.gates) {
      if (!gate.isWithinRange(pose.x, pose.y, VIEW_DISTANCE)) continue
      const tex = this.assets.getGate(gate.role)
      this.drawQuad(
        gate.x0,
        gate.y0,
        gate.x1,
        gate.y1,
        0,
        gate.height,
        tex,
        1.0,
        pose,
        fx,
        fy,
        rx,
        ry,
        focal,
        horizonY,
      )
    }

    // 4. Render charging stations as 3D kiosks
    const chargerTex = this.assets.getCharger()
    for (const station of scene.chargers) {
      if (!station.isWithinRange(pose.x, pose.y, VIEW_DISTANCE)) continue
      const r = station.rect
      const pad = 0.25
      const x0 = r.x + pad
      const x1 = r.x + r.w - pad
      const y0 = r.y + pad
      const y1 = r.y + r.h - pad
      const h = station.height
      this.drawQuad(x0, y0, x1, y0, 0, h, chargerTex, 0.95, pose, fx, fy, rx, ry, focal, horizonY)
      this.drawQuad(x1, y1, x0, y1, 0, h, chargerTex, 0.95, pose, fx, fy, rx, ry, focal, horizonY)
      this.drawQuad(x0, y1, x0, y0, 0, h, chargerTex, 0.82, pose, fx, fy, rx, ry, focal, horizonY)
      this.drawQuad(x1, y0, x1, y1, 0, h, chargerTex, 0.82, pose, fx, fy, rx, ry, focal, horizonY)
    }

    // 5. Render visible multi-level racks via SpatialIndex
    const visibleRacks = scene.queryVisibleRacks(pose.x, pose.y, VIEW_DISTANCE)
    for (const rack of visibleRacks) {
      // Draw front & back faces of every bay across every level
      const colCount = rack.rack.levels[0]?.locations.length ?? 0
      for (const bay of rack.bays) {
        const tex = bay.cargo
          ? this.assets.getCargoBay(bay.level, bay.cargo.packaging, bay.cargo.fillRatio, bay.slot)
          : this.assets.getRackBay(bay.level, bay.slot)
        // Front face facing the aisle
        this.drawQuad(
          bay.x0,
          bay.y0,
          bay.x1,
          bay.y1,
          bay.zBottom,
          bay.zTop,
          tex,
          1.0,
          pose,
          fx,
          fy,
          rx,
          ry,
          focal,
          horizonY,
        )
        // Back face (slightly shaded) so racks look solid from neighboring aisles
        this.drawQuad(
          bay.bx1,
          bay.by1,
          bay.bx0,
          bay.by0,
          bay.zBottom,
          bay.zTop,
          this.assets.getRackBay(bay.level, bay.slot === 1 ? 2 : 1),
          0.62,
          pose,
          fx,
          fy,
          rx,
          ry,
          focal,
          horizonY,
        )
        // End caps on first and last columns for crisp 3D depth
        if (bay.column === 1) {
          this.drawQuad(
            bay.bx0,
            bay.by0,
            bay.x0,
            bay.y0,
            bay.zBottom,
            bay.zTop,
            this.assets.getRackBay(bay.level),
            0.78,
            pose,
            fx,
            fy,
            rx,
            ry,
            focal,
            horizonY,
          )
        }
        if (bay.column === colCount) {
          this.drawQuad(
            bay.x1,
            bay.y1,
            bay.bx1,
            bay.by1,
            bay.zBottom,
            bay.zTop,
            this.assets.getRackBay(bay.level),
            0.78,
            pose,
            fx,
            fy,
            rx,
            ry,
            focal,
            horizonY,
          )
        }
      }
    }

    // 6. Render active 3D aisle obstacles (humans, forklifts, floor pallets, closures)
    const beaconPhase = Math.floor(animTimeS * 3) % 2
    for (const obs of input.obstacles ?? []) {
      const sprite = this.assets.getObstacleSprite(obs.kind, beaconPhase)
      for (const pos of obs.positions) {
        const entity = new ObstacleEntity(obs, pos)
        if (!entity.isWithinRange(pose.x, pose.y, VIEW_DISTANCE)) continue
        this.drawSprite(
          entity.center,
          entity.worldWidth,
          entity.worldHeight,
          sprite,
          pose,
          fx,
          fy,
          rx,
          ry,
          focal,
          horizonY,
        )
      }
    }

    // 7. Render neighboring drones as animated 16-bit billboards
    const rotorPhase = Math.floor(animTimeS * 18) % 2
    for (const neighbor of input.neighbors) {
      const entity = new DroneEntity(neighbor)
      if (!entity.isWithinRange(pose.x, pose.y, VIEW_DISTANCE)) continue
      const sprite = this.assets.getDroneSprite(rotorPhase, entity.colorHex)
      this.drawSprite(
        entity.center,
        0.78,
        0.44,
        sprite,
        pose,
        fx,
        fy,
        rx,
        ry,
        focal,
        horizonY,
      )
    }

    // 7. Apply sensor scanning reticle/beam or occlusion interference
    if (input.active.occluded) {
      this.effects.applyOcclusion(this.pixels, W, H, animTimeS)
    } else if (input.scanActive) {
      const projected = input.scanTarget
        ? this.projectPoint(input.scanTarget, pose, fx, fy, rx, ry, focal, horizonY)
        : null
      this.effects.applyScanBeam(this.pixels, W, H, input.scanColor, animTimeS, projected)
    }

    ctx.putImageData(this.imageData, 0, 0)
  }

  private renderPlanes(
    scene: WarehouseScene3D,
    pose: CameraPose,
    fx: number,
    fy: number,
    rx: number,
    ry: number,
    focal: number,
    horizonY: number,
  ): void {
    const W = this.width
    const H = this.height
    const halfW = W * 0.5
    const ceilDelta = Math.max(0.2, scene.height - pose.z)
    const floorDelta = Math.max(0.15, pose.z)
    const horizon = Math.round(horizonY)

    // Left and right edge ray directions at depth = 1
    const rayDirX0 = fx - (halfW / focal) * rx
    const rayDirY0 = fy - (halfW / focal) * ry
    const rayDirX1 = fx + (halfW / focal) * rx
    const rayDirY1 = fy + (halfW / focal) * ry
    const invW = 1 / W

    for (let y = 0; y < H; y++) {
      const rowOffset = y * W
      const dy = y - horizonY
      if (Math.abs(dy) < 0.75) {
        this.pixels.fill(POV_PALETTE.fog, rowOffset, rowOffset + W)
        continue
      }
      const isFloor = y >= horizon
      const dist = isFloor ? (floorDelta * focal) / dy : (ceilDelta * focal) / -dy
      if (dist > VIEW_DISTANCE * 1.4 || dist < 0) {
        this.pixels.fill(POV_PALETTE.fog, rowOffset, rowOffset + W)
        continue
      }
      const fogT = Math.min(1, dist / VIEW_DISTANCE)
      const stepX = (dist * (rayDirX1 - rayDirX0)) * invW
      const stepY = (dist * (rayDirY1 - rayDirY0)) * invW
      let wx = pose.x + dist * rayDirX0
      let wy = pose.y + dist * rayDirY0

      if (isFloor) {
        for (let x = 0; x < W; x++) {
          let base = POV_PALETTE.floorBase
          const tx = wx - Math.floor(wx)
          const ty = wy - Math.floor(wy)
          if (tx < 0.05 || ty < 0.05) {
            base = POV_PALETTE.floorTile
          } else if (scene.isInsideAisle(wx, wy)) {
            base = POV_PALETTE.floorAisle
          }
          this.pixels[rowOffset + x] = mixAbgr(base, POV_PALETTE.fog, fogT)
          wx += stepX
          wy += stepY
        }
      } else {
        for (let x = 0; x < W; x++) {
          let base = POV_PALETTE.ceilingDark
          const gx = ((wx % 4) + 4) % 4
          const gy = ((wy % 4) + 4) % 4
          if (gx < 0.16 || gy < 0.16) {
            base = POV_PALETTE.ceilingBeam
          } else if (gx > 1.75 && gx < 2.25 && gy > 1.5 && gy < 2.5) {
            base = POV_PALETTE.ceilingLight
          }
          this.pixels[rowOffset + x] = mixAbgr(base, POV_PALETTE.fog, fogT * 0.9)
          wx += stepX
          wy += stepY
        }
      }
    }
  }

  private drawTiledWall(
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    zBottom: number,
    zTop: number,
    tex: PixelSurface,
    tileMeters: number,
    light: number,
    pose: CameraPose,
    fx: number,
    fy: number,
    rx: number,
    ry: number,
    focal: number,
    horizonY: number,
  ): void {
    const totalLen = Math.hypot(x1 - x0, y1 - y0)
    const tiles = Math.max(1, Math.round(totalLen / tileMeters))
    const dx = (x1 - x0) / tiles
    const dy = (y1 - y0) / tiles
    for (let i = 0; i < tiles; i++) {
      this.drawQuad(
        x0 + dx * i,
        y0 + dy * i,
        x0 + dx * (i + 1),
        y0 + dy * (i + 1),
        zBottom,
        zTop,
        tex,
        light,
        pose,
        fx,
        fy,
        rx,
        ry,
        focal,
        horizonY,
      )
    }
  }

  private drawQuad(
    wx0: number,
    wy0: number,
    wx1: number,
    wy1: number,
    zBottom: number,
    zTop: number,
    tex: PixelSurface,
    faceLight: number,
    pose: CameraPose,
    fx: number,
    fy: number,
    rx: number,
    ry: number,
    focal: number,
    horizonY: number,
  ): void {
    // Transform endpoints into camera space (r = right, d = forward depth)
    let r0 = (wx0 - pose.x) * rx + (wy0 - pose.y) * ry
    let d0 = (wx0 - pose.x) * fx + (wy0 - pose.y) * fy
    let r1 = (wx1 - pose.x) * rx + (wy1 - pose.y) * ry
    let d1 = (wx1 - pose.x) * fx + (wy1 - pose.y) * fy
    if (d0 <= NEAR_PLANE && d1 <= NEAR_PLANE) return
    if (d0 > VIEW_DISTANCE && d1 > VIEW_DISTANCE) return

    let u0 = 0
    let u1 = 1
    // Clip segment cleanly against near plane
    if (d0 < NEAR_PLANE) {
      const t = (NEAR_PLANE - d0) / (d1 - d0)
      r0 += (r1 - r0) * t
      u0 += (u1 - u0) * t
      d0 = NEAR_PLANE
    } else if (d1 < NEAR_PLANE) {
      const t = (NEAR_PLANE - d1) / (d0 - d1)
      r1 += (r0 - r1) * t
      u1 += (u0 - u1) * t
      d1 = NEAR_PLANE
    }

    const halfW = this.width * 0.5
    let sx0 = halfW + (r0 / d0) * focal
    let sx1 = halfW + (r1 / d1) * focal
    if (sx0 > sx1) {
      // Ensure left-to-right sweep while preserving texture orientation
      ;[sx0, sx1] = [sx1, sx0]
      ;[d0, d1] = [d1, d0]
      ;[u0, u1] = [u1, u0]
    }
    if (sx1 < 0 || sx0 >= this.width || sx1 - sx0 < 0.25) return

    const xStart = Math.max(0, Math.floor(sx0))
    const xEnd = Math.min(this.width - 1, Math.floor(sx1))
    const spanX = sx1 - sx0
    const invD0 = 1 / d0
    const invD1 = 1 / d1
    const uOverD0 = u0 * invD0
    const uOverD1 = u1 * invD1
    const topRel = zTop - pose.z
    const botRel = zBottom - pose.z
    const texW = tex.width
    const texH = tex.height
    const texPixels = tex.pixels
    const W = this.width
    const H = this.height

    for (let x = xStart; x <= xEnd; x++) {
      const t = (x + 0.5 - sx0) / spanX
      const invD = invD0 + (invD1 - invD0) * t
      const depth = 1 / invD
      if (depth < NEAR_PLANE || depth > VIEW_DISTANCE) continue

      const u = (uOverD0 + (uOverD1 - uOverD0) * t) * depth
      const tx = Math.min(texW - 1, Math.max(0, Math.floor(u * texW)))
      const yTopF = horizonY - topRel * focal * invD
      const yBotF = horizonY - botRel * focal * invD
      const spanY = yBotF - yTopF
      if (spanY < 0.5) continue

      const yStart = Math.max(0, Math.floor(yTopF))
      const yEnd = Math.min(H - 1, Math.floor(yBotF))
      const fogT = Math.min(0.92, depth / VIEW_DISTANCE)
      const invSpanY = texH / spanY

      for (let y = yStart; y <= yEnd; y++) {
        const idx = y * W + x
        if (depth >= this.zBuffer.data[idx]) continue
        const ty = Math.min(texH - 1, Math.max(0, Math.floor((y + 0.5 - yTopF) * invSpanY)))
        const sample = texPixels[ty * texW + tx]
        if (sample >>> 24 === 0) continue
        this.zBuffer.data[idx] = depth
        const shaded = faceLight < 0.99 ? shadeAbgr(sample, faceLight) : sample
        this.pixels[idx] = mixAbgr(shaded, POV_PALETTE.fog, fogT)
      }
    }
  }

  private drawSprite(
    pos: Vec3,
    worldW: number,
    worldH: number,
    sprite: PixelSurface,
    pose: CameraPose,
    fx: number,
    fy: number,
    rx: number,
    ry: number,
    focal: number,
    horizonY: number,
  ): void {
    const dx = pos[0] - pose.x
    const dy = pos[1] - pose.y
    const depth = dx * fx + dy * fy
    if (depth < NEAR_PLANE + 0.1 || depth > VIEW_DISTANCE) return
    const right = dx * rx + dy * ry
    const invD = 1 / depth
    const cx = this.width * 0.5 + right * focal * invD
    const cy = horizonY - (pos[2] - pose.z) * focal * invD
    const screenW = worldW * focal * invD
    const screenH = worldH * focal * invD
    const x0 = Math.max(0, Math.floor(cx - screenW * 0.5))
    const x1 = Math.min(this.width - 1, Math.floor(cx + screenW * 0.5))
    const y0 = Math.max(0, Math.floor(cy - screenH * 0.5))
    const y1 = Math.min(this.height - 1, Math.floor(cy + screenH * 0.5))
    if (x1 <= x0 || y1 <= y0) return

    const fogT = Math.min(0.85, depth / VIEW_DISTANCE)
    const texW = sprite.width
    const texH = sprite.height
    const src = sprite.pixels
    const W = this.width
    const leftF = cx - screenW * 0.5
    const topF = cy - screenH * 0.5

    for (let x = x0; x <= x1; x++) {
      const tx = Math.min(texW - 1, Math.max(0, Math.floor(((x - leftF) / screenW) * texW)))
      for (let y = y0; y <= y1; y++) {
        const idx = y * W + x
        if (depth >= this.zBuffer.data[idx]) continue
        const ty = Math.min(texH - 1, Math.max(0, Math.floor(((y - topF) / screenH) * texH)))
        const sample = src[ty * texW + tx]
        if (sample >>> 24 === 0) continue
        this.zBuffer.data[idx] = depth
        this.pixels[idx] = mixAbgr(sample, POV_PALETTE.fog, fogT)
      }
    }
  }

  private projectPoint(
    point: Vec3,
    pose: CameraPose,
    fx: number,
    fy: number,
    rx: number,
    ry: number,
    focal: number,
    horizonY: number,
  ): { x: number; y: number } | null {
    const dx = point[0] - pose.x
    const dy = point[1] - pose.y
    const depth = dx * fx + dy * fy
    if (depth < NEAR_PLANE) return null
    const right = dx * rx + dy * ry
    return {
      x: this.width * 0.5 + (right / depth) * focal,
      y: horizonY - ((point[2] - pose.z) / depth) * focal,
    }
  }
}
