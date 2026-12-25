from dataclasses import replace
from itertools import combinations

import pytest

from backend.application.planner import LayoutPlanner
from backend.domain.warehouse import LayoutError, WarehouseConfig


def test_fixture():
    planner = LayoutPlanner(WarehouseConfig())
    plan = planner.generate()
    assert plan == planner.generate()
    assert plan.positions == 240
    assert len(plan.aisles) == 4
    assert [g.role for g in plan.gates] == ["receiving"] * 2 + ["dispatch"] * 2
    assert plan.stations[0].capacity == 2
    assert plan.racks[0].bays == 5
    first_l2 = plan.racks[0].levels[1].locations[0]
    assert first_l2.id == "R01-L02-B01-S01"
    assert first_l2.bay == 1 and first_l2.slot == 1
    assert first_l2.z == 1.8
    assert plan.racks[0].levels[1].locations[1].id == "R01-L02-B01-S02"
    assert plan.racks[0].levels[1].locations[2].id == "R01-L02-B02-S01"
    assert LayoutPlanner(replace(plan.config, levels=4)).generate().positions == 320


@pytest.mark.parametrize("orientation", ["horizontal", "vertical"])
@pytest.mark.parametrize(("aisles", "racks"), [(1, 1), (2, 3), (4, 8), (2, 11), (8, 32)])
def test_geometry(orientation, aisles, racks):
    config = WarehouseConfig(
        orientation=orientation, racks=racks, aisles=aisles, width=100, depth=100
    )
    plan = LayoutPlanner(config).generate()
    rects = [r.rect for r in [*plan.racks, *plan.gates, *plan.stations]] + plan.aisles
    for a, b in combinations(rects, 2):
        assert not a.conflicts(b)
    ids = set()
    for rack in plan.racks:
        box = rack.rect
        for level in rack.levels:
            for slot in level.locations:
                assert box.x < slot.x < box.x + box.w
                assert box.y < slot.y < box.y + box.h
                assert 0 <= slot.z < config.height
                ids.add(slot.id)
    assert len(ids) == plan.positions == racks * 30
    exact = replace(config, **plan.minimum)
    assert LayoutPlanner(exact).generate().positions == plan.positions


def test_manual_move_is_atomic_and_translates_all_locations():
    planner = LayoutPlanner(WarehouseConfig())
    initial = planner.generate()
    rack = initial.racks[0]
    x, y = rack.rect.x, rack.rect.y
    moved = planner.generate({"R01": (x, y + 1)})
    for a, b in zip(rack.levels, moved.racks[0].levels, strict=True):
        for src, dst in zip(a.locations, b.locations, strict=True):
            assert src.id == dst.id
            assert dst.y == pytest.approx(src.y + 1)
    for key, point, error in [
        ("R01", (x, 0), "bounds"),
        ("R01", (x + 1, y), "access"),
        ("R02", (x, y), "access"),
        ("X", (x, y), "unknown"),
    ]:
        with pytest.raises(LayoutError, match=error):
            planner.generate({key: point})
    assert initial == planner.generate()


def test_rack_collision():
    planner = LayoutPlanner(WarehouseConfig(aisles=1, racks=3, depth=45))
    rack = planner.generate().racks[0]
    with pytest.raises(LayoutError, match="collision"):
        planner.generate({"R01": (rack.rect.x, rack.rect.y + 2)})
