import type { Language } from "../../model"

const es = {
  title: "Cámara PoV",
  open: "Abrir vista PoV",
  close: "Ocultar PoV",
  expand: "Ampliar vista PoV",
  shrink: "Reducir vista PoV",
  sim: "SIM 16-BIT",
  altitude: "ALT",
  battery: "BAT",
  target: "OBJ",
  heading: "HDG",
  occluded: "SEÑAL OBSTRUIDA · ILEGIBLE",
  scanning: "ESCANEANDO",
  verifying: "VERIFICANDO",
  charging: "EN CARGA",
  idle: "EN BASE",
  levelShort: "N",
  noDrones: "Sin drones activos",
}

const en: Record<keyof typeof es, string> = {
  title: "PoV Camera",
  open: "Open PoV view",
  close: "Hide PoV",
  expand: "Expand PoV view",
  shrink: "Shrink PoV view",
  sim: "16-BIT SIM",
  altitude: "ALT",
  battery: "BAT",
  target: "TGT",
  heading: "HDG",
  occluded: "SIGNAL OCCLUDED · UNREADABLE",
  scanning: "SCANNING",
  verifying: "VERIFYING",
  charging: "CHARGING",
  idle: "AT BASE",
  levelShort: "L",
  noDrones: "No active drones",
}

export function povText(language: Language) {
  return language === "es" ? es : en
}
