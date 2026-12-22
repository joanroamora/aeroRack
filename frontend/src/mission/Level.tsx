import type { Language } from "../model"
import { strings } from "../model"
import { levelPalette } from "../rendering/levels"

export function Level({
  number,
  language,
  destination = false,
}: {
  number: number
  language: Language
  destination?: boolean
}) {
  return (
    <span
      className="flightLevel"
      data-level={number}
      style={{ background: levelPalette(number).accent }}
    >
      {destination ? "→ " : ""}
      {strings[language].level} {number}
    </span>
  )
}
