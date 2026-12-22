# Architecture

Working edition 0.5 • See docs/decisions.md for scope and trade-offs.

## Current boundary

A React and TypeScript client uses a PixiJS plan with a DOM interaction layer. REST through a same-origin local proxy connects to FastAPI. The application layer calls a pure Python domain. The renderer consumes metric geometry and identifiers. It cannot decide where the authoritative storage locations are. No database or running simulation is required to generate a warehouse.

WarehouseConfig defines the envelope, pallet and slot pitch, level spacing, orientation and resource counts. A LayoutPlanner builds each Warehouse with racks, numbered StorageLevels and unique StorageLocations. A Gate has a receiving or dispatch role. A ChargingStation has capacity. Manual moves are deterministic inputs and are validated like automatic positions. See docs/domain.md for the coordinate contract and validation rules.

## Inventory boundary

POST /inventory/simulate uses the same layout planner. The application constructs a fresh StockLedger with independent PhysicalInventory and WMSInventory records and replays a bounded sequence of commands. An SKU defines a package and its packing capacity. One physical Pallet carries one SKU. WarehouseEvent records the physical item, operator intent and WMS revision after each successful action. The UI holds the accepted command log. See [inventory contract](docs/inventory.md) for replay and validation details.

Only the operator's inventory diagnostics and offline scorer compare physical and digital state directly. Do not pass this endpoint or difference map to a drone or reconciliation service. Approved adjustments replay at explicit movement boundaries and affect only the WMS revision.

## Fleet boundary

GET /fleet/profiles exposes immutable Hardware records with source links and simulation defaults. POST /fleet/simulate rebuilds the plan and creates one FleetTrial in a fresh SimPy environment. Each Drone owns its Battery, identity, frame history and state. FlightProfile contains the assumptions for that unit. The fleet API rejects stock and WMS payloads. The browser projects metric XYZ traces onto the layout, interpolates playback and displays predicted totals. The virtual clock controlling resource contention runs on the server.

The current trial uses OUTBOUND → FLYING → RETURNING → QUEUED → CHARGING → IDLE. A low starting charge can bypass flight. An impossible range or missing station yields BLOCKED. See [fleet contract](docs/fleet.md) for tie-breaking, reference evidence and the constant-power model.

## Mission boundary

POST /missions/simulate reconstructs the warehouse and inventory snapshot. FleetTrial and MissionPlanner reuse the Fleet base class, individual Drone and Battery instances, and SimPy station resources. A mission operates on a bounded list of IDs. It allocates feasible flights, reserves aisle and crossing intervals, executes virtual events, and emits a totally ordered trace. Drones enter ASSIGNED, WAITING, NAVIGATING, SCANNING, PROCESSING, RETURNING, QUEUED, CHARGING or IDLE as needed.

SyntheticCamera receives the physical scene. LabelReader receives only Evidence and a catalog. Reconciliation compares decoded observations and WMS expectations. The offline evaluator calculates detection quality after reconciliation. The economics model consumes timing, energy, selected profiles and explicit assumptions. POST /missions/approve recomputes the evidence and validates the selected adjustment batch before producing a new local inventory snapshot.

The browser controls the visible event cursor, drone interpolation, review decisions and debug stepping. The server independently calculates the trace. A repeat visit extends the event sequence deterministically. See [missions](docs/missions.md) for inputs, replay, output and limitations.

## Future interfaces

- Evaluate interchangeable routing strategies and real sensor adapters after benchmarking. Extend profiles with power by state, dated price quotes and sensor limits. Mark unknown values null or explicitly estimated.
- The 0.1 candidate list covers Crazyflie 2.1 Brushless, Holybro X500 V2, Holybro PX4 Vision V1.5, ModalAI Starling 2 Max and Skydio R10. Verify availability, evidence of warehouse use, SDK, indoor navigation and suitability before selecting commercial models or tiers. Corvus One is a service reference. No prices or capabilities are asserted.
- Consider ordered WebSocket events and idempotent commands if live shared sessions or reconnection become a requirement.
- Validate SQLite before introducing persistence. Consider PostgreSQL only with measured concurrency needs. Keep WMS, navigation, sensors, rendering and physical hardware replaceable. Validate determinism, inventory conservation, energy, conflicts and reconciliation before research or physical trials.
