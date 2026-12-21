// Keep the same hue for a level in the plan, picker and rack elevation.
const hues = [215, 133, 282, 193, 318, 90]

export function levelPalette(level: number) {
  const index = level - 1
  const hue = hues[index % hues.length] + 2 * Math.floor(index / hues.length)
  const bright = hue < 210
  const shade = (lightness: number) => "hsl(" + hue + ", 55%, " + lightness + "%)"
  return {
    accent: shade(bright ? 28 : 42),
    shadow: shade(bright ? 24 : 32),
    rail: shade(bright ? 35 : 43),
    face: shade(bright ? 47 : 54),
    edge: shade(64),
    light: shade(75),
  }
}
