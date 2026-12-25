# Inventory missions • local MVP

## Reproducible run

1. Generate a plan with at least one charging station, one drone and accessible aisles. Use Inventory to seed and optionally move stock. The Missions example uses seed 2026, 75% occupancy and six differences, capped by the number of slots. The example is offered only when no inventory exists.
2. Set models, battery assumptions and optional USD purchase prices in Fleet. Open Missions. Select the entire warehouse, current level, a rack across all levels or individual cells by clicking them on the plan. Click a selected cell again to remove it. A manual selection survives level changes. Choose the drones for this mission. Disabled units remain excluded.
3. Configure sensor error and cost assumptions. Start the mission. In automatic mode, select a drone in the assignment list to follow its route and switch the plan to its target level. Select it again to release it. Each row shows completed and planned visits, state, battery, rack, column and level when available. An arrow identifies the destination. During scanning and processing, the arrow disappears and a yellow line links the drone to the slot on the active level. White targets turn yellow while active and green after an inspection attempt. A green marker can still have an unreadable label. The mission map excludes the inventory diagnostic overlay.
4. Use automatic playback, human review or debug stepping as described below. The evidence pane shows the latest completed capture with its own drone, location and time. The active event may already refer to the next task.
5. Open the report. Inspect the last reading for each location, request a repeat flight for a specific location or use **Reinspect unreadable slots** to queue outstanding cases in one action. Each requested location receives a separate repeat flight. Select verified adjustments and confirm once to update the simulated WMS. Export JSON for inputs, event trace, repeated observations, decisions and metrics. CSV includes every observation. The top-level plan export also includes current inventories and approved adjustments.

The browser holds the session in memory. Export before refreshing, editing the layout, changing profiles, moving stock or resetting. Such changes can invalidate the current mission. A report describes the pre-adjustment WMS snapshot. The inventory panel reflects approved changes.

## Execution contract

POST /missions/simulate accepts the body below. Replay a complete run by sending the input object of a mission export. Use the same software version and fixed input order. The full example is generated locally without external services.

```json
{
  "config": {},
  "moves": {},
  "scenario": {"seed": 2026, "occupancy": 75, "discrepancies": 6},
  "commands": [],
  "adjustments": [],
  "drones": [{"model_id": "eyesee"}, {"model_id": "matrice4e"}],
  "locations": ["R01-L02-B01-S01","R01-L02-B01-S02","R03-L03-B02-S01"],
  "sensor": {"unreadable_pct": 2, "error_pct": 1, "margin_pct": 5},
  "mode": "auto",
  "rechecks": [],
  "include_level_1": false,
  "obstacles": [],
  "interventions": []
}
```

The server rebuilds the plan and replays the inventory from its inputs. The API rejects injected physical ledgers or observations, unknown locations, duplicate original targets, missing charging resources and routes beyond full-charge range. A mission accepts 1–5,000 distinct targets and up to 1,000 repeat visits. Larger layouts can be audited in subsets. These are local response-size limits. Layout capacity remains 50,000 slots.

### Navigation and energy

MissionPlanner receives geometry, profile inputs and location IDs. It assigns each original slot once, whether the scope covers the warehouse, a level, a rack or a manual selection. It checks the round trip and battery reserve for each enabled unit. Units that can reach a slot immediately take priority. If all require charging, the planner considers full-charge range. It handles targets with fewer eligible units first and groups adjacent tasks within an aisle up to a fair share by count. At each new allocation it prefers the smallest assignment, then fewer past visits, shorter simulated round trip and drone ID. Range constraints can make counts uneven. Flight times can differ even with equal counts. Selected units with no tasks remain idle and count in fleet costs and utilization.

Each flight ascends over the base, enters the service strip, traverses its assigned aisle and transitions directly to subsequent aisles through the closer service corridor as long as remaining battery covers the next task and safe return with reserve. Optional zone checks (`include_gates` and `include_patrol`) add receiving/shipping gate verifications and full-aisle patrol sweeps to the same scheduled mission. Inspection points align with the column, one quarter of the aisle width from the corresponding rack face and half a level pitch above the storage surface. Opposing slots have distinct flight coordinates. The drone traverses the two faces in opposite directions. To change levels it backs away to the aisle centerline, changes altitude and approaches the next slot. Only one drone can use an aisle or service strip at a time. Other aisles operate concurrently.

