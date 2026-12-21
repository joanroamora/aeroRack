"""Deterministic inventory generation and replay for a validated warehouse."""

from dataclasses import asdict, dataclass, replace
from math import floor
from random import Random

from backend.domain.inventory import SKU, Movement, StockError, StockLedger, WMSRecord, barcode
from backend.domain.warehouse import Warehouse

# Simulated product names, packaging and number of consumer units per package.
PRODUCTS = (
    ("Café molido", "Ground coffee", "box", 12),
    ("Filtros de agua", "Water filters", "bin", 6),
    ("Cacao en polvo", "Cocoa powder", "box", 16),
    ("Cables USB", "USB cables", "bin", 32),
    ("Té verde", "Green tea", "box", 24),
    ("Botellas térmicas", "Insulated bottles", "box", 8),
    ("Lámparas LED", "LED lamps", "box", 10),
    ("Rodamientos", "Bearings", "bin", 20),
    ("Cuadernos", "Notebooks", "box", 18),
    ("Guantes de trabajo", "Work gloves", "bin", 12),
    ("Cinta de embalaje", "Packing tape", "box", 24),
    ("Adaptadores", "Adapters", "bin", 15),
)


@dataclass(frozen=True, slots=True)
class Scenario:
    seed: int
    occupancy: int
    discrepancies: int


def catalog_for(warehouse: Warehouse, seed: int) -> dict[str, SKU]:
    rng = Random(f"catalog:{seed}")
    c = warehouse.config
    result = {}
    for index, (es, en, kind, units) in enumerate(rng.sample(PRODUCTS, len(PRODUCTS)), 1):
        across, deep, layers = rng.randint(2, 4), rng.randint(2, 4), rng.randint(2, 5)
        key = f"SKU-{index:03d}"
        # Leave clearance around packages and reserve 10% of level height for pallet and headroom.
        result[key] = SKU(
            key,
            es,
            en,
            barcode(2_000_000 + index),
            kind,
            units,
            floor(c.pallet_width * 950 / across) / 1000,
            floor(c.pallet_depth * 950 / deep) / 1000,
            floor(c.level_pitch * 900 / layers) / 1000,
            across * deep,
            across * deep * layers,
        )
    return result


def randomize(warehouse: Warehouse, scenario: Scenario) -> StockLedger:
    ids = [loc.id for rack in warehouse.racks for level in rack.levels for loc in level.locations]
    if not (0 <= scenario.occupancy <= 100 and 0 <= scenario.discrepancies <= len(ids)):
        raise StockError("parameters")
    catalog = catalog_for(warehouse, scenario.seed)
    stock = StockLedger(
        set(ids),
        {g.id for g in warehouse.gates if g.role == "receiving"},
        {g.id for g in warehouse.gates if g.role == "dispatch"},
        catalog,
    )
    Random(f"layout:{scenario.seed}").shuffle(ids)
    loads = Random(f"loads:{scenario.seed}")
    skus = list(catalog.values())
    count = (len(ids) * scenario.occupancy + 50) // 100
    for i, loc in enumerate(ids[:count], 1):
        sku = loads.choice(skus)
        pallet = stock.pallet(i, sku.id, loads.randint(1, sku.capacity))
        stock.physical.slots[loc] = pallet
        stock.wms.slots[loc] = WMSRecord.register(pallet)

    # Alter only the initial expectation. Every chosen position differs exactly once.
    errors = Random(f"errors:{scenario.seed}")
    occupied_errors = 0
    for i, loc in enumerate(errors.sample(ids, scenario.discrepancies)):
        expected = stock.wms.slots
        if loc not in expected:
            sku = errors.choice(skus)
            phantom = stock.pallet(len(ids) + i + 1, sku.id, errors.randint(1, sku.capacity))
            expected[loc] = WMSRecord.register(phantom)
            continue
        record = expected[loc]
        match occupied_errors % 3:
            case 0:
                del expected[loc]
            case 1:
                expected[loc] = replace(record, packs=record.packs - 1 if record.packs > 1 else 2)
            case 2:
                other = errors.choice([s for s in skus if s.id != record.sku])
                expected[loc] = replace(
                    record, sku=other.id, packs=min(record.packs, other.capacity)
                )
        occupied_errors += 1
    return stock


def simulate(warehouse: Warehouse, scenario: Scenario, commands: list[Movement]) -> dict:
    ledger = randomize(warehouse, scenario)
    for command in commands:
        ledger.apply(command)
    return {
        "version": 1,
        "scenario": asdict(scenario),
        "catalog": {key: asdict(item) for key, item in ledger.catalog.items()},
        "physical": asdict(ledger.physical),
        "wms": asdict(ledger.wms),
        "differences": ledger.differences(),
        "events": [asdict(e) for e in ledger.events],
    }
