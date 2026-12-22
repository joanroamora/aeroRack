"""A synthetic camera generates evidence. The decoder only receives evidence."""

from dataclasses import dataclass
from random import Random

from backend.domain.inventory import SKU, PhysicalInventory, WMSRecord, barcode


@dataclass(frozen=True, slots=True)
class SensorSettings:
    unreadable_pct: float = 2
    error_pct: float = 1
    margin_pct: float = 5


@dataclass(frozen=True, slots=True)
class Evidence:
    scene: str
    label: str
    volume_m3: float | None
    margin_pct: float
    confidence: float
    simulated: bool = True


class SyntheticCamera:
    def __init__(
        self,
        physical: PhysicalInventory,
        catalog: dict[str, SKU],
        seed: int,
        settings: SensorSettings,
    ):
        self._physical = physical
        self._catalog = catalog
        self.seed = seed
        self.settings = settings

    def capture(self, location: str, attempt: int) -> Evidence:
        rng = Random(f"sensor:{self.seed}:{location}:{attempt}")
        s = self.settings
        if rng.random() * 100 < s.unreadable_pct:
            return Evidence("occluded", "", None, s.margin_pct, 0)
        item = self._physical.slots.get(location)
        if not item:
            return Evidence("empty", "", 0, s.margin_pct, 0.98)
        sku = self._catalog[item.sku]
        packs = item.packs
        confidence = 0.98
        if rng.random() * 100 < s.error_pct:
            if rng.random() < 0.5:
                return Evidence("empty", "", 0, s.margin_pct, 0.61)
            packs = packs - 1 if packs > 1 else 2
            confidence = 0.68
        volume = (
            sku.width
            * sku.depth
            * sku.height
            * item.packs
            * (1 + rng.uniform(-1, 1) * s.margin_pct / 100)
        )
        return Evidence(
            sku.packaging,
            f"{item.barcode}|{sku.barcode}|{packs}",
            round(volume, 9),
            s.margin_pct,
            confidence,
        )


@dataclass(frozen=True, slots=True)
class Readout:
    id: str
    barcode: str
    sku: str
    packs: int


class LabelReader:
    def __init__(self, catalog: dict[str, SKU]):
        self.codes = {s.barcode: s for s in catalog.values()}

    def decode(self, evidence: Evidence) -> Readout | None:
        if not evidence.label:
            return None
        try:
            code, product, quantity = evidence.label.split("|")
            sku = self.codes[product]
            serial = int(code[2:-1])
            if barcode(serial) != code or not 1 <= int(quantity) <= sku.capacity:
                return None
            return Readout(f"PL-{serial:06d}", code, sku.id, int(quantity))
        except ValueError, KeyError:
            return None


def reconcile(
    observed: Readout | None, expected: WMSRecord | None, scene: str, elsewhere: str | None
):
    if observed is None:
        if scene != "empty":
            return "unreadable"
        return "missing" if expected else "match"
    if elsewhere:
        return "displaced"
    if expected is None:
        return "extra"
    if observed.barcode != expected.barcode:
        return "identity"
    if observed.sku != expected.sku:
        return "product"
    if observed.packs != expected.packs:
        return "quantity"
    return "match"
