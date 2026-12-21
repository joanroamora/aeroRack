# Local verification

## Phase 05

The full Windows check passed with 55 Python tests and eight Playwright tests, including the phase 04 suite. Python dependency consistency, Ruff checks and formatting, ESLint, TypeScript and the production Vite build passed. No remote jobs ran.

Inventory coverage includes deterministic generation, increasing discrepancy counts without changing physical stock, empty and full plans, independent record versions, package fit, EAN checksums, gate capacity, atomic rejection, transfer of existing digital errors and conservation through dispatch. Browser tests cover replay, label inspection, WMS approval and conflicts, rack editing, reset confirmation, English controls, export and a narrow Chrome viewport.

The local proxy returned 3,840 physical pallets and 65 differences for a 5,120-position scenario with seed 739 and 75% occupancy. Replaying the [contract example](inventory.md) yielded the expected missing physical pallet at R01-L02-C02 and additional physical pallet at R04-L03-C10.

[Inventory example and label](inventory.png)

## Phase 04

Local Windows checks on 2026-12-21 used Python 3.14.10 in .venv, Node 24.19.0, npm 11.17.0 and Chrome through the local Playwright package.

| Check | Observed result |
| --- | --- |
| Python dependency check and Ruff | Passed |
| Pytest unit and HTTP integration | 28 passed |
| ESLint, TypeScript and Vite production build | Passed |
| Playwright | 4 passed |
| Loopback smoke test | GET /, /api/health and backend /health returned HTTP 200 |
| Larger API case | 110 × 80 × 10 m, 16 aisles, 64 racks, 20 columns and four levels returned 5,120 locations. Last ID R64-L04-C20. |

The precision regression uses seed 21 to construct 400 layouts, each at two envelope sizes. An earlier implementation rounded independent half-millimetre ties in opposite directions. Anchoring each run once preserves the specified spacing. Tests also cover single-sided and segmented aisles, resource separation, impossible layouts, stable XYZ IDs, atomic moves and invalid API requests.

The browser suite checks the 240 and 320 location fixtures, individual positions, language and unit conversion, fitting a rotated plan, JSON export, drag validation, undo, redo, zoom, keyboard movement, resource counts and reset. A 390 × 844 Chrome viewport exercises the narrow layout. This does not test a physical mobile device. The smoke test is a sample, not a benchmark or a guarantee at the input limit. No remote workflow or hardware verification ran.

[Example plan](plan.png) • [Front elevation and coordinates](elevation.png)