Each event with a pending or active slot carries its target level. The altitude comes from the simulated position. Each observation and CSV row records the inspected level. The report separates original assignments from total visits, including reinspection. The progress counter includes planned repeat visits so that it can finish at the displayed total.

The planner budgets travel, two seconds of capture, one second of processing and an immediate return for every candidate target. On low charge it splits the work, returns with reserve, waits for a port and resumes after recharging. The last landing ends the mission. See [energy assumptions](fleet.md). The model treats drones as points. Each sortie reserves the exact intervals for every occupied aisle and service crossing before takeoff (Zone 0 for the base/receiving service strip, Zones 1..N for aisles, and Zone N+1 for the dispatch service strip). A conflicting reservation delays departure on the ground. SimPy queues landed drones at the limited-capacity charger. The trial in Fleet is independent and has no mission traffic reservations. This scheduling policy cannot certify rotor clearances, obstacle avoidance, landing infrastructure or physical flight safety.

### Logical command center: 3D obstacles and live RTH

`POST /missions/simulate` accepts optional `obstacles` and `interventions` lists while preserving stateless deterministic replay:

- **Strict human safety policy**: `kind: "human"` (and `"full_block"`) always enforces `forbid_overflight = true` across every rack level (`L01..LN`). Drones never cross above a human at any altitude. When a human occupies only part of an aisle (`north`, `center`, or `south`), reachable slots on the opposite side are served via the clear service corridor using an unblocked transit aisle.
- **Level-aware physical obstacles**: `kind: "pallet_floor"` blocks `L01` by default (`L02+` clear), and `kind: "forklift"` blocks `L01–L02` by default (`L03+` clear). Drones climb to the safe overflight altitude inside the service corridor before entering the aisle and inspect clear upper levels directly overhead.
- **Permanent vs. temporary windows**: Permanent obstacles (`end_s: null`) exclude blocked rack positions into `blocked_locations` (tracked separately from `unreadable` and WMS discrepancies). Temporary obstacles (`[start_s, end_s]`) defer affected slots, continue inspecting clear zones, and resume automatically after `end_s`.
- **Live RTH and obstacle injection**: `interventions` (`{at_s, action: "rth", drone}`) and future obstacles (`start_s > 0`) preserve causal replay prior to their timestamp. An `rth` command recalls the targeted drone immediately with conflict-free return reservations, reassigns unfinished targets to remaining active drones, and records structured `alerts`.

### Observation and review

The physical ledger is available to SyntheticCamera and to the offline evaluator. The mission planner and LabelReader have no reference to it. A separate pseudo-random stream per seed, location and attempt makes errors reproducible. An occlusion can affect any scene. On a readable occupied scene the conditional error rate can cause a missed pallet or incorrect pack count. Readable synthetic labels encode a pallet EAN-13, product EAN-13 and package count. The reader checks identifiers and capacity. The browser draws a schematic 16-bit view of this evidence and the barcode. The illustration uses representative boxes and a maximum of twelve visible icons. It does not perform optical recognition. Confidence values are simulation indicators without empirical calibration.

The sensor estimates combined exterior package volume with a bounded uniform relative perturbation. The displayed margin is the configured bound relative to nominal package volume. It excludes pallet material, voids and sealed contents. The WMS comparison uses only decoded observations and the frozen digital inventory. Findings distinguish match, missing, extra, different pallet, displaced pallet, SKU, count and unreadable. No movement commands execute during the snapshot.

