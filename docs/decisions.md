# Decision record • phases 01–11

The local MVP includes the bilingual planner, inventory, fleet, mission simulator and report. Architectural changes require review.

| Decision | Rationale and consequence |
| --- | --- |
| 001 • Modular monolith | One local API and one web client. Keep Python domain objects independent of HTTP and graphics. No external service dependency. |
| 002 • Local dependencies | Use .venv, frontend/node_modules and project caches. Invoke executables directly without machine policy changes. |
| 003 • Separate rendering | Pass geometry to the client. Preserve all levels for future 3D. Pixel styling applies to the plan. Labels use readable type. |
| 004 • Discrete time | Each fleet trial has its own SimPy environment. Rendering consumes recorded events and cannot change simulated battery use or station contention. |
| 005 • Inventory boundaries | Observation and WMS reconciliation stay separate from ground truth. Readings cannot write stock. |
| 006 • Stateless generation | Rebuild from configuration and moves. Export JSON locally. SQLite remains a candidate for later saved simulations. |
| 007 • Metric XYZ | Language selects a regional default (en-US → ft, es-CO → m). Manual country and unit overrides remain available until the next language change or reset. Geometry and stock always use metres internally. |
| 008 • Reproducibility | Stable IDs and deterministic generation now. Record seeds, versions and operator events for future randomness. |
| 009 • Vendor isolation | Separate immutable commercial references from editable per-drone simulation settings. Keep missing published fields null. Price and scenario tier require operator input. |
| 010 • Inventory replay | Keep the existing stateless API. A seed plus the accepted movement log reconstructs both inventories without storing mutable server sessions. A maximum of 1,000 movements limits replay work. |
| 011 • Atomic posting | Validate physical capacity and, when approved, the WMS transaction before changing either ledger. Move the existing WMS record as-is to avoid silently repairing induced errors. |
| 012 • Energy trials | Compute independent trial legs analytically. Schedule landings at microsecond precision in fleet order and use a FIFO resource per charging station. |
| 013 • Airspace scheduling | Reserve each aisle and both service crossings before departure. Delays occur on the ground to protect the return reserve. The model deliberately gives up same-aisle parallelism. |
| 014 • Observation boundary | Only the sensor adapter consumes physical state for inspection. Use separate seeded errors per location and attempt. Evaluate quality after comparison with the WMS. |
| 015 • Review and replay | Keep stateless REST and SimPy. A local event cursor supports all execution modes. Reinspection adds a real simulated flight to the trace. Approved WMS batches replay between movements. |
| 016 • Economic scope | Separate customer savings from provider margin. Require scenario prices to estimate ROI. Express costs in USD in both languages and expose all rates. |
| 017 • Inspection assignments and visibility | Balance reachable slot counts across enabled drones and keep contiguous runs where possible. Retain exclusive aisle reservations across all levels. Use a distinct approach point for each rack face and column, with a centerline maneuver for altitude changes. Distinguish the destination level in transit from the level of a completed reading. |

## Technical assumptions

The initial layout uses parallel selective racks with clear service lanes, a configurable pitch, two possible rack faces per aisle and optional longitudinal segments. User inputs and explicit moves determine the result. The geometric envelope only models this arrangement. It cannot certify structural capacity, clearance for real equipment or code compliance.
