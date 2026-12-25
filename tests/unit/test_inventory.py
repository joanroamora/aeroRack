from copy import deepcopy
from dataclasses import asdict

import pytest

from backend.application.planner import LayoutPlanner
from backend.application.stock import Scenario, randomize, simulate
from backend.domain.inventory import Movement, StockError
from backend.domain.warehouse import WarehouseConfig


@pytest.fixture
def warehouse():
    return LayoutPlanner(WarehouseConfig()).generate()


def test_independent_random_streams(warehouse):
    scenario = Scenario(314, 75, 16)
    stock = randomize(warehouse, scenario)
    assert stock == randomize(warehouse, scenario)
    assert stock.physical == randomize(warehouse, Scenario(314, 75, 0)).physical
    assert stock.physical != randomize(warehouse, Scenario(315, 75, 16)).physical
    assert len(stock.physical.slots) == 180
    assert len(stock.differences()) == 16
    assert set(stock.differences().values()) == {"quantity", "missing", "extra", "product"}
    assert set(stock.physical.slots) <= stock.locations
    assert stock.physical.slots is not stock.wms.slots


@pytest.mark.parametrize(
    ("occupancy", "discrepancies"), [(0, 0), (0, 240), (100, 240), (50, 0), (1, 3)]
)
def test_boundary_counts_and_labels(warehouse, occupancy, discrepancies):
    stock = randomize(warehouse, Scenario(2026, occupancy, discrepancies))
    assert len(stock.physical.slots) == (240 * occupancy + 50) // 100
    assert len(stock.differences()) == discrepancies
    assert {s.packaging for s in stock.catalog.values()} == {"box", "bin"}
    labels = set()
    for load in stock.physical.slots.values():
        sku = stock.catalog[load.sku]
        assert 1 <= load.packs <= sku.capacity
        assert 0 < sku.width * sku.depth * sku.height * load.packs < 1 * 1.2 * 1.8
        assert len(load.barcode) == 13
        assert sum(int(d) * (1 if i % 2 == 0 else 3) for i, d in enumerate(load.barcode)) % 10 == 0
        assert load.barcode not in labels
        labels.add(load.barcode)


@pytest.mark.parametrize("post", [True, False])
def test_full_cycle_conserves_stock_and_tracks_approval(warehouse, post):
    scenario = Scenario(1, 0, 0)
    stock = randomize(warehouse, scenario)
    a, b = "R01-L01-B01-S01", "R03-L03-B01-S02"
    commands = [
        Movement("receive", "", "IN01", post, "SKU-001", 2),
        Movement("putaway", "IN01", a, post),
        Movement("transfer", a, b, post),
        Movement("dispatch", b, "OUT02", post),
    ]
    for i, cmd in enumerate(commands, 1):
        stock.apply(cmd)
        assert len(stock.physical.slots) == (0 if i == 4 else 1)
        assert stock.wms.revision == i * int(post)
        assert stock.physical.revision == i
        assert stock.events[-1].item == stock.events[0].item
        assert stock.events[-1].time_s == i * 60
        assert len(stock.differences()) == (0 if post or i == 4 else 1)
    assert not stock.wms.slots
    assert simulate(warehouse, scenario, commands)["events"] == [asdict(e) for e in stock.events]


def test_wms_conflict_rejects_both_changes(warehouse):
    stock = randomize(warehouse, Scenario(8, 0, 240))
    stock.apply(Movement("receive", "", "IN01", True, "SKU-001", 1))
    snapshot = deepcopy(stock)
    with pytest.raises(StockError, match="wms_occupied"):
        stock.apply(Movement("putaway", "IN01", "R01-L01-B01-S01", True))
    assert stock == snapshot
    stock.apply(Movement("putaway", "IN01", "R01-L01-B01-S01", False))
    assert stock.wms == snapshot.wms
    assert stock.differences()["R01-L01-B01-S01"] == "identity"


def test_record_does_not_silently_correct_wrong_counts(warehouse):
    stock = randomize(warehouse, Scenario(0, 80, 60))
    src = next(k for k, v in stock.differences().items() if v == "quantity")
    dst = next(iter(stock.locations - stock.physical.slots.keys() - stock.wms.slots.keys()))
    record = stock.wms.slots[src]
    stock.apply(Movement("transfer", src, dst, True))
    assert stock.wms.slots[dst] == record
    assert stock.differences()[dst] == "quantity"


@pytest.mark.parametrize(
    "invalid",
    [
        Movement("receive", "", "IN01", False, "SKU-002", 1),
        Movement("receive", "", "IN02", True, "NOPE", 1),
        Movement("receive", "", "IN02", True, "SKU-001", 999),
        Movement("transfer", "IN01", "R01-L01-B01-S01", False),
        Movement("putaway", "IN01", "R99-L01-B01-S01", False),
        Movement("putaway", "IN01", "R01-L01-B01-S01", True),
        Movement("dispatch", "R01-L01-B01-S01", "OUT01", False),
    ],
)
def test_atomic_rejection(warehouse, invalid):
    stock = randomize(warehouse, Scenario(8, 0, 0))
    stock.apply(Movement("receive", "", "IN01", False, "SKU-001", 1))
    before = deepcopy(stock)
    with pytest.raises(StockError):
        stock.apply(invalid)
    assert stock == before