- Automatic mode advances the event cursor with the virtual clock. Pausing suspends display time. Fast-forward exposes the result immediately.
- Human review freezes at each processed reading. Validation acknowledges that evidence. A reinspection request schedules a new physical visit after the original routes and any earlier requests. It preserves the completed prefix, energy history and earlier observations. Validation grants no WMS write.
- Debug starts paused on the first assignment. Each Next advances one event, including simultaneous events. Sequence, virtual time, previous and next state, battery change, coordinates and evidence identify what changed. Resume runs continuously. Stop leaves a partial export. Reset clears the trace and returns to setup.

The API computes a deterministic trace per request. The browser reveals it in sequence and limits partial exports to reached events. Human pauses and browser rendering time do not change the simulation clock. Additional inspections extend the trace through a new request. No external aircraft, live camera, persistent worker, WebSocket connection or remote WMS is involved.

### Approval and consistency

POST /missions/approve requires the same inputs, confirmed set to true, revision equal to the recorded WMS revision and a nonempty selected list of location IDs. The server replays the mission and derives corrections from the latest readable evidence for each selected discrepancy. It rejects unreadable, matching or unknown locations and duplicate pallet identities. A move usually needs both its missing origin and its displaced destination approved together. The batch increments the digital revision once. An approval can introduce an incorrect record if a human accepts an erroneous reading. No true state is substituted for the evidence.

The approval response contains a fresh stock snapshot including adjustments. Each approved batch records the preceding movement count, expected WMS revision and replacements. Replay batches at their movement boundaries before applying subsequent movements. A stale or invalid batch rejects the request. This is a trusted single-user local replay model. Approval is a user action, without server identity management, persistence or multi-user locking.

## Reading the report

Every location counts once using its latest attempt. Duration, flight energy and cost include repeat trips. Attempted coverage includes unreadable slots. The report flags readable coverage separately. Accuracy is the fraction of targets whose full decoded record matches physical state, including correctly identified empty slots. An unreadable target contributes zero. Discrepancy detection is scored as a binary decision per target. The evaluator counts TP, FP and FN using the original physical/WMS differences after filtering to targets. Missed discrepancies include unreadable actual discrepancies. Precision is TP / (TP + FP). Recall is TP / (TP + FN). Undefined ratios display a dash.

Throughput uses unique targets divided by elapsed virtual hours. Fleet utilization divides total airborne seconds by elapsed seconds times assigned units. Charge time sums occupied port seconds across all drones. Simultaneous charging can make this longer than elapsed time. The model excludes operator deliberation and the last post-mission recharge. Interpret a partially read count cautiously.

### Scenario economics

All financial inputs are illustrative USD values independent of language. The defaults are for sensitivity testing. They are not supplier quotes, prevailing wages or market prices.

| Input | Default | Meaning |
| --- | ---: | --- |
| manual_hour | 10 | Manual labor USD per hour |
| positions_hour | 60 | Manual slots per hour |
| operator_hour | 15 | One fleet operator USD per hour |
| electricity_kwh | 0.2 | USD per kWh consumed |
| fixed | 0 | Other cost per mission |
| tariff | 1 | Customer price per attempted slot |
| missions_year | 100 | Assumed annual mission frequency |
| life_years | 3 | Straight-line equipment life |

Manual cost equals positions divided by manual throughput times hourly labor. The customer pays the tariff times attempted positions. Customer savings equal manual cost minus the fee. The manual unit cost is the fee ceiling for equal cost under these assumptions.

Operating cost equals elapsed hours times operator rate plus consumed Wh divided by 1,000 times the electricity price plus fixed costs. Unit operating cost divides this amount by attempted positions. With prices for every assigned drone, add acquisition cost divided by useful years and missions per year to estimate full mission cost. Dividing by positions gives the provider's break-even tariff. Compare it with the manual unit cost. A commercially attractive price would have to cover costs and still leave customer value.

Annual operating margin is fee minus operating cost multiplied by annual mission count. First-year ROI divides annual margin minus initial investment by that investment. Payback months equal twelve times investment divided by positive annual margin. Unknown investments suppress investment-based estimates. Model travel, supervision, insurance, software, charger purchases, maintenance, taxes and overhead separately or include appropriate allowances in fixed costs. Validate timings, rates and error assumptions with warehouse operators before drawing commercial conclusions.
