# Fleet trials • phase 06

Each run uses a new local simulation with one independent battery and trace per drone. The fixed flight tests energy limits and station contention. It cannot establish collision-free navigation, inventory performance or suitability for real flight. There is no connection to an aircraft. No inventory, camera evidence or observations enter the trial.

## Published references

The catalog separates published fields from adjustable scenario inputs. Null means the value has not been verified for this exact aircraft in the listed material. Price, service contracts, regional availability, payload allowances, software rights and integration feasibility require separate validation. Links open only on request.

| Catalog ID | Reference and evidence of use | Published fields used in the UI |
| --- | --- | --- |
| eyesee | Darwin Drones [EYESEE product sheet](https://content.eyesee-drone.com/hubfs/SOLUTION%20DOCUMENTATION/DATASHEET/FR/fiche%20produit%20EYESEE.pdf?hsLang=fr-fr#page=2) and [Le Roy Logistique case](https://www.eyesee-drone.com/client/le-roy-logistique/) | 590 × 570 × 146 mm, 1.6 kg with battery, 5 MP camera, three Zebra scanners, sonar, Mini FC, 18 min flight and 90 min recharge. |
| matrice4e | [DJI Matrice 4E specifications](https://enterprise.dji.com/matrice-4-series/specs) and [PRODRONE and REMOTIO barcode demonstration](https://www.youtube.com/watch?v=DHIZp_s58Kw) | 307 × 387.5 × 149.5 mm unfolded without propellers, 1.219 kg, 20 MP wide camera, binocular vision and 3D infrared, 99.5 Wh. The 49 min maximum applies to specified test conditions with standard propellers. The demonstration includes Manifold 3 and RemotioScan. |
| logis | [ModalAI Starling 2 Logis](https://www.modalai.com/pages/gather-ai) and [Gather AI deployment](https://gather.ai/news-and-insights/gather-ai-leverages-new-modalai-r-starling-2-logis-drones-for-greater-warehouse-and-inventory-data-capabilities-1) | VOXL 2, imaging and depth cameras, GPS-free navigation with Gather AI. Do not transfer specifications from Starling 2 Max. |

## Editable simulation inputs

| Model | Battery Wh | Full endurance min | Full recharge min | Travel m/s | Climb and descent m/s |
| --- | ---: | ---: | ---: | ---: | ---: |
| EYESEE Drone | 60 | 18 | 90 | 1.2 | 0.5 |
| Matrice 4E | 99.5 | 30 | 80 | 1.6 | 0.8 |
| Starling 2 Logis | 45 | 24 | 70 | 1.4 | 0.6 |

All defaults are simulation assumptions. Only the EYESEE times and Matrice battery capacity in this table reuse published values. Initial charge defaults to 100% and reserve to 20%. The optional USD price and budget, mid-range or advanced tier belong to the operator's scenario. They start blank and have no effect on physics. Switching models restores that model's defaults. Switching display units preserves the underlying profile. US measurements use 0.3048 m per ft and 0.45359237 kg per lb. Energy remains in Wh and mean power in W.

## Trial and playback

1. Assign stations in round-robin order and partition tasks disjointly across enabled drones sharing the same task (`rack_inspection` by default, or `gate_verification` / `aisle_patrol` when selected). No two drones repeat each other's stops, and each drone performs a single pass over its assigned racks, gates or aisles. Disabled units stay idle. Without a station the API returns `BLOCKED` (`no_station`); choosing `gate_verification` with zero gates returns `BLOCKED` (`no_gates`).
2. Each drone flies actively along its assigned single-pass route using safe aisle and service corridors without cutting through racks:
   - `rack_inspection`: partitions aisles (or contiguous slot slices when drones outnumber aisles) across peer drones; each drone sweeps its assigned rack faces column-by-column across levels and transitions directly between aisles through the closer service strip.
   - `gate_verification`: partitions all receiving (`IN*`) and shipping (`OUT*`) gates disjointly across peer drones, traversing an aisle corridor when crossing between opposite ends of the warehouse.
   - `aisle_patrol`: partitions aisles disjointly across peer drones; each drone performs one serpentine sweep per assigned aisle at `min(height / 2, 2.5)` m.
3. Compute constant mean flight power as 60 × capacity in Wh / endurance in minutes. Available seconds equal 60 × endurance in minutes × (initial percent − reserve percent) / 100. If even full charge cannot complete the first task stop and return with reserve, block departure. If only initial charge is low, run a charge-only cycle.
4. Fly outbound to the first stop, complete each assigned stop once while remaining battery covers the next stop and return to base, then immediately return to base upon finishing the pass (or upon reaching reserve, setting `reason: "reserve_reached"`). Plan the independent flight frames analytically. SimPy schedules landings at microsecond precision. Equal arrivals request ports in drone ID order. Each station has its own FIFO resource with the configured number of ports. The queue consumes no energy because aircraft are on the ground.
5. Charge linearly for the missing fraction of a full charge. End at 100% and IDLE. This model excludes temperature, payload, battery wear, separation, pilot procedures and charging losses.
6. The browser interpolates position and battery between timestamped frames. Pause, speed, scrubbing and stepping through the selected drone's state changes affect playback only. Totals describe the whole predicted cycle. A zero-length queue advances directly to charging. The complete trace preserves both events. Switching tabs pauses playback. Changing settings or regenerating the warehouse clears the trace.

## API and replay

GET /fleet/profiles returns hardware references and defaults. POST /fleet/simulate accepts the same config and moves as POST /warehouses plus exactly one setup per planned drone, up to 100. The following minimal request demonstrates queueing at one port.

```json
{
  "config": { "drones": 2, "capacity": 1 },
  "moves": {},
  "drones": [
    { "model_id": "eyesee" },
    { "model_id": "eyesee" }
  ]
}
```

The two aircraft each fly 864 s, consume 48 Wh and take 4,320 s to recharge. D02 waits 4,320 s and the trial ends at 9,504 s. Each setup can specify initial_pct, enabled and a profile copied from the catalog defaults. OpenAPI lists all bounds. Malformed profiles, unsupported models, extra ledger data and mismatched counts return 422.

The version 1 response includes duration_s and each drone's ID, station, task, assigned and completed stops, reason, model, consumed and charged Wh, flight, wait and charge seconds, and timestamped frames with metric XYZ, battery percent, state, location, activity and level. After opening Fleet, the exported plan includes fleet.drones, fleet.clock_s and, after a run, fleet.trial. Replay by sending the exported config, moves and fleet.drones as the three top-level request fields. Use the same software version. No server session persists after the response.
