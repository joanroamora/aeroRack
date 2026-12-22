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
