import { useState, useEffect, useRef } from "react"
import { createRoot } from "react-dom/client"
import {
  ChevronDown,
  Download,
  Pencil,
  SlidersHorizontal,
  X,
  AlertCircle,
  Boxes,
  LayoutGrid,
  Drone,
  ListChecks,
} from "lucide-react"
import "@fontsource-variable/inter"
import "./style.css"
import "./inventory/style.css"
import "./fleet/style.css"
import "./mission/style.css"
import { useMission } from "./mission/model"
import { MissionPanel } from "./mission/Panel"
import { copy } from "./mission/text"
import { FleetPanel } from "./fleet/Panel"
import { useFleet } from "./fleet/model"
import { fleetText } from "./fleet/text"
import Panel from "./inventory/Panel"
import {
  simulate,
  stockText,
  type Stock,
  type Layer,
  type Scenario,
  type Command,
} from "./inventory/model"
import Settings from "./Settings"
import Workspace from "./Workspace"
import {
  display,
  generate,
  initial,
  lengths,
  locales,
  preferredUnits,
  strings,
  type Issue,
  type Config,
  type Plan,
  type Moves,
  type Unit,
  type Language,
  type Profile,
} from "./model"

function App() {
  const [language, languageChange] = useState<Language>("es")
  const [unit, units] = useState<Unit>(preferredUnits[locales.es.region])
  const [region, country] = useState<Profile>(locales.es.region)
  function changeLanguage(next: Language) {
    const profile = locales[next].region
    languageChange(next)
    country(profile)
    units(preferredUnits[profile])
  }
  const [config, update] = useState(initial)
  const [plan, show] = useState<Plan>()
  const [generation, restart] = useState(0)
  const [level, setLevel] = useState(1)
  const [stock, setStock] = useState<Stock>()
  const [section, tab] = useState<"plan" | "inventory" | "fleet" | "mission">("plan")
  const inspecting = section === "mission"
  const inventory = section === "inventory",
    flying = section === "fleet"
  const [layer, setLayer] = useState<Layer>("physical")
  const [selected, select] = useState("")
  const [stockError, setError] = useState("")
  const [issue, warn] = useState<Issue>()
  const [waiting, wait] = useState(false)
  const [history, record] = useState<Moves[]>([{}])
  const [index, jump] = useState(0)
  const [mobile, open] = useState(false)
  const [name, setName] = useState("")
  const [editing, rename] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const t = strings[language]
  const s = stockText[language]
  const title = name || t.warehouse + " 01"
  const moves = history[index]
  const fleet = useFleet(plan, moves)
  const mission = useMission(plan, moves, level, fleet, stock, setStock)
  const busy = waiting || fleet.busy || mission.busy
  const missionTitle = copy(language).title
  const fleetLevel = flying && fleet.playing ? fleet.rows[fleet.selected]?.frame.level : null
  useEffect(() => {
    if (fleetLevel) setLevel(fleetLevel)
  }, [fleetLevel])
  useEffect(() => {
    if (!inspecting) return
    if (mission.followLevel) setLevel(mission.followLevel)
    if (mission.phase === "review") open(true)
  }, [inspecting, mission.followLevel, mission.focused, mission.phase])
  const fleetTitle = fleetText[language].title
  function choose(id: string) {
    select(id)
    const match = /-L(\d+)-/.exec(id)
    if (match) setLevel(Number(match[1]))
  }
  function chooseLevel(n: number) {
    setLevel(n)
    if (selected.startsWith("R"))
      select(selected.replace(/-L\d+-/, "-L" + String(n).padStart(2, "0") + "-"))
  }
  async function run(scenario: Scenario, commands: Command[]) {
    if (!plan || busy) return false
    wait(true)
    warn(undefined)
    setError("")
    try {
      const next = await simulate(
        plan,
        moves,
        scenario,
        commands,
        commands.length ? stock?.adjustments : [],
      )
      mission.reset()
      setStock(next)
      setLayer("physical")
      const last = commands.at(-1)
      choose(last ? (last.action === "dispatch" ? last.source : last.destination) : "")
      open(false)
      return true
    } catch (e) {
      setError(e instanceof Error ? e.message : "offline")
      return false
    } finally {
      wait(false)
    }
  }
  useEffect(() => {
    document.documentElement.lang = locales[language].tag
    document.title = "AeroRack · " + t.title
  }, [language, t])
  async function request(c: Config, next: Moves[], i: number, regenerate = false, reset = false) {
    if (busy) return
    wait(true)
    warn(undefined)
    try {
      const result = await generate(c, next[i])
      mission.reset(regenerate)
      show(result)
      record(next)
      jump(i)
      if (regenerate) {
        fleet.resize(reset ? 0 : result.config.drones)
        setStock(undefined)
        select("")
        setError("")
        setLayer("physical")
        update(result.config)
        open(false)
        setLevel(1)
        restart((g) => g + 1)
      }
    } catch (e) {
      warn((e as Issue)?.code && !(e instanceof Error) ? (e as Issue) : { code: "offline" })
    } finally {
      wait(false)
    }
  }
  useEffect(() => {
    void request(initial, [{}], 0, true)
  }, [])
  function apply(c: Config) {
    if (Object.values(c).some((n) => typeof n === "number" && !Number.isFinite(n))) {
      warn({ code: "invalid" })
      return
    }
    if (stock ? !confirm(s.clearPlan) : index > 0 && !confirm(t.remove)) return
    void request(c, [{}], 0, true)
  }
  function download() {
    if (!plan) return
    const data = {
      version: 1,
      name: title,
      language,
      region,
      unit,
      geometryUnit: "m",
      level,
      moves,
      ...plan,
      inventory: stock,
      fleet: fleet.snapshot,
      mission: mission.snapshot,
    }
    const url = URL.createObjectURL(
      new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }),
    )
    const a = document.createElement("a")
    a.href = url
    a.download = title.replace(/[^a-zA-Z0-9_-]/g, "-") + ".json"
    a.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }
  const hint = issue?.minimum
  const msg = () => {
    if (!issue) return
    const code = issue.code
    if (code === "aisles") return t.few
    if (code === "range" && issue.field) {
      const metric = lengths.includes(issue.field)
      const fmt = (n: number) => (metric ? display(n, unit) : n)
      return (
        t[issue.field] +
        " · " +
        t.range +
        " (" +
        fmt(issue.lower!) +
        " – " +
        fmt(issue.upper!) +
        (metric ? " " + unit : "") +
        ")"
      )
    }
    return t[code as keyof typeof t] || t.invalid
  }
  const pending =
    plan &&
    Object.keys(config).some(
      (key) => config[key as keyof Config] !== plan.config[key as keyof Config],
    )
  return (
    <div className="app">
      <header>
        <div className="brand">
          <img src="/crate.svg" alt="" />
          AeroRack
        </div>
        <span className="divider" />
        {editing ? (
          <form
            onSubmit={(e) => {
              e.preventDefault()
              input.current?.blur()
            }}
          >
            <input
              ref={input}
              maxLength={50}
              autoFocus
              defaultValue={title}
              aria-label={t.name}
              onBlur={(e) => {
                setName(e.target.value.trim())
                rename(false)
              }}
            />
          </form>
        ) : (
          <button className="name" onClick={() => rename(true)} title={t.name}>
            <span>{title}</span>
            <Pencil size={14} />
          </button>
        )}
        <nav
          className="sectionTabs"
          onClickCapture={() => {
            if (inspecting) mission.pause()
          }}
        >
          <button
            aria-pressed={section === "plan"}
            aria-label={t.plan}
            disabled={busy}
            onClick={() => {
              fleet.pause()
              tab("plan")
              open(false)
              setError("")
            }}
          >
            <LayoutGrid size={16} />
            <span>{t.plan}</span>
          </button>
          <button
            aria-pressed={inventory}
            aria-label={s.inventory}
            disabled={!plan || busy}
            onClick={() => {
              fleet.pause()
              tab("inventory")
              open(true)
              setError("")
              warn(undefined)
            }}
          >
            <Boxes size={17} />
            <span>{s.inventory}</span>
          </button>
          <button
            aria-pressed={flying}
            aria-label={fleetTitle}
            disabled={!plan || busy}
            onClick={() => {
              void fleet.load()
              tab("fleet")
              open(true)
              choose("")
              setError("")
              warn(undefined)
            }}
          >
            <Drone size={18} />
            <span>{fleetTitle}</span>
          </button>
          <button
            aria-pressed={inspecting}
            aria-label={missionTitle}
            disabled={!plan || busy}
            onClick={() => {
              fleet.pause()
              void fleet.load()
              tab("mission")
              open(true)
              choose("")
              setError("")
              warn(undefined)
            }}
          >
            <ListChecks size={17} />
            <span>{missionTitle}</span>
          </button>
        </nav>
        <div className="actions">
          <label className="lang">
            <span className={"flag " + language} />
            <span>{language === "es" ? "Español" : "English"}</span>
            <ChevronDown size={14} />
            <select
              aria-label={t.language}
              value={language}
              onChange={(e) => changeLanguage(e.target.value as Language)}
            >
              <option value="es">Español (CO)</option>
              <option value="en">English (US)</option>
            </select>
          </label>
          <button
            className="export"
            title={t.file}
            aria-label={t.export}
            onClick={download}
            disabled={!plan || busy}
          >
            <Download size={16} />
            <span>{t.export}</span>
          </button>
        </div>
      </header>
      <main className={mobile ? "expanded" : ""}>
        <button className="toggle" onClick={() => open(!mobile)}>
          {mobile ? <X size={17} /> : <SlidersHorizontal size={17} />}
          {mobile
            ? t.close
            : inventory
              ? s.inventory
              : flying
                ? fleetTitle
                : inspecting
                  ? missionTitle
                  : t.config}
        </button>
        {inspecting && plan ? (
          <MissionPanel
            m={mission}
            plan={plan}
            fleet={fleet}
            language={language}
            unit={unit}
            pending={!!pending}
            busy={busy}
            seed={
              stock
                ? undefined
                : async () => {
                    const ok = await run(
                      { seed: 2026, occupancy: 75, discrepancies: Math.min(plan.positions, 6) },
                      [],
                    )
                    open(true)
                    return ok
                  }
            }
            close={() => open(false)}
          />
        ) : flying && plan ? (
          <FleetPanel
            fleet={{
              ...fleet,
              edit: (changes) => {
                mission.reset()
                fleet.edit(changes)
              },
            }}
            language={language}
            unit={unit}
            pending={!!pending}
            close={() => open(false)}
            ports={plan.stations.length * plan.config.capacity}
            gates={plan.gates.length}
            levels={plan.config.levels}
          />
        ) : inventory && plan ? (
          <Panel
            key={generation}
            plan={plan}
            stock={stock}
            language={language}
            busy={busy}
            pending={!!pending}
            layer={layer}
            setLayer={setLayer}
            selection={selected}
            choose={(id) => {
              choose(id)
              open(false)
            }}
            run={run}
            error={
              stockError ? (stockError in s ? s[stockError as keyof typeof s] : s.parameters) : ""
            }
          />
        ) : (
          <Settings
            config={config}
            update={(c) => {
              update(c)
              warn(undefined)
            }}
            region={region}
            country={country}
            unit={unit}
            units={units}
            t={t}
            reset={() => {
              if (!busy && confirm(stock ? t.resetQuestion + " " + s.clearPlan : t.resetQuestion)) {
                changeLanguage(language)
                void request(initial, [{}], 0, true, true)
              }
            }}
            apply={() => apply(config)}
            busy={busy}
            pending={!!pending}
          />
        )}
        <section className="surface">
          {plan ? (
            <Workspace
              key={generation}
              plan={plan}
              fleet={flying ? fleet : undefined}
              mission={inspecting ? mission : undefined}
              openMission={() => open(true)}
              level={level}
              setLevel={chooseLevel}
              stock={inspecting ? undefined : stock}
              physicalStock={stock}
              layer={inventory ? layer : "physical"}
              language={language}
              selection={inspecting ? "" : selected}
              choose={inspecting ? mission.choose : choose}
              t={t}
              unit={unit}
              busy={busy}
              undo={index > 0 ? () => request(plan.config, history, index - 1) : undefined}
              redo={
                index < history.length - 1
                  ? () => request(plan.config, history, index + 1)
                  : undefined
              }
              move={(id, p) => {
                const next = [...history.slice(0, index + 1), { ...moves, [id]: p }].slice(-100)
                void request(plan.config, next, next.length - 1)
              }}
              error={() => warn({ code: "moveError" })}
            />
          ) : (
            <div className="loading">{busy ? t.loading : ""}</div>
          )}
        </section>
        {issue && (
          <div role="alert" className="alert floating">
            <AlertCircle size={19} />
            <div>
              {msg()}
              {hint && (
                <>
                  <strong>
                    {[hint.width, hint.depth, hint.height].map((n) => display(n, unit)).join(" × ")}{" "}
                    {unit}
                  </strong>
                  <button
                    className="fix"
                    onClick={() =>
                      apply({
                        ...config,
                        width: Math.max(config.width, hint.width),
                        depth: Math.max(config.depth, hint.depth),
                        height: Math.max(config.height, hint.height),
                      })
                    }
                  >
                    {t.expand}
                  </button>
                </>
              )}
            </div>
            <button aria-label={t.close} className="icon" onClick={() => warn(undefined)}>
              <X />
            </button>
          </div>
        )}
      </main>
    </div>
  )
}
createRoot(document.getElementById("root")!).render(<App />)
