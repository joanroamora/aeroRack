# Decision record • phases 01–06

The current delivery includes automatic and manual placement, a bilingual 16-bit plan, English documentation, inventory simulation and fleet energy trials. Architectural changes require review.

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
| 012 • Energy trials | Compute independent flight legs analytically. Schedule landings at microsecond precision in fleet order and use a FIFO resource per charging station. Keep shared-airspace coordination for phase 07. |

## Technical assumptions

The initial layout uses parallel selective racks with clear service lanes, a configurable pitch, two possible rack faces per aisle and optional longitudinal segments. User inputs and explicit moves determine the result. The geometric envelope only models this arrangement. It cannot certify structural capacity, clearance for real equipment or code compliance.
