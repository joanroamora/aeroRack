from dataclasses import replace
from itertools import groupby

import pytest

from backend.application.fleet import DroneSetup, FleetTrial
from backend.application.planner import LayoutPlanner
from backend.application.profiles import CATALOG
from backend.domain.fleet import State
from backend.domain.warehouse import WarehouseConfig

UNIT = DroneSetup(CATALOG[0].id, CATALOG[0].defaults)


def trial(*units, **config):
    plan = LayoutPlanner(WarehouseConfig(drones=len(units), **config)).generate()
    return FleetTrial(plan, list(units))


def completed_locations(drone_result: dict) -> list[str]:
    locs = [
        f["location"]
        for f in drone_result["frames"]
        if f["state"] == "FLYING" and f["activity"] in ("inspecting", "verifying", "patrolling")
    ]
    return [loc for loc, _ in groupby(locs)]


@pytest.mark.parametrize("model", CATALOG, ids=lambda m: m.id)
@pytest.mark.parametrize("orientation", ["vertical", "horizontal"])
def test_cycle_completes_single_pass_and_recharges(model, orientation):
    setup = DroneSetup(model.id, model.defaults)
    sim = trial(setup, orientation=orientation, depth=30)
    result = sim.run()
    assert result == trial(setup, orientation=orientation, depth=30).run()
    data = result["drones"][0]
    frames = sim.drones[0].frames
    assert [f.at_s for f in frames] == sorted(f.at_s for f in frames)
    assert list(dict.fromkeys(f.state for f in frames)) == [
        State.OUTBOUND,
        State.FLYING,
        State.RETURNING,
        State.QUEUED,
        State.CHARGING,
        State.IDLE,
    ]
    visited = completed_locations(data)
    assert len(visited) == len(set(visited)) == data["stops"]
    assert data["assigned"] == 240
    if data["reason"] == "reserve_reached":
        assert 0 < data["stops"] < 240
    else:
        assert data["reason"] is None and data["stops"] == 240
    assert min(f.pct for f in frames) >= 20 - 1e-6
    assert frames[-1].position == frames[0].position and frames[-1].pct == 100
    assert data["charged_wh"] == pytest.approx(data["consumed_wh"])
    assert data["flight_s"] > 0 and data["charge_s"] > 0


def test_reserve_cuts_cycle_short_without_violating_battery_limit():
    tight = replace(UNIT, profile=replace(UNIT.profile, reserve_pct=75))
    data = trial(tight).run()["drones"][0]
    assert data["reason"] == "reserve_reached"
    assert 0 < data["stops"] < data["assigned"] == 240
    assert min(f["pct"] for f in data["frames"]) >= 75 - 1e-6
    assert next(f for f in data["frames"] if f["state"] == "RETURNING")["pct"] > 75


@pytest.mark.parametrize("orientation", ["vertical", "horizontal"])
@pytest.mark.parametrize("task", ["rack_inspection", "gate_verification", "aisle_patrol"])
def test_two_drones_partition_tasks_with_no_overlap_and_single_pass(orientation, task):
    setup = replace(UNIT, task=task)
    results = trial(setup, setup, orientation=orientation, depth=30).run()["drones"]
    first = completed_locations(results[0])
    second = completed_locations(results[1])
    # Neither drone repeats its own stops, and the two drones never duplicate each other's work.
    assert len(first) == len(set(first)) and len(second) == len(set(second))
    assert set(first).isdisjoint(set(second))
    combined = set(first) | set(second)
    if task == "rack_inspection":
        assert len(first) == 120 and len(second) == 120 and len(combined) == 240
        assert {loc.split("-")[0] for loc in first} == {"R01", "R02", "R03", "R04"}
        assert {loc.split("-")[0] for loc in second} == {"R05", "R06", "R07", "R08"}
    elif task == "gate_verification":
        assert combined == {"IN01", "IN02", "OUT01", "OUT02"}
    else:
        assert combined == {"AISLE-01", "AISLE-02", "AISLE-03", "AISLE-04"}


def test_more_drones_than_aisles_still_avoids_overlap():
    results = trial(UNIT, UNIT, UNIT, aisles=1, racks=2).run()["drones"]
    sets = [set(completed_locations(r)) for r in results]
    assert sum(len(s) for s in sets) == 60
    assert len(set().union(*sets)) == 60
    assert all(r["stops"] == r["assigned"] == 20 for r in results)


