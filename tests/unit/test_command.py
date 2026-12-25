from dataclasses import replace

import pytest

from backend.application.fleet import DroneSetup
from backend.application.mission import Economics, inspect
from backend.application.planner import LayoutPlanner
from backend.application.profiles import CATALOG
from backend.application.routes import MissionPlanner
from backend.application.stock import Scenario, replay
from backend.domain.command import Intervention, Obstacle3D
from backend.domain.inspection import SensorSettings
from backend.domain.inventory import StockError
from backend.domain.warehouse import WarehouseConfig

UNIT = DroneSetup("eyesee", CATALOG[0].defaults)


def make_warehouse(**config):
    return LayoutPlanner(WarehouseConfig(**config)).generate()


def segment_enters_obstacle_2d(
    plan, obs: Obstacle3D, p0: tuple[float, float, float], p1: tuple[float, float, float]
) -> bool:
    c = plan.config
    band = plan.aisles[obs.aisle - 1]
    u_band, v_band = c.axes(band.x, band.y)
    w_band, l_band = c.axes(band.w, band.h)
    lo, hi = obs.along_bounds(v_band, v_band + l_band)
    u0, a0 = c.axes(p0[0], p0[1])
    u1, a1 = c.axes(p1[0], p1[1])
    # Check if segment stays inside this aisle cross-band and overlaps [lo, hi]
    in_cross = max(min(u0, u1), u_band) < min(max(u0, u1), u_band + w_band) - 1e-3
    if not in_cross:
        return False
    return max(min(a0, a1), lo) <= min(max(a0, a1), hi) - 1e-3


def assert_conflict_free_reservations(sim: MissionPlanner):
    for zone in range(len(sim.plan.aisles) + 2):
        spans = sorted(
            (r["start"], r["end"]) for r in sim.reservations.intervals if r["zone"] == zone
        )
        assert all(a[1] <= b[0] + 1e-6 for a, b in zip(spans, spans[1:], strict=False))


@pytest.mark.parametrize("orientation", ["vertical", "horizontal"])
def test_human_obstacle_forbids_overflight_at_all_levels(orientation):
    plan = make_warehouse(drones=2, depth=30, orientation=orientation)
    # Even if caller passes blocked_levels=[1], safety policy enforces ALL levels for humans.
    human = Obstacle3D.create(
        obstacle_id="HUM-01",
        aisle=2,
        kind="human",
        config=plan.config,
        section="all",
        blocked_levels=[1],
    )
    assert human.forbid_overflight is True
    assert human.blocked_levels == (1, 2, 3)

    sim = MissionPlanner(plan, [UNIT, UNIT])
    events = sim.run(list(sim.targets), obstacles=[human])

    # Every slot in aisle 2 (R03, R04 across L01, L02, L03) must be blocked; all others completed.
    processed = {e["location"] for e in events if e["state"] == "PROCESSING"}
    aisle2_slots = {k for k, t in sim.targets.items() if t.aisle == 2}
    assert processed == set(sim.targets) - aisle2_slots
    assert set(sim.blocked_locations) == aisle2_slots
    assert any(a["code"] == "human_no_overflight" for a in sim.alerts)

    # Zero drone trajectory segments may enter the human's aisle footprint at ANY altitude.
    by_drone: dict[str, list[dict]] = {}
    for e in events:
        by_drone.setdefault(e["drone"], []).append(e)
    for trail in by_drone.values():
        for a, b in zip(trail, trail[1:], strict=False):
            assert not segment_enters_obstacle_2d(plan, human, a["position"], b["position"])
    assert_conflict_free_reservations(sim)


@pytest.mark.parametrize("orientation", ["vertical", "horizontal"])
def test_forklift_blocks_l1_l2_and_allows_safe_l3_overflight(orientation):
    plan = make_warehouse(drones=2, depth=30, orientation=orientation)
    forklift = Obstacle3D.create(
        obstacle_id="FRK-01",
        aisle=2,
        kind="forklift",
        config=plan.config,
        section="all",
    )
    assert forklift.forbid_overflight is False
    assert forklift.blocked_levels == (1, 2)

    sim = MissionPlanner(plan, [UNIT, UNIT])
    events = sim.run(list(sim.targets), obstacles=[forklift])

    processed = {e["location"] for e in events if e["state"] == "PROCESSING"}
    aisle2_l12 = {k for k, t in sim.targets.items() if t.aisle == 2 and t.level in (1, 2)}
    aisle2_l3 = {k for k, t in sim.targets.items() if t.aisle == 2 and t.level == 3}

    assert aisle2_l3.issubset(processed)
    assert processed.isdisjoint(aisle2_l12)
    assert set(sim.blocked_locations) == aisle2_l12
    assert any(a["code"] == "overflight_levels_clear" for a in sim.alerts)

    # Whenever a drone is inside aisle 2, altitude z must remain strictly above L02 ceiling (3.6m).
    ceiling_l2 = 2 * plan.config.level_pitch
    by_drone: dict[str, list[dict]] = {}
    for e in events:
        by_drone.setdefault(e["drone"], []).append(e)
    for trail in by_drone.values():
        for a, b in zip(trail, trail[1:], strict=False):
            if segment_enters_obstacle_2d(plan, forklift, a["position"], b["position"]):
                assert min(a["position"][2], b["position"][2]) >= ceiling_l2 + 0.5
    assert_conflict_free_reservations(sim)


