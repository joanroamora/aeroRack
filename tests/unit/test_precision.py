"""Regression for independent rounding of centred rack and aisle boundaries."""

from dataclasses import replace
from random import Random

from backend.application.planner import LayoutPlanner
from backend.domain.warehouse import WarehouseConfig


def test_centred_and_exact_fit_on_millimetre_grid():
    rng = Random(21)
    for _ in range(400):
        aisles = rng.randint(1, 10)
        c = WarehouseConfig(
            aisles=aisles,
            racks=rng.randint(aisles, aisles * 4),
            width=100,
            depth=100,
            levels=1,
            columns=4,
            pallet_depth=round(rng.uniform(0.5, 2), 3),
            pallet_width=round(rng.uniform(0.6, 1.5), 3),
            aisle_width=round(rng.uniform(2, 4), 3),
            rack_gap=round(rng.uniform(0.15, 0.55), 3),
        )
        plan = LayoutPlanner(c).generate()
        exact = LayoutPlanner(replace(c, **plan.minimum)).generate()
        assert plan.positions == exact.positions == c.racks * c.columns


def test_back_spacing_does_not_widen_the_aisle():
    c = WarehouseConfig(aisles=1, racks=2, rack_gap=4)
    assert LayoutPlanner(c).generate().aisles[0].w == 3
