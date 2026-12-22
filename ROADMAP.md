# Delivery roadmap

Working edition 0.5 • The local simulation MVP covers phases 01–11.

H1 delivers the warehouse and inventory flow. H2 adds the [fleet trial](docs/fleet.md), route reservations, synthetic observations and approved WMS adjustments. H3 adds the [execution modes and economic report](docs/missions.md). See [local verification](docs/verification.md). H4 remains a separate research and pilot milestone. Simulated results do not validate real-world commercial performance.

| Phase | Outcome and acceptance |
| --- | --- |
| 01 | Scope, development constraints and architecture reviewed. |
| 02 | Domain invariants, event boundaries and generation contract documented. |
| 03 | Local Python environment, frontend, reproducible checks and CI definition. |
| 04 | Editable layout on localhost:3030 with distinct XYZ slots, automatic and manual placement, levels, gates and charging. |
| 05 | Seeded SKUs, pallets, labels and discrepancies. Test receipts, transfers, dispatch and independent WMS state. |
| 06 | Multiple commercial profiles, isolated drones, energy reserve, return and charging. |
| 07 | Feasible mission assignment, route planning, progress and conflict prevention. |
| 08 | Synthetic captures per location, interpretation, uncertainty and configurable reading failures. |
| 09 | Reconcile missing, surplus, displaced and unreadable items. Require approval for updates. |
| 10 | Automated, review and step modes with pause, speed and one event per step. |
| 11 | Traceable throughput, accuracy, cost assumptions, manual comparison and mission reporting. |
| 12 | Research after a deterministic benchmark. Reproducible synthetic datasets, ML and physical simulation. |
| 13 | Validate scale, pilot requirements and commercial demonstration. Separate controlled physical trials. |

## Milestones and verification

H1 covers phases 01–05, including live goods movements. H2 covers 06–09, starting with one drone and repeating with a fleet. H3 covers 10–11, a demonstrable simulation MVP. H4 covers 12–13. Revisit assumptions with warehouse operators, compare conservative, base and optimistic costs and obtain real integration and support quotes.

For phase 04 exercise a 30 × 20 m envelope, four aisles, eight rack runs, three levels and ten positions per run per level. Expect 240 unique positions, two receiving gates, two outbound gates, two planned drones and one charging station. At four levels expect 320 positions. Reject impossible dimensions. In later phases seed known exceptions and compare detections, force a recharge and test incompatible route reservations.

Each delivery includes relevant tests, instructions, evidence and updated progress. See README.md for local commands and phase status.
