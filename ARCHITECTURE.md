# Architecture

Working edition 0.4 • See docs/decisions.md for scope and trade-offs.

## Current boundary

A React and TypeScript client uses a PixiJS plan with a DOM interaction layer. REST through a same-origin local proxy connects to FastAPI. The application layer calls a pure Python domain. The renderer consumes metric geometry and identifiers. It cannot decide where the authoritative storage locations are. No database or running simulation is required to generate a warehouse.

WarehouseConfig defines the envelope, pallet and slot pitch, level spacing, orientation and resource counts. A LayoutPlanner builds each Warehouse with racks, numbered StorageLevels and unique StorageLocations. A Gate has a receiving or dispatch role. A ChargingStation has capacity. Manual moves are deterministic inputs and are validated like automatic positions. See docs/domain.md for the coordinate contract and validation rules.

## Inventory boundary

POST /inventory/simulate uses the same layout planner. The application constructs a fresh StockLedger with independent PhysicalInventory and WMSInventory records and replays a bounded sequence of commands. An SKU defines a package and its packing capacity. One physical Pallet carries one SKU. WarehouseEvent records the physical item, operator intent and WMS revision after each successful action. The UI holds the accepted command log. See [inventory contract](docs/inventory.md) for replay and validation details.

Only the operator's inventory diagnostics compare physical and digital state directly. Do not pass this endpoint or difference map to a drone or reconciliation service. No observations or mission scores are fabricated in phase 05.

## Fleet boundary

GET /fleet/profiles exposes immutable Hardware records with source links and simulation defaults. POST /fleet/simulate rebuilds the plan and creates one FleetTrial in a fresh SimPy environment. Each Drone owns its Battery, identity, frame history and state. FlightProfile contains the assumptions for that unit. The fleet API rejects stock and WMS payloads. The browser projects metric XYZ traces onto the layout, interpolates playback and displays predicted totals. The virtual clock controlling resource contention runs on the server.

The current trial uses OUTBOUND → FLYING → RETURNING → QUEUED → CHARGING → IDLE. A low starting charge can bypass flight. An impossible range or missing station yields BLOCKED. See [fleet contract](docs/fleet.md) for tie-breaking, reference evidence and the constant-power model.

## Future interfaces

- Extend Drone with a NavigationStrategy and a SensorAdapter for inspection missions. Extend profiles with power by state, dated price quotes and sensor limits. Mark unknown values null or explicitly estimated.
- The 0.1 candidate list covers Crazyflie 2.1 Brushless, Holybro X500 V2, Holybro PX4 Vision V1.5, ModalAI Starling 2 Max and Skydio R10. Verify availability, evidence of warehouse use, SDK, indoor navigation and suitability before selecting commercial models or tiers. Corvus One is a service reference. No prices or capabilities are asserted.
- Mission allocates InspectionTasks with priorities and results. Drone state transitions are IDLE → ASSIGNED → NAVIGATING → SCANNING → PROCESSING → NAVIGATING or RETURNING → CHARGING → IDLE, plus PAUSED and FAILED. Reserve calculations must include a feasible return. Use an aisle graph, deterministic route selection and resource reservations for shared space and chargers.
- SensorAdapter produces synthetic Observation and Evidence with capture time, confidence, source and error. Simulate occlusion, unreadable codes and missed detections. ReconciliationService compares observations with WMS state at capture time. Distinguish review of a reading from permission to post an adjustment. Only the offline evaluator can use physical state to score errors.
- SimulationEngine and ExecutionController will use SimPy, independent seeded random streams, stable event tie-breaking and virtual timestamps. Auto runs continuously, human mode waits for a review or reinspection, debug freezes the scenario and consumes one event per Next. Log before/after state, scenario, mission, drone, sequence and virtual time. Pause and speed apply across modes. Stop ends execution. Reset rebuilds the initial scenario using the recorded configuration and seed.
- Candidate REST operations include creating simulations, randomizing stock, assigning missions, controlling execution, reading state/results and reviewing discrepancies. Idempotent commands and ordered WebSocket events will support reconnection. MetricsCollector and CostModel consume the event log with explicit assumptions.
- Validate SQLite before introducing persistence. Consider PostgreSQL only with measured concurrency needs. Keep WMS, navigation, sensors, rendering and physical hardware replaceable. Validate determinism, inventory conservation, energy, conflicts and reconciliation before research or physical trials.
