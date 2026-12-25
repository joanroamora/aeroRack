from dataclasses import dataclass
from typing import Literal

SLOTS_PER_BAY = 2


class LayoutError(ValueError):
    def __init__(self, code: str, **details):
        self.detail = {"code": code, **details}
        super().__init__(code)


@dataclass(frozen=True, slots=True)
class WarehouseConfig:
    width: float = 30
    depth: float = 20
    height: float = 8
    orientation: Literal["vertical", "horizontal"] = "vertical"
    aisles: int = 4
    aisle_width: float = 3
    racks: int = 8
    rack_gap: float = 0.4
    bays: int = 5
    levels: int = 3
    level_pitch: float = 1.8
    pallet_width: float = 1
    pallet_depth: float = 1.2
    slot_gap: float = 0.2
    receiving: int = 2
    dispatch: int = 2
    chargers: int = 1
    capacity: int = 2
    drones: int = 2

    def validate(self):
        bounded = (
            (0.1, 1000, ("width", "depth", "height")),
            (0.1, 50, ("aisle_width", "pallet_width", "pallet_depth", "level_pitch")),
            (0, 10, ("rack_gap", "slot_gap")),
            (1, 64, ("aisles", "levels", "capacity")),
            (1, 128, ("bays",)),
            (1, 256, ("racks",)),
            (0, 100, ("receiving", "dispatch", "chargers", "drones")),
        )
        for lower, upper, fields in bounded:
            for key in fields:
                value = getattr(self, key)
                if not lower <= value <= upper:
                    raise LayoutError("range", field=key, lower=lower, upper=upper)
        if self.racks < self.aisles:
            raise LayoutError("aisles")
        if self.racks * self.columns * self.levels > 50_000:
            raise LayoutError("limit")

    @property
    def slots_per_bay(self) -> int:
        return SLOTS_PER_BAY

    @property
    def columns(self) -> int:
        return self.bays * SLOTS_PER_BAY

    @property
    def horizontal(self) -> bool:
        return self.orientation == "horizontal"

    def axes(self, cross: float, along: float) -> tuple[float, float]:
        return (along, cross) if self.horizontal else (cross, along)

    @property
    def pitch(self) -> float:
        return self.pallet_width + self.slot_gap


@dataclass(frozen=True, slots=True)
class Rect:
    x: float
    y: float
    w: float
    h: float

    def conflicts(self, other: "Rect", gap: float = 0) -> bool:
        # Millimetre rounding must still allow two objects to touch at a shared edge.
        overlap = min(
            self.x + self.w - other.x,
            other.x + other.w - self.x,
            self.y + self.h - other.y,
            other.y + other.h - self.y,
        )
        return overlap + gap > 1e-7


@dataclass(frozen=True, slots=True)
class StorageLocation:
    id: str
    bay: int
    slot: int
    x: float
    y: float
    z: float


@dataclass(frozen=True, slots=True)
class StorageLevel:
    number: int
    locations: list[StorageLocation]


@dataclass(frozen=True, slots=True)
class Rack:
    id: str
    rect: Rect
    aisle: int
    side: int
    bays: int
    levels: list[StorageLevel]

    @classmethod
    def create(cls, key: str, rect: Rect, aisle: int, side: int, config: WarehouseConfig):
        levels = []
        for level in range(1, config.levels + 1):
            locations = []
            slot_index = 0
            for bay in range(1, config.bays + 1):
                for slot in range(1, SLOTS_PER_BAY + 1):
                    slot_index += 1
                    dx, dy = config.axes(
                        config.pallet_depth / 2,
                        config.pitch * (slot_index - 0.5),
                    )
                    locations.append(
                        StorageLocation(
                            f"{key}-L{level:02}-B{bay:02}-S{slot:02}",
                            bay,
                            slot,
                            round(rect.x + dx, 3),
                            round(rect.y + dy, 3),
                            round((level - 1) * config.level_pitch, 3),
                        )
                    )
            levels.append(StorageLevel(level, locations))
        return cls(key, rect, aisle, side, config.bays, levels)


@dataclass(frozen=True, slots=True)
class Gate:
    id: str
    rect: Rect
    role: Literal["receiving", "dispatch"]


@dataclass(frozen=True, slots=True)
class ChargingStation:
    id: str
    rect: Rect
    capacity: int


@dataclass(frozen=True, slots=True)
class Warehouse:
    config: WarehouseConfig
    minimum: dict[str, float]
    racks: list[Rack]
    aisles: list[Rect]
    gates: list[Gate]
    stations: list[ChargingStation]
    positions: int
