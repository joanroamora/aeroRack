export type Vec3 = [number, number, number]

export type CameraPose = {
  x: number
  y: number
  z: number
  yaw: number
  pitch: number
  fov: number
}

export type PovActivity =
  | "idle"
  | "queued"
  | "charging"
  | "blocked"
  | "transit"
  | "inspecting"
  | "verifying"
  | "patrolling"
  | "returning"

export type PovElectrical = {
  powerW: number
  voltageV: number
  currentA: number
  tempC: number
  sohPct: number
  autonomyS: number
}

export type DronePovSnapshot = {
  id: string
  model: string
  position: Vec3
  nextPosition: Vec3 | null
  state: string
  stateLabel: string
  taskLabel: string
  activity: PovActivity
  location: string
  locationLabel: string
  level: number | null
  pct: number
  occluded: boolean
  electrical?: PovElectrical
}

export type NeighborDrone = {
  id: string
  position: Vec3
  state: string
  focused: boolean
  colorHex: string
}

export type CargoVisual = {
  packaging: "box" | "bin"
  fillRatio: number
  barcode: string
}

export type PovSceneInput = {
  active: DronePovSnapshot
  neighbors: NeighborDrone[]
  scanTarget: Vec3 | null
  scanColor: string
  scanActive: boolean
  simTimeS: number
  playing: boolean
}