def test_floor_pallet_blocks_only_l1_leaving_l2_and_l3_clear():
    plan = make_warehouse(drones=2)
    pallet = Obstacle3D.create(
        obstacle_id="PLT-01",
        aisle=1,
        kind="pallet_floor",
        config=plan.config,
        section="all",
    )
    assert pallet.blocked_levels == (1,)

    sim = MissionPlanner(plan, [UNIT, UNIT])
    keys = [k for k, t in sim.targets.items() if t.aisle == 1]
    events = sim.run(keys, obstacles=[pallet])

    processed = {e["location"] for e in events if e["state"] == "PROCESSING"}
    l1_slots = {k for k in keys if "-L01-" in k}
    l23_slots = set(keys) - l1_slots
    assert processed == l23_slots
    assert set(sim.blocked_locations) == l1_slots


def test_partial_south_human_reroutes_north_slots_via_north_corridor():
    plan = make_warehouse(drones=1)
    human = Obstacle3D.create(
        obstacle_id="HUM-SOUTH",
        aisle=2,
        kind="human",
        config=plan.config,
        section="south",
    )
    sim = MissionPlanner(plan, [UNIT])
    # Request north bay B01-S01 (reachable from north corridor) and south bay B05-S02 (inside human).
    keys = ["R03-L01-B01-S01", "R03-L03-B01-S01", "R03-L01-B05-S02", "R03-L03-B05-S02"]
    events = sim.run(keys, obstacles=[human])

    processed = {e["location"] for e in events if e["state"] == "PROCESSING"}
    assert processed == {"R03-L01-B01-S01", "R03-L03-B01-S01"}
    assert set(sim.blocked_locations) == {"R03-L01-B05-S02", "R03-L03-B05-S02"}

    # Confirm the drone NEVER crossed the south human in aisle 2.
    for a, b in zip(events, events[1:], strict=False):
        assert not segment_enters_obstacle_2d(plan, human, a["position"], b["position"])


def test_temporary_obstacle_defers_and_completes_after_clearance():
    plan = make_warehouse(drones=1)
    temp_forklift = Obstacle3D.create(
        obstacle_id="TEMP-01",
        aisle=2,
        kind="forklift",
        config=plan.config,
        section="all",
        start_s=0.0,
        end_s=90.0,
    )
    sim = MissionPlanner(plan, [UNIT])
    keys = ["R01-L01-B01-S01", "R03-L01-B01-S01", "R03-L02-B01-S01", "R03-L03-B01-S01"]
    events = sim.run(keys, obstacles=[temp_forklift])

    processed = {e["location"]: e["at_s"] for e in events if e["state"] == "PROCESSING"}
    assert set(processed) == set(keys)
    assert sim.blocked_locations == {}
    assert sim.deferred_count == 2
    # L01 and L02 in aisle 2 must only be scanned AFTER the forklift clears at t=90s.
    assert processed["R03-L01-B01-S01"] >= 90.0
    assert processed["R03-L02-B01-S01"] >= 90.0
    # L03 in aisle 2 and aisle 1 L01 are inspected BEFORE t=90s!
    assert processed["R01-L01-B01-S01"] < 90.0
    assert processed["R03-L03-B01-S01"] < 90.0
    codes = {a["code"] for a in sim.alerts}
    assert {"targets_deferred", "obstacle_cleared"}.issubset(codes)


def test_live_rth_reassigns_remaining_slots_with_causal_prefix():
    plan = make_warehouse(drones=2)
    keys = [k for k in MissionPlanner(plan, [UNIT, UNIT]).targets if k.startswith(("R01-", "R03-"))]

    base = MissionPlanner(plan, [UNIT, UNIT])
    base_events = base.run(keys)

    rth_time = 20.0
    rth_sim = MissionPlanner(plan, [UNIT, UNIT])
    rth_events = rth_sim.run(
        keys, interventions=[Intervention.create(at_s=rth_time, action="rth", drone="D01")]
    )

    # Strict temporal causality: every event strictly before rth_time matches the baseline.
    base_prefix = [e for e in base_events if e["at_s"] < rth_time - 1e-4]
    rth_prefix = [e for e in rth_events if e["at_s"] < rth_time - 1e-4]
    assert rth_prefix == base_prefix

    # 100% of targets still complete cleanly with zero duplicates!
    completed = [e["location"] for e in rth_events if e["state"] == "PROCESSING"]
    assert len(completed) == len(keys)
    assert set(completed) == set(keys)
    assert rth_sim.blocked_locations == {}
    assert len(rth_sim.rth_events) == 1
    assert rth_sim.rth_events[0]["drone"] == "D01"
    assert rth_sim.rth_events[0]["reassigned"] > 0
    assert any(a["code"] == "rth_reassigned" for a in rth_sim.alerts)

    # D01 lands at base and performs no PROCESSING after returning home.
    assert rth_sim.active[0].position == rth_sim.bases["D01"]
    assert rth_sim.active[1].position == rth_sim.bases["D02"]
    d01_after = [
        e
        for e in rth_events
        if e["drone"] == "D01" and e["state"] == "PROCESSING" and e["at_s"] > rth_time + 2.0
    ]
    assert d01_after == []
    assert_conflict_free_reservations(rth_sim)


