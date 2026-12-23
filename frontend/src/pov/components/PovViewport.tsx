import { useEffect, useMemo, useRef, useState } from "react"
import { Maximize2, Minimize2, Video, X } from "lucide-react"
import type { Stock } from "../../inventory/model"
import type { Language, Plan, Unit } from "../../model"
import type { PovTelemetrySource } from "../adapters/PovSource"
import { DoomRenderer } from "../engine/DoomRenderer"
import { HudRenderer } from "../hud/HudRenderer"
import { povText } from "../hud/text"
import { CameraController } from "../scene/CameraController"
import { WarehouseScene3D } from "../scene/WarehouseScene3D"
import "./style.css"

type Props = {
  plan: Plan
  stock?: Stock
  source: PovTelemetrySource
  language: Language
  unit: Unit
}

/**
 * Reusable 16-bit Doom-style real-time Drone PoV camera viewport.
 * Runs its own 60 FPS requestAnimationFrame loop decoupled from React re-renders.
 */
export function PovViewport({ plan, stock, source, language, unit }: Props) {
  const [open, setOpen] = useState(false)
  const [expanded, setExpanded] = useState(false)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const sourceRef = useRef(source)
  const langRef = useRef(language)
  const unitRef = useRef(unit)
  sourceRef.current = source
  langRef.current = language
  unitRef.current = unit

  const scene = useMemo(() => new WarehouseScene3D(plan, stock), [plan, stock])
  const camera = useMemo(() => new CameraController(), [])
  const renderer = useMemo(() => new DoomRenderer(320, 180), [])
  const hud = useMemo(() => new HudRenderer(), [])

  const t = povText(language)
  const options = source.getDroneOptions()
  const activeId = source.getActiveDroneId()

  useEffect(() => {
    camera.reset()
  }, [camera, plan])

  useEffect(() => {
    if (!open) return
    let rafId = 0
    let lastTs = performance.now()
    const loop = (now: number) => {
      const dt = Math.min(0.1, Math.max(0.001, (now - lastTs) / 1000))
      lastTs = now
      const canvas = canvasRef.current
      const ctx = canvas?.getContext("2d")
      const input = sourceRef.current.getSceneInput(scene)
      if (ctx && input) {
        const pose = camera.update(input.active, scene, dt)
        renderer.render(ctx, scene, pose, input, now / 1000)
        hud.render(
          ctx,
          renderer.width,
          renderer.height,
          pose,
          input.active,
          langRef.current,
          unitRef.current,
        )
      }
      rafId = window.requestAnimationFrame(loop)
    }
    rafId = window.requestAnimationFrame(loop)
    return () => window.cancelAnimationFrame(rafId)
  }, [open, scene, camera, renderer, hud])

  if (!options.length) return null

  if (!open) {
    return (
      <button
        type="button"
        className="povLauncher floating"
        onClick={() => setOpen(true)}
        aria-label={t.open}
        title={t.open}
      >
        <Video size={16} />
        <span>{t.title}</span>
      </button>
    )
  }

  return (
    <section
      className={"povWindow floating" + (expanded ? " expanded" : "")}
      aria-label={t.title}
      data-pov-viewport="true"
    >
      <div className="povHeader">
        <Video size={14} />
        <b>{t.title}</b>
        <div className="povDrones">
          {options.map((opt) => (
            <button
              key={opt.id}
              type="button"
              aria-pressed={opt.id === activeId}
              onClick={() => source.selectDrone(opt.id)}
            >
              {opt.id}
            </button>
          ))}
        </div>
        <button
          type="button"
          className="icon"
          aria-label={expanded ? t.shrink : t.expand}
          title={expanded ? t.shrink : t.expand}
          onClick={() => setExpanded(!expanded)}
        >
          {expanded ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
        </button>
        <button
          type="button"
          className="icon"
          aria-label={t.close}
          title={t.close}
          onClick={() => setOpen(false)}
        >
          <X size={14} />
        </button>
      </div>
      <div className="povFrame">
        <canvas ref={canvasRef} width={320} height={180} />
      </div>
    </section>
  )
}
