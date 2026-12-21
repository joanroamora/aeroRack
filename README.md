# Warehouse Project

AeroRack is the working title of the phase 04 planner. It models the geometry of an empty warehouse for later simulated drone inspections. The interface is available in Spanish and English. Technical documentation is in English.

## Start on this Windows workstation

Run from the repository root in PowerShell. The current workspace already has a local environment and dependencies.

```powershell
.\warehouse.cmd start
```

Open [the planner](http://localhost:3030/). The launcher runs the React client and FastAPI on loopback until Ctrl+C. Restart it after Python source changes. Vite handles frontend edits. [Health](http://127.0.0.1:8000/health) and [OpenAPI JSON](http://127.0.0.1:8000/openapi.json) are available locally.

## First setup on a clean checkout

Use an existing Python 3.14 installation, Node.js 24 with npm, and Chrome for browser tests. The example uses the Python path found on the development machine. Adapt that path if necessary. No activation, global package install, Docker, cloud keys or machine policy changes are required.

```powershell
New-Item -ItemType Directory -Force -Path .tmp | Out-Null
$env:TEMP = (Resolve-Path -LiteralPath .tmp).Path
$env:TMP = $env:TEMP
& "$env:LOCALAPPDATA\Programs\Python\Python314\python.exe" -I -B -m venv .venv
.\warehouse.cmd install
.\warehouse.cmd check
.\warehouse.cmd start
```

The install command reads requirements.lock and frontend/package-lock.json. Use it for setup, as npm ci rebuilds the local node_modules directory. Dependencies live under .venv and frontend/node_modules. The launcher scopes temporary files and package caches to .tmp and .cache. The initial dependency download needs registry access. Runtime uses bundled fonts and procedural artwork.

## Working with the plan

1. Rename the plan with the pencil. The flag changes interface language. In the settings, country sets a preferred unit, which you can independently override. Stored coordinates are always metres.
2. Set the envelope, rack runs, aisles, columns per rack level and level count. Further sections control pallets, gate counts, charging and the planned drone count. Generate to apply. If the envelope is too small, inspect the proposed minimum and optionally enlarge only the insufficient dimensions.
3. Select a level and click a rack cell. Use the front view to select another location and read its ID and XYZ centre at the storage surface. Empty levels have the same plan footprint.
4. Drag a rack along its assigned aisle or focus the rack and press the arrow keys for 0.1 m steps. The preview marks invalid destinations. The server accepts the complete arrangement atomically. Undo and redo apply to placement. Regeneration resets manual changes after confirmation.
5. Drag the background to pan, use the wheel or +/- to zoom and fit to recenter. Export downloads the last generated plan, including moves and metric geometry, as JSON. The server has no persistent storage. Reloading starts a fresh example. Reproduce an export through POST /warehouses using its config and moves fields.

## Verification

Run `.\warehouse.cmd check` from the root. It checks the installed Python packages, Ruff, Pytest, ESLint, TypeScript, Vite and Playwright. Browser tests start local servers when needed or reuse an already running pair. They write screenshots and failure evidence under .tmp. The optional manual GitHub Actions workflow uses a Windows runner. This project has no automatic remote trigger.

See [verification](docs/verification.md), [domain and API](docs/domain.md), [decisions](docs/decisions.md), [scope](PROJECT_MASTER.md), [architecture](ARCHITECTURE.md) and [roadmap](ROADMAP.md).

## Limits

This build covers phases 01–04. It does not simulate stock, missions, charging or physical flights. The counts and floor clearances are modeling choices. They cannot establish structural safety, actual drone capacity, flight feasibility or commercial returns. The local generator supports up to 50,000 positions, constrained further by geometry. Detailed pixel slots are simplified above 3,500 slots per level. The inspector still exposes every position.
