/**
 * 16-bit palette & fast ABGR (little-endian RGBA) color math for the software renderer.
 */

export function rgbaToAbgr(r: number, g: number, b: number, a = 255): number {
  return ((a & 255) << 24) | ((b & 255) << 16) | ((g & 255) << 8) | (r & 255)
}

export function hexToAbgr(hex: string, alpha = 255): number {
  const clean = hex.startsWith("#") ? hex.slice(1) : hex
  const full =
    clean.length === 3
      ? clean[0] + clean[0] + clean[1] + clean[1] + clean[2] + clean[2]
      : clean
  const n = Number.parseInt(full, 16)
  return rgbaToAbgr((n >> 16) & 255, (n >> 8) & 255, n & 255, alpha)
}

export function hslStringToAbgr(hsl: string, alpha = 255): number {
  const match = /hsl\(\s*([\d.]+)\s*,\s*([\d.]+)%\s*,\s*([\d.]+)%\s*\)/.exec(hsl)
  if (!match) return rgbaToAbgr(70, 120, 190, alpha)
  const h = (((Number(match[1]) % 360) + 360) % 360) / 360
  const s = Number(match[2]) / 100
  const l = Number(match[3]) / 100
  const hue2rgb = (p: number, q: number, t: number) => {
    let tt = t
    if (tt < 0) tt += 1
    if (tt > 1) tt -= 1
    if (tt < 1 / 6) return p + (q - p) * 6 * tt
    if (tt < 1 / 2) return q
    if (tt < 2 / 3) return p + (q - p) * (2 / 3 - tt) * 6
    return p
  }
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s
  const p = 2 * l - q
  return rgbaToAbgr(
    Math.round(hue2rgb(p, q, h + 1 / 3) * 255),
    Math.round(hue2rgb(p, q, h) * 255),
    Math.round(hue2rgb(p, q, h - 1 / 3) * 255),
    alpha,
  )
}

export function mixAbgr(color: number, fog: number, t: number): number {
  const k = Math.min(1, Math.max(0, t))
  const inv = 1 - k
  const r = Math.round((color & 255) * inv + (fog & 255) * k)
  const g = Math.round(((color >> 8) & 255) * inv + ((fog >> 8) & 255) * k)
  const b = Math.round(((color >> 16) & 255) * inv + ((fog >> 16) & 255) * k)
  return (255 << 24) | (b << 16) | (g << 8) | r
}

export function shadeAbgr(color: number, factor: number): number {
  const r = Math.min(255, Math.max(0, Math.round((color & 255) * factor)))
  const g = Math.min(255, Math.max(0, Math.round(((color >> 8) & 255) * factor)))
  const b = Math.min(255, Math.max(0, Math.round(((color >> 16) & 255) * factor)))
  return (color & 0xff000000) | (b << 16) | (g << 8) | r
}

export const POV_PALETTE = {
  fog: hexToAbgr("#162336"),
  ceilingDark: hexToAbgr("#1c2b40"),
  ceilingBeam: hexToAbgr("#283b54"),
  ceilingLight: hexToAbgr("#4f739a"),
  floorBase: hexToAbgr("#5a697b"),
  floorTile: hexToAbgr("#4d5b6c"),
  floorAisle: hexToAbgr("#6c7d91"),
  floorStripe: hexToAbgr("#d8e3f0"),
  floorCaution: hexToAbgr("#f4b637"),
  ink: hexToAbgr("#132033"),
  beamOrange: hexToAbgr("#e07428"),
  beamHighlight: hexToAbgr("#ffca76"),
  palletWood: hexToAbgr("#9e6c3d"),
  palletShadow: hexToAbgr("#5e3e22"),
  boxBase: hexToAbgr("#d99a4e"),
  boxTop: hexToAbgr("#f5c87b"),
  boxTape: hexToAbgr("#f8e0a9"),
  boxOutline: hexToAbgr("#7d4920"),
  binBase: hexToAbgr("#3fa396"),
  binTop: hexToAbgr("#88dfd0"),
  binRecess: hexToAbgr("#1d6467"),
  binOutline: hexToAbgr("#14494c"),
  labelWhite: hexToAbgr("#fcf7e6"),
  gateIn: hexToAbgr("#08a790"),
  gateInLight: hexToAbgr("#68e0bf"),
  gateOut: hexToAbgr("#ea7625"),
  gateOutLight: hexToAbgr("#ffc471"),
  chargerDark: hexToAbgr("#373267"),
  chargerMid: hexToAbgr("#6852cb"),
  chargerLight: hexToAbgr("#a7a0fb"),
  white: hexToAbgr("#ffffff"),
}
