"""Stock and movement rules. All distances are metres and times are virtual seconds."""

from dataclasses import dataclass, field
from typing import Literal


class StockError(ValueError):
    def __init__(self, code: str, location: str = ""):
        super().__init__(code)
        self.code = code
        self.location = location


def barcode(number: int) -> str:
    """EAN-13 label for simulation only. 20 is an internal-use prefix here."""
    digits = f"20{number:010d}"
    check = -sum(int(d) * (1 if i % 2 == 0 else 3) for i, d in enumerate(digits)) % 10
    return digits + str(check)


@dataclass(frozen=True, slots=True)
class SKU:
    id: str
    es: str
    en: str
    barcode: str
    packaging: Literal["box", "bin"]
    units_per_pack: int
    width: float
    depth: float
    height: float
    per_layer: int
    capacity: int


@dataclass(frozen=True, slots=True)
class Pallet:
    id: str
    barcode: str
    sku: str
    packs: int


@dataclass(frozen=True, slots=True)
class WMSRecord:
    id: str
    barcode: str
    sku: str
    packs: int

    @classmethod
    def register(cls, item: Pallet):
        return cls(item.id, item.barcode, item.sku, item.packs)


@dataclass(slots=True)
class PhysicalInventory:
    slots: dict[str, Pallet] = field(default_factory=dict)
    revision: int = 0


@dataclass(slots=True)
class WMSInventory:
    slots: dict[str, WMSRecord] = field(default_factory=dict)
    revision: int = 0


Action = Literal["receive", "putaway", "transfer", "dispatch"]


@dataclass(frozen=True, slots=True)
class Movement:
    action: Action
    source: str
    destination: str
    post_wms: bool
    sku: str = ""
    packs: int = 0


@dataclass(frozen=True, slots=True)
class WarehouseEvent:
    sequence: int
    time_s: int
    action: Action
    source: str
    destination: str
    item: Pallet
    post_wms: bool
    wms_revision: int


@dataclass(slots=True)
class StockLedger:
    locations: set[str]
    inbound: set[str]
    outbound: set[str]
    catalog: dict[str, SKU]
    physical: PhysicalInventory = field(default_factory=PhysicalInventory)
    wms: WMSInventory = field(default_factory=WMSInventory)
    events: list[WarehouseEvent] = field(default_factory=list)

    def pallet(self, serial: int, sku: str, packs: int) -> Pallet:
        if sku not in self.catalog:
            raise StockError("sku")
        if not 1 <= packs <= self.catalog[sku].capacity:
            raise StockError("capacity")
        return Pallet(f"PL-{serial:06d}", barcode(serial), sku, packs)

    def apply(self, cmd: Movement) -> None:
        """Validate both ledgers before changing either. One pallet per slot or receiving gate."""
        real, expected = self.physical.slots, self.wms.slots
        src, dst = cmd.source, cmd.destination
        entry, exit_ = cmd.action == "receive", cmd.action == "dispatch"

        if entry:
            if src or dst not in self.inbound:
                raise StockError("receiving_gate", dst)
            item = self.pallet(1_000_000 + len(self.events), cmd.sku, cmd.packs)
        else:
            if cmd.sku or cmd.packs:
                raise StockError("unexpected_payload")
            if cmd.action == "putaway":
                if src not in self.inbound:
                    raise StockError("receiving_gate", src)
            elif cmd.action not in ("dispatch", "transfer") or src not in self.locations:
                raise StockError("location", src)
            if src not in real:
                raise StockError("empty", src)
            item = real[src]
            if exit_:
                if dst not in self.outbound:
                    raise StockError("dispatch_gate", dst)
            elif dst not in self.locations:
                raise StockError("location", dst)

        if dst in real:
            raise StockError("occupied", dst)
        if cmd.post_wms:
            if not entry and (src not in expected or expected[src].id != item.id):
                raise StockError("wms_source", src)
            if dst in expected:
                raise StockError("wms_occupied", dst)

        if not entry:
            del real[src]
        if not exit_:
            real[dst] = item
        self.physical.revision += 1
        if cmd.post_wms:
            # Relocate the original digital record without correcting existing count or SKU errors.
            record = WMSRecord.register(item) if entry else expected.pop(src)
            if not exit_:
                expected[dst] = record
            self.wms.revision += 1
        seq = len(self.events) + 1
        self.events.append(
            WarehouseEvent(
                seq, seq * 60, cmd.action, src, dst, item, cmd.post_wms, self.wms.revision
            )
        )

    def differences(self) -> dict[str, str]:
        """Operator's simulator diagnostics only, never an input to drone reconciliation."""
        result = {}
        for location in sorted(self.physical.slots.keys() | self.wms.slots.keys()):
            actual = self.physical.slots.get(location)
            expected = self.wms.slots.get(location)
            if actual is None:
                result[location] = "missing"
            elif expected is None:
                result[location] = "extra"
            elif actual.id != expected.id:
                result[location] = "identity"
            elif actual.sku != expected.sku:
                result[location] = "product"
            elif actual.packs != expected.packs:
                result[location] = "quantity"
        return result
