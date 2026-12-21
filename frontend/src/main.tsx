import { useState, useEffect, useRef } from "react"
import { createRoot } from "react-dom/client"
import { ChevronDown, Download, Pencil, SlidersHorizontal, X, AlertCircle } from "lucide-react"
import "@fontsource-variable/inter"
import "./style.css"
import Settings from "./Settings"
import Workspace from "./Workspace"
import {
  display,
  generate,
  initial,
  lengths,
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
  const [unit, units] = useState<Unit>("m")
  const [region, country] = useState<Profile>("CO")
  const [config, update] = useState(initial)
  const [plan, show] = useState<Plan>()
  const [generation, restart] = useState(0)
  const [level, setLevel] = useState(1)
  const [issue, warn] = useState<Issue>()
  const [busy, wait] = useState(false)
  const [history, record] = useState<Moves[]>([{}])
  const [index, jump] = useState(0)
  const [mobile, open] = useState(false)
  const [name, setName] = useState("")
  const [editing, rename] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const t = strings[language]
  const title = name || t.warehouse + " 01"
  const moves = history[index]
  useEffect(() => {
    document.documentElement.lang = language
    document.title = "AeroRack · " + t.title
  }, [language, t])
  async function request(c: Config, next: Moves[], i: number, regenerate = false) {
    if (busy) return
    wait(true)
    warn(undefined)
    try {
      const result = await generate(c, next[i])
      show(result)
      record(next)
      jump(i)
      if (regenerate) {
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
    if (index > 0 && !confirm(t.remove)) return
    void request(c, [{}], 0, true)
  }
  function download() {
    if (!plan) return
    const data = { version: 1, name: title, region, unit, level, moves, ...plan }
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
        <div className="actions">
          <label className="lang">
            <span className={"flag " + language} />
            <span>{language === "es" ? "Español" : "English"}</span>
            <ChevronDown size={14} />
            <select
              aria-label={t.language}
              value={language}
              onChange={(e) => languageChange(e.target.value as Language)}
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
          {mobile ? t.close : t.config}
        </button>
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
            if (confirm(t.resetQuestion)) {
              units("m")
              country("CO")
              void request(initial, [{}], 0, true)
            }
          }}
          apply={() => apply(config)}
          busy={busy}
          pending={!!pending}
        />
        <section className="surface">
          {plan ? (
            <Workspace
              key={generation}
              plan={plan}
              level={level}
              setLevel={setLevel}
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