def test_one_port_fifo_and_battery_isolation():
    sim = trial(UNIT, UNIT, UNIT, capacity=1)
    assert sim.drones[0].battery is not sim.drones[1].battery
    results = sim.run()["drones"]
    assert len({r["id"] for r in results}) == 3
    assert sum(r["stops"] for r in results) == 240
    # Charging windows on a single-port station never overlap and follow landing order.
    windows = sorted(
        (
            next(f["at_s"] for f in r["frames"] if f["state"] == "CHARGING"),
            r["frames"][-1]["at_s"],
            r["wait_s"],
        )
        for r in results
    )
    assert windows[0][2] == 0
    assert windows[1][2] > 0 and windows[2][2] > windows[1][2]
    for prev, nxt in zip(windows, windows[1:], strict=False):
        assert nxt[0] == pytest.approx(prev[1])


def test_independent_stations_and_multiple_ports():
    results = trial(UNIT, UNIT, UNIT, UNIT, chargers=2, capacity=2).run()["drones"]
    assert [r["station"] for r in results] == ["S01", "S02", "S01", "S02"]
    assert all(r["wait_s"] == 0 for r in results)
    assert sum(r["stops"] for r in results) == 240


def test_partial_unsafe_start_and_disabled_unit():
    low = replace(UNIT, initial_pct=10)
    disabled = replace(UNIT, enabled=False, initial_pct=25)
    sim = trial(low, disabled, replace(UNIT, initial_pct=70))
    charging, idle, flying = sim.run()["drones"]
    assert charging["flight_s"] == 0 and charging["reason"] == "low_start"
    assert charging["charged_wh"] == 54
    assert len(idle["frames"]) == 1
    idle_frame = idle["frames"][0]
    assert idle_frame["at_s"] == 0 and idle_frame["state"] == "IDLE" and idle_frame["pct"] == 25
    assert idle_frame["position"] == sim.drones[1].position
    assert idle_frame["location"] == "S01" and idle_frame["activity"] == "idle"
    assert (
        idle_frame["power_w"] == 0 and idle_frame["voltage_v"] > 0 and idle_frame["temp_c"] == 22.0
    )
    assert flying["consumed_wh"] > 0
    assert flying["charged_wh"] == pytest.approx(
        UNIT.profile.energy_wh * 0.3 + flying["consumed_wh"]
    )
    assert flying["wait_s"] == 0


def test_no_station_or_impossible_distance_blocks_departure():
    no_base = trial(UNIT, chargers=0).run()["drones"][0]
    short = replace(UNIT, profile=replace(UNIT.profile, endurance_min=1, speed_m_s=0.05))
    too_far = trial(short).run()["drones"][0]
    assert no_base["reason"] == "no_station"
    assert too_far["reason"] == "insufficient_range"
    for result in (no_base, too_far):
        assert result["consumed_wh"] == result["charged_wh"] == 0
        assert result["frames"][0]["state"] == "BLOCKED"


def test_gate_verification_blocks_when_warehouse_has_no_gates():
    setup = replace(UNIT, task="gate_verification")
    data = trial(setup, receiving=0, dispatch=0).run()["drones"][0]
    assert data["reason"] == "no_gates"
    assert data["stops"] == 0 and data["assigned"] == 0
    assert data["frames"][0]["state"] == "BLOCKED"


def test_heterogeneous_fleet_and_nondefault_reserve():
    custom = replace(UNIT, profile=replace(UNIT.profile, reserve_pct=35))
    other = DroneSetup(CATALOG[1].id, CATALOG[1].defaults)
    a, b = trial(custom, other).run()["drones"]
    assert a["stops"] == 120 and b["stops"] == 120
    assert a["flight_s"] > b["flight_s"]
    assert min(f["pct"] for f in a["frames"]) >= 35
    assert min(f["pct"] for f in b["frames"]) >= 20
    assert UNIT.profile.reserve_pct == 20
    assert trial().run()["drones"] == []


def test_fleet_trial_can_omit_level_1_for_manual_picking():
    plan = LayoutPlanner(WarehouseConfig(drones=2)).generate()
    res = FleetTrial(plan, [UNIT, UNIT], include_level_1=False).run()
    assert res["include_level_1"] is False
    a, b = res["drones"]
    assert a["assigned"] == 80 and b["assigned"] == 80
    visited = completed_locations(a) + completed_locations(b)
    assert len(visited) == 160
    assert all("-L01-" not in loc for loc in visited)
    # Single-level warehouse still authorizes Level 1 automatically.
    one_level = LayoutPlanner(WarehouseConfig(drones=1, levels=1)).generate()
    res_one = FleetTrial(one_level, [UNIT], include_level_1=False).run()
    assert res_one["include_level_1"] is True
    assert res_one["drones"][0]["assigned"] == 80
