# Warehouse Project

AeroRack is the working title of the warehouse and inventory simulator. Phase 06 adds simulated drone battery trials to the warehouse and stock workflows. The interface is available in Spanish and English. Technical documentation is in English.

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

1. Rename the plan with the pencil. The language flag selects English with US units (ft, ft², ft³) or Spanish with Colombian units (m, m², m³). Country and units can still be overridden in settings. Switching languages changes presentation without regenerating the plan or inventory. Exported coordinates use metres regardless of the display unit.
2. Set the envelope, rack runs, aisles, columns per rack level and level count. Further sections control pallets, gate counts, charging and the planned drone count. Generate to apply. If the envelope is too small, inspect the proposed minimum and optionally enlarge only the insufficient dimensions.
3. Select a level and click a rack cell. The picker, rack shading, legend and front view share the same level colors. The first three levels use blue, green and violet. The level number remains visible. Use the front view to select another location and read its ID and XYZ centre at the storage surface.
4. Drag a rack along its assigned aisle or focus the rack and press the arrow keys for 0.1 m steps. The preview marks invalid destinations. The server accepts the complete arrangement atomically. Undo and redo apply to placement. Regeneration resets manual changes after confirmation.
5. Drag the background to pan, use the wheel or +/- to zoom and fit to recenter. Export downloads the last generated plan, including moves and metric geometry, as JSON. The server has no persistent storage. Reloading starts a fresh example. Reproduce an export through POST /warehouses using its config and moves fields.

## Working with inventory

1. Open **Inventory** on a generated plan. Choose a seed, initial physical occupancy and the exact number of positions with induced WMS differences. **Randomize** initializes both ledgers. **Start empty** leaves all locations empty and retains the catalog.
2. Toggle **Physical** and **WMS**. Cardboard boxes are amber, containers teal and free positions use the current level color. Red markers identify the operator's test discrepancies. Select a difference to jump to the correct rack and level. Inspect the front view for quantities, package dimensions, volume and a simulated barcode. Switch layers to see the corresponding label.
3. **Receive** stages a labeled pallet at a free receiving gate. **Put away** moves it to a storage position. **Transfer** moves a stored pallet between positions. **Dispatch** removes it through a shipping gate. Enter or select location IDs, or pick a source or destination on the plan. Enable **Also post to WMS** for each action that should change digital records.
4. A rack adjustment preserves stock by location ID. Regeneration or a new scenario asks before replacing inventory. Export before refreshing the page to retain the scenario, both ledgers and the event history. See the [replay contract](docs/inventory.md).

![Inventory view](docs/inventory.png)

## Running a fleet trial

1. Under **Plan → Gates and equipment**, choose the number of drones, charging stations and ports per station. Generate the plan. The example starts with two drones and two ports at one station.
2. Open **Fleet**, select a drone and pick its commercial model. Expand **Published data** for sources. Adjust initial charge, reserve, estimated speeds, endurance and charging time per unit. Price in USD and scenario tier are optional. English defaults to ft/s and lb, Spanish to m/s and kg.
3. Choose **Run cycle**. Watch each drone go to its aisle, hover, return and recharge. Select a marker or a row to see its status and cycle totals. Pause, drag the clock, use **Next state** or jump to the end. Try two EYESEE units on one port to see a queue.
4. Export the plan to keep the inputs and predicted trace. The [fleet contract](docs/fleet.md) explains reference hardware, assumptions, limitations and replay.

![Battery trials for a two-drone fleet](docs/fleet.png)

## Verification

Run `.\warehouse.cmd check` from the root. It checks the installed Python packages, Ruff, Pytest, ESLint, TypeScript, Vite and Playwright. Browser tests start local servers when needed or reuse an already running pair. They write screenshots and failure evidence under .tmp. The optional manual GitHub Actions workflow uses a Windows runner. This project has no automatic remote trigger.

See [verification](docs/verification.md), [domain and API](docs/domain.md), [decisions](docs/decisions.md), [scope](PROJECT_MASTER.md), [architecture](ARCHITECTURE.md) and [roadmap](ROADMAP.md).

## Limits

This build covers phases 01–06. The energy trial uses a fixed test path. Mission allocation, collision avoidance, inspections and real aircraft control are outside this release. The counts and floor clearances are modeling choices. They cannot establish structural safety, actual drone capacity, flight feasibility or commercial returns. The local generator supports up to 50,000 positions, constrained further by geometry. Detailed pixel slots are simplified above 3,500 slots per level. The inspector still exposes every position.
