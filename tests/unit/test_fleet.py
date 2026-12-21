from dataclasses import replace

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


@pytest.mark.parametrize("model", CATALOG, ids=lambda m: m.id)
@pytest.mark.parametrize("orientation", ["vertical", "horizontal"])
def test_cycle_returns_with_reserve_and_recharges(model, orientation):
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
    assert min(f.pct for f in frames) == pytest.approx(20)
    assert next(f for f in frames if f.state == State.RETURNING).pct > 20
    assert frames[-1].position == frames[0].position and frames[-1].pct == 100
    assert data["consumed_wh"] == pytest.approx(model.defaults.energy_wh * 0.8)
    assert data["charged_wh"] == data["consumed_wh"]
    assert data["flight_s"] == pytest.approx(model.defaults.endurance_min * 48)
    assert data["charge_s"] == pytest.approx(model.defaults.charge_min * 48)


def test_one_port_fifo_and_battery_isolation():
    sim = trial(UNIT, UNIT, UNIT, capacity=1)
    assert sim.drones[0].battery is not sim.drones[1].battery
    results = sim.run()["drones"]
    assert [r["wait_s"] for r in results] == [0, 4320, 8640]
    assert len({r["id"] for r in results}) == 3
    for prev, nxt in zip(results, results[1:], strict=False):
        start = next(f for f in nxt["frames"] if f["state"] == "CHARGING")
        assert start["at_s"] == prev["frames"][-1]["at_s"]
        assert start["pct"] == 20


def test_independent_stations_and_multiple_ports():
    results = trial(UNIT, UNIT, UNIT, UNIT, chargers=2, capacity=2).run()["drones"]
    assert [r["station"] for r in results] == ["S01", "S02", "S01", "S02"]
    assert all(r["wait_s"] == 0 for r in results)


def test_partial_unsafe_start_and_disabled_unit():
    low = replace(UNIT, initial_pct=10)
    disabled = replace(UNIT, enabled=False, initial_pct=25)
    sim = trial(low, disabled, replace(UNIT, initial_pct=70))
    charging, idle, flying = sim.run()["drones"]
    assert charging["flight_s"] == 0 and charging["reason"] == "low_start"
    assert charging["charged_wh"] == 54
    assert idle["frames"] == [dict(at_s=0, state="IDLE", pct=25, position=sim.drones[1].position)]
    assert flying["consumed_wh"] == 30
    assert flying["charged_wh"] == 48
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


def test_heterogeneous_fleet_and_nondefault_reserve():
    custom = replace(UNIT, profile=replace(UNIT.profile, reserve_pct=35))
    other = DroneSetup(CATALOG[1].id, CATALOG[1].defaults)
    a, b = trial(custom, other).run()["drones"]
    assert a["flight_s"] == 702 and b["flight_s"] == 1440
    assert min(f["pct"] for f in a["frames"]) == 35
    assert min(f["pct"] for f in b["frames"]) == 20
    assert UNIT.profile.reserve_pct == 20
    assert trial().run()["drones"] == []
