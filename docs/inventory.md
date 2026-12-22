# Phase 05 inventory contract

## Replay

POST /inventory/simulate on FastAPI, or /api/inventory/simulate through the frontend proxy. The client supplies the warehouse request, a scenario and at most 1,000 commands. The server validates the layout and creates a fresh pair of ledgers on every request. It never accepts a physical or WMS snapshot as authoritative input.

```json
{
  "config": {},
  "moves": {},
  "scenario": {"seed": 314, "occupancy": 0, "discrepancies": 0},
  "commands": [
    {"action": "receive", "source": "", "destination": "IN01", "sku": "SKU-001", "packs": 3, "post_wms": true},
    {"action": "putaway", "source": "IN01", "destination": "R01-L02-C02", "post_wms": true},
    {"action": "transfer", "source": "R01-L02-C02", "destination": "R04-L03-C10", "post_wms": false}
  ]
}
```

The example ends with the physical pallet at R04-L03-C10 while WMS still expects it at R01-L02-C02. To dispatch the physical pallet, append a dispatch command from R04-L03-C10 to OUT01 with post_wms set to false. A digital dispatch from that source would require a matching WMS pallet.

A successful response includes simulation version, scenario, catalog, physical and WMS slots with revisions, differences and events. Export includes the full response and commands under inventory. To reproduce it with this version, send the top-level config and moves alongside inventory.scenario and inventory.commands. The browser starts a new session on reload. There is no import UI or database. Retain an export for evidence.

## Generation assumptions

- A seed is an integer from 0 through 2,147,483,647. Keep the engine version, Python version, plan and command order fixed. Four separately seeded streams control catalog, assignment, loads and discrepancies. Changing the requested discrepancies leaves physical stock untouched.
- Physical occupancy is an integer percentage of all rack positions across levels, rounded half up. Receiving gates are outside this denominator. The discrepancy count is an integer from zero to the number of positions. Each selected slot differs once. Empty slots can gain phantom WMS stock. Occupied slots cycle through missing digital records, count errors and SKU substitutions. Later physical-only moves can also cause identity mismatches.
- The synthetic catalog contains 12 SKUs. A pallet holds one SKU and a positive whole number of identical boxes or reusable containers. Packages are represented by type, count and metric dimensions. Each pallet has a unique serial and a simulated EAN-13 label. These numbers are not registered commercial product codes.
- Package counts are constrained by a rectangular packing grid of two to four columns, two to four rows and two to five layers. Dimensions are rounded down to millimetres, using 95% of horizontal space and 90% of level height. Cargo volume is the sum of package exterior volumes. It excludes the pallet and air gaps. These are scenario assumptions, not drone measurements or load-bearing calculations.
- Each receipt occupies one configured receiving gate until put-away. No split pallets, cross-docking or parallel processing. Shipping immediately removes a whole pallet via a configured dispatch gate. The event clock advances one simulated minute per accepted movement for ordering only. It is not a measured handling rate.

## Consistency and trace

Every command requires an explicit boolean post_wms. The UI defaults to false for each new command. With posting enabled, the digital source must hold the same pallet ID and the destination must be available. The existing WMS record moves without correcting an erroneous quantity or SKU. Rejected plans or commands return HTTP 422. The UI keeps the last accepted scenario and log. Revision numbers advance independently. Replay any prefix of the command list to inspect earlier states.

The operator's difference map compares two ledgers for test setup. The [mission simulator](missions.md) generates observations independently and compares them with the WMS. After a confirmed adjustment, include the returned adjustments array alongside commands. Each batch applies after its recorded movement count and before the next command. Both the WMS revision and the resulting pallet identities are validated. The browser includes these batches in exports. A new inventory scenario starts with an empty adjustment log.
