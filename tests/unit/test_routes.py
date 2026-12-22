from dataclasses import replace

import pytest

from backend.application.fleet import DroneSetup
from backend.application.planner import LayoutPlanner
from backend.application.profiles import CATALOG
from backend.application.routes import MissionPlanner
from backend.domain.inventory import StockError
from backend.domain.warehouse import WarehouseConfig

UNIT = DroneSetup("eyesee", CATALOG[0].defaults)


def planner(units=(UNIT, UNIT), **config):
    warehouse = LayoutPlanner(WarehouseConfig(drones=len(units), **config)).generate()
    return MissionPlanner(warehouse, list(units))


@pytest.mark.parametrize("orientation", ["horizontal", "vertical"])
def test_routes_cover_slots_once_and_protect_shared_airspace(orientation):
    sim = planner(depth=30, orientation=orientation)
    events = sim.run(list(sim.targets))
    assert events == planner(depth=30, orientation=orientation).run(list(sim.targets))
    assert sorted(e["location"] for e in events if e["state"] == "PROCESSING") == sorted(
        sim.targets
    )
    assert all(d.position == sim.bases[d.id] and d.flight_s > 0 for d in sim.active)
    assert min(e["pct"] for e in events) >= 20
    reservations = sim.reservations.intervals
    for zone in range(5):
        spans = sorted((r["start"], r["end"]) for r in reservations if r["zone"] == zone)
        assert spans and all(a[1] <= b[0] for a, b in zip(spans, spans[1:], strict=False))
    assert any(
        a["zone"] and b["zone"] and a["drone"] != b["drone"] and a["start"] < b["start"] < a["end"]
        for a in reservations
        for b in reservations
    )


def test_range_and_initial_charge_and_port_queue():
    low = replace(UNIT, initial_pct=2, profile=replace(UNIT.profile, endurance_min=2))
    sim = planner((low, low), capacity=1)
    events = sim.run(list(sim.targets))
    assert len([e for e in events if e["state"] == "CHARGING"]) > 2
    assert sim.active[1].wait_s >= 0.98 * 90 * 60
    assert all(e["pct"] >= 20 for e in events if e["state"] in ("RETURNING", "IDLE"))
    assert all(d.battery.consumed_wh > 60 for d in sim.active)


def test_infeasible_drone_stays_grounded_and_bad_targets_fail():
    slow = replace(UNIT, profile=replace(UNIT.profile, speed_m_s=0.05, endurance_min=1))
    loc = "R01-L02-C01"
    assert {e["drone"] for e in planner((slow, UNIT)).run([loc])} == {"D02"}
    for targets in [[], ["unknown"], [loc, loc]]:
        with pytest.raises(StockError, match="targets"):
            planner().run(targets)
    with pytest.raises(StockError, match="insufficient_range"):
        planner((slow,)).run([loc])
    with pytest.raises(StockError, match="no_station"):
        planner(chargers=0)
    with pytest.raises(StockError, match="no_drone"):
        planner((replace(UNIT, enabled=False),))


@pytest.mark.parametrize("orientation", ["vertical", "horizontal"])
def test_face_approach_and_vertical_repositioning(orientation):
    sim = planner((UNIT,), depth=30, orientation=orientation)
    keys = ["R01-L01-C01", "R02-L01-C01", "R01-L03-C01", "R02-L03-C01"]
    events = sim.run(keys)
    scans = [e for e in events if e["state"] == "SCANNING"]
    assert len({e["position"] for e in scans}) == len(keys)
    c = sim.plan.config
    aisle = sim.plan.aisles[0]
    edge = c.axes(aisle.x, aisle.y)[0]
    for scan in scans:
        target = sim.targets[scan["location"]]
        assert scan["target_level"] == target.level
        cross, along = c.axes(*scan["position"][:2])
        assert edge < cross < edge + c.aisle_width
        assert (cross < edge + c.aisle_width / 2) == scan["location"].startswith("R01")
        assert scan["position"][2] == pytest.approx((target.level - 0.5) * c.level_pitch)
        start = events[scan["seq"] - 2]
        assert start["state"] == "NAVIGATING" and start["location"] == scan["location"]
        assert start["at_s"] < scan["at_s"] and start["position"][:2] != scan["position"][:2]
        cost = sum(leg.seconds for leg in sim.return_legs(sim.active[0], target)) * 2 + 3
        assert sim.candidates(target)["D01"] == pytest.approx(cost)


@pytest.mark.parametrize("num_drones,count", [(1, 30), (2, 30), (3, 10), (4, 2), (7, 17)])
def test_split_one_rack_and_serialize_shared_aisle(num_drones, count):
    sim = planner((UNIT,) * num_drones)
    requested = [k for k in sim.targets if k.startswith("R01-")][:count]
    jobs = sim.assign(requested)
    assert jobs == sim.assign(list(reversed(requested)))
    sizes = list(map(len, jobs.values()))
    assert max(sizes) - min(sizes) <= 1
    result = sim.run(requested)
    assert sorted(e["location"] for e in result if e["state"] == "SCANNING") == sorted(requested)
    flights = sorted((r["start"], r["end"]) for r in sim.reservations.intervals if r["zone"] == 1)
    assert len(flights) == min(count, num_drones)
    assert all(a[1] <= b[0] for a, b in zip(flights, flights[1:], strict=False))


def test_available_charge_and_previous_assignments_matter_on_repeat_visits():
    sim = planner((replace(UNIT, initial_pct=12), UNIT, UNIT, replace(UNIT, enabled=False)))
    slot = "R01-L01-C01"
    sim.run([slot])
    sim.run([slot])
    assert sim.visits == {"D02": 1, "D03": 1}
    assert sim.active[0].flight_s == 0