def test_live_injected_obstacle_reroutes_mid_mission_causally():
    plan = make_warehouse(drones=1)
    keys = [
        k for k in MissionPlanner(plan, [UNIT]).targets if k.startswith(("R01-L01-", "R03-L01-"))
    ]
    base = MissionPlanner(plan, [UNIT])
    base_events = base.run(keys)

    inject_at = 25.0
    live_human = Obstacle3D.create(
        obstacle_id="LIVE-HUM",
        aisle=2,
        kind="human",
        config=plan.config,
        section="all",
        start_s=inject_at,
    )
    sim = MissionPlanner(plan, [UNIT])
    events = sim.run(keys, obstacles=[live_human])

    # Causality preserved before injection timestamp.
    assert [e for e in events if e["at_s"] < inject_at - 1e-4] == [
        e for e in base_events if e["at_s"] < inject_at - 1e-4
    ]
    # All aisle 1 slots completed; aisle 2 slots unvisited after inject_at are blocked.
    processed = {e["location"] for e in events if e["state"] == "PROCESSING"}
    assert all(k in processed for k in keys if k.startswith("R01-"))
    assert len(sim.blocked_locations) > 0
    assert_conflict_free_reservations(sim)


def test_solo_rth_and_all_blocked_finish_gracefully_without_zero_division():
    plan = make_warehouse(drones=1)
    ledger = replay(plan, Scenario(seed=7, occupancy=50, discrepancies=0), [], [])
    r03_keys = [k for k in MissionPlanner(plan, [UNIT]).targets if k.startswith("R03-")]

    # Case 1: 100% of requested targets blocked by permanent human
    human = Obstacle3D.create(
        obstacle_id="HUM-ALL", aisle=2, kind="human", config=plan.config, section="all"
    )
    res_blocked = inspect(
        plan,
        ledger,
        [UNIT],
        r03_keys,
        [],
        7,
        SensorSettings(0, 0, 0),
        Economics(),
        obstacles=[human],
    )
    assert len(res_blocked["events"]) >= 1
    assert res_blocked["observations"] == []
    assert res_blocked["report"]["positions"] == 0
    assert res_blocked["report"]["requested"] == len(r03_keys)
    assert res_blocked["report"]["blocked"] == len(r03_keys)
    assert res_blocked["report"]["duration_s"] == 0

    # Case 2: Solo drone receives RTH mid-mission (no backup drone available)
    res_rth = inspect(
        plan,
        ledger,
        [UNIT],
        r03_keys,
        [],
        7,
        SensorSettings(0, 0, 0),
        Economics(),
        interventions=[Intervention.create(at_s=15.0, action="rth", drone="D01")],
    )
    assert res_rth["report"]["rth_count"] == 1
    assert res_rth["report"]["blocked"] > 0
    assert any(a["code"] == "rth_no_backup" for a in res_rth["alerts"])


def test_invalid_obstacle_and_intervention_raise_stock_error():
    plan = make_warehouse(drones=2)
    with pytest.raises(StockError):
        Obstacle3D.create(obstacle_id="BAD-A", aisle=99, kind="human", config=plan.config)
    with pytest.raises(StockError):
        Obstacle3D.create(
            obstacle_id="BAD-T", aisle=1, kind="forklift", config=plan.config, start_s=50, end_s=20
        )
    with pytest.raises(StockError):
        Obstacle3D.create(
            obstacle_id="BAD-L", aisle=1, kind="forklift", config=plan.config, blocked_levels=[9]
        )
    with pytest.raises(StockError):
        Intervention.create(at_s=-1.0, action="rth", drone="D01")
    sim = MissionPlanner(plan, [replace(UNIT, enabled=True), replace(UNIT, enabled=False)])
    with pytest.raises(StockError):
        sim.run(
            ["R01-L01-B01-S01"],
            interventions=[Intervention.create(at_s=5.0, action="rth", drone="D02")],
        )


def test_level_1_picking_policy_omits_l1_when_disabled():
    plan = make_warehouse(drones=2)
    sim = MissionPlanner(plan, [UNIT, UNIT])
    events = sim.run(list(sim.targets), include_level_1=False)
    processed = {e["location"] for e in events if e["state"] == "PROCESSING"}
    expected = {k for k, t in sim.targets.items() if t.level != 1}
    assert len(expected) == 160
    assert processed == expected
    assert len(sim.omitted_level_1) == 80
    assert all("-L01-" not in loc for loc in processed)
    assert any(a["code"] == "level_1_omitted" for a in sim.alerts)
