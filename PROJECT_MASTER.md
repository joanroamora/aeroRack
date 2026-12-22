# Warehouse Project • Product scope

Working edition 0.5, in English. The original 0.1 masters are preserved in the local wareHouseProjecto_docs.zip archive. This edition covers the local simulation MVP through phase 11.

## Purpose

Evaluate a commercial inventory verification service built on purchased drones and our own mission, evidence and reconciliation software. Colombia is the first target market. The United States is the next regional profile. A position means one storage location, not an entire rack.

## Current delivery

Build a reconfigurable, object-oriented warehouse generator at http://localhost:3030. Allow automatic layout and manual drag adjustments. Make levels readable in a top-down 16-bit pixel style with a rack elevation view. Selecting English applies the US profile and feet. Selecting Spanish applies Colombia and metres. Keep code and technical documentation in English. Make all dimensions editable. The example in ROADMAP is a test fixture, not a Colombian construction standard.

Phase 05 adds a seeded inventory scenario with a synthetic catalog, labeled pallets, packaged goods, controlled differences and complete pallet movements. Operators can compare physical and WMS layers, inspect a location and choose whether to post each operation to the WMS. These comparisons are scenario diagnostics. They do not measure drone detection accuracy.

Phase 06 adds [battery trials](docs/fleet.md) for mixed fleets with commercial references, editable estimates, individual reserves and capacity-limited charging. The trial models one outbound flight, a hover and a return per eligible drone. Keep the trial independent of warehouse inventory and operational mission planning.

Phases 07–11 deliver [inventory missions](docs/missions.md), synthetic evidence, review, approved digital corrections and operational and financial estimates. Distinguish inspected, readable and accurate positions. Compare the provider's full cost per slot with the customer's manual cost before selecting a price. A favorable result is a hypothesis for a pilot.

## Product journey through the MVP

Configure a warehouse, seed stock and discrepancies, receive and dispatch goods, schedule missions and assign drones. Navigate to each position, simulate image capture and barcode interpretation, compare readings with the WMS, review exceptions, return and recharge. Report duration, coverage, positions/hour, reading quality, battery use, discrepancies, utilization, operating costs and estimated return against manual counting. Provide automated execution, operator review and discrete stepping.

Separate physical inventory, WMS records and observations. The simulated sensor alone translates the physical scene into evidence for the drone. Never update the WMS from a reading without explicit approval. Mark synthetic evidence, estimates and uncertainty. External volume cannot establish the contents of a sealed box. Preserve reproducibility and a trace of operator actions.

## Business assumptions and limits

The 0.1 notes cite unverified TYTO/OTUS rates of COP 2,400–6,000 per staffed position or COP 800–2,000 for client operation and COP 10 million for setup. Do not use these as quotes. Validate service volume, frequency, contract terms, wages, support costs, willingness to pay and savings before estimating profit. Revenue alone cannot establish viability.

No commercial integrations, hardware purchases, physical safety validation, production multi-tenancy, realistic camera claims, SLAM or model training in the initial MVP. Commercial name, pilot site, hardware validation and verified regional reference data remain open. Architectural or other high-impact changes require owner approval.
