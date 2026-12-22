# Local verification

## Phases 07–11

The Windows check passed with 105 Python tests and 19 Chrome Playwright tests, including earlier workflows. Package consistency, Ruff, formatting, ESLint, TypeScript and the Vite production build passed. No remote service, camera, aircraft or external WMS was used.

The single-rack test assigned 15 slots to each of two drones and returned 30 distinct observations. Route tests cover both aisle orientations, low initial charge, idle units, uneven splits and more drones than targets. A browser test followed three inspections from R01-L01-C05 to R02-L01-C05 and then R02-L03-C05, checking the two approach points, level selection, scan indicator, visit count and translated level badge. In an additional paused browser run with 120 tasks per drone, selecting D02 showed level 1 and selecting D01 showed level 2 while both were capturing.

The browser tests cover the three level colors, automatic inspection, manual slot selection, rack and level scopes, human validation and reinspection, one-event stepping, pause, stop, reset, language changes, a 390 × 844 viewport, CSV and JSON downloads, price-sensitive ROI, canceling approval and confirming a WMS adjustment. With sensor failures disabled, the example detected six seeded discrepancies in 240 positions. Approval changed only the WMS revision. Backend tests include false readings, unreadable evidence, reserve, shared ports, displaced pallets, replay after approval and rejection of inconsistent batches.

### Repeated HTTP scenarios

Run through the local proxy with seed 2026, 75% occupancy, six induced differences in the warehouse, default sensor assumptions and no movements. The selected IDs follow rack, level and column order. The two runs of each scenario returned equal complete JSON responses. Every selected ID had a reading, including explicitly unreadable attempts. The minimum battery stayed at or above 20%. Reservation intervals for the same zone never overlapped.

| Measure | Default 30 × 20 m plan | 110 × 80 × 10 m plan |
| --- | ---: | ---: |
| Aisles, racks, columns, levels | 4, 8, 10, 3 | 16, 64, 20, 4 |
| Selected / total slots | 240 / 240 | 5,000 / 5,120 |
| Assigned models in order | EYESEE, Matrice 4E | EYESEE, Matrice 4E, Logis, EYESEE |
| Events / charge starts | 781 / 0 | 15,534 / 22 |
| Virtual seconds | 596.982 | 47,004.802 |
| Readable / unreadable | 234 / 6 | 4,900 / 100 |
| Exact reading rate | 97.50% | 97.34% |
| True positives / false positives / false negatives | 6 / 0 / 0 | 5 / 33 / 1 |

Revisiting the six unreadable locations in observation order kept the first 781 events unchanged and produced 240 readable results with 866.36 total virtual seconds. The mobile test reproduced the batch reinspection with 246 total observations. These numbers are specific to this seed. The larger case illustrates how a high overall reading accuracy can still produce many false alarms.

At the illustrative USD 10 per manual hour and 60 slots per hour, the small run has a four-hour manual baseline costing USD 40. At USD 1 per attempted slot the modeled customer fee is USD 240, exceeding that baseline by USD 200. Matching the manual baseline would require a price of roughly USD 0.1667 per slot. Investment estimates require supplied acquisition prices. These are internal scenarios rather than market validation.

[Two simultaneous inspections](mission-pair.png) · [Level 3 review](level-review.png) · [Earlier mobile report](mission-report-mobile.png) · [Reproduction and assumptions](missions.md)

## Phase 06

The full local Windows check passed with 80 Python tests and 11 Playwright tests. Package consistency, Ruff checks and formatting, ESLint, TypeScript and the production Vite build also passed. The local site, health endpoint and profile catalog returned HTTP 200. Tests used the local Python virtual environment and project frontend dependencies.

The browser suite checks the US and Colombian defaults, lengths, areas, volumes, speed, mass and export. Switching languages during paused playback preserved the clock and battery, and entering 5 ft/s yielded 1.524 m/s. Other cases exercise reserve, return, queueing, a low starting charge, missing stations, changing models, per-drone settings and a 390 × 844 viewport.

The [example request](fleet.md) was run twice through the local proxy. Both runs returned identical traces with 864 s flight per drone, 4,320 s wait for D02 and 9,504 s total. With 100 identical drones on one port, both runs again matched, with 427,680 s wait for D100 and 432,864 s total. All reached 100% charge. This checks simulated resource ordering only. No physical flights or remote workflows ran.

[Two-drone flight view](fleet.png)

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
