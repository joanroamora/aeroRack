from dataclasses import fields
from math import ceil, floor

from backend.domain.warehouse import (
    ChargingStation,
    Gate,
    LayoutError,
    Rack,
    Rect,
    Warehouse,
    WarehouseConfig,
)

EDGE = 0.6
SERVICE = 2.5
GATE_WIDTH = 2.6
STATION_WIDTH = 1.6
SEPARATION = 0.4


def centered_offset(available: float, used: float) -> float:
    # Snap the common origin once. Rounding each half-millimetre tie separately
    # can shrink alternating clearances by a millimetre.
    return floor((available - used) * 500 + 1e-7) / 1000


def frontage(gates: int, stations: int = 0) -> float:
    return gates * GATE_WIDTH + stations * STATION_WIDTH + max(0, gates + stations - 1) * SEPARATION


class LayoutPlanner:
    def __init__(self, config: WarehouseConfig):
        config.validate()
        # Normalise only dimensions at the boundary, preserving all integer counts.
        self.c = WarehouseConfig(
            **{
                f.name: round(v, 3) if isinstance(v := getattr(config, f.name), float) else v
                for f in fields(config)
            }
        )
        c = self.c
        self.cross, self.along = c.axes(c.width, c.depth)
        self.run = round(c.columns * c.pitch, 3)
        self.counts = [c.racks // c.aisles + (i < c.racks % c.aisles) for i in range(c.aisles)]
        self.span = (
            sum(min(n, 2) * c.pallet_depth + c.aisle_width for n in self.counts)
            + (c.aisles - 1) * c.rack_gap
        )
        segments = ceil(max(self.counts) / 2)
        length = segments * self.run + (segments - 1) * c.rack_gap
        width = max(self.span, frontage(c.receiving, c.chargers), frontage(c.dispatch))
        w, d = c.axes(width + EDGE * 2, length + SERVICE * 2)
        self.minimum = {
            "width": round(w, 3),
            "depth": round(d, 3),
            "height": round(c.level_pitch * c.levels, 3),
        }

    def box(self, u, v, width, length):
        return Rect(*(round(k, 3) for k in (*self.c.axes(u, v), *self.c.axes(width, length))))

    def resources(self):
        c = self.c
        gates, stations = [], []
        for role, count, offset, start in (
            ("receiving", c.receiving, self.along - 1.5, EDGE),
            ("dispatch", c.dispatch, 0, self.cross - EDGE - frontage(c.dispatch)),
        ):
            for i in range(count):
                rect = self.box(start + i * (GATE_WIDTH + SEPARATION), offset, GATE_WIDTH, 1.5)
                gates.append(
                    Gate(f"{'IN' if role == 'receiving' else 'OUT'}{i + 1:02}", rect, role)
                )
        for i in range(c.chargers):
            u = self.cross - EDGE - STATION_WIDTH - i * (STATION_WIDTH + SEPARATION)
            stations.append(
                ChargingStation(
                    f"S{i + 1:02}",
                    self.box(u, self.along - 1.8, STATION_WIDTH, STATION_WIDTH),
                    c.capacity,
                )
            )
        return gates, stations

    def validate(self, rect, aisle, number, side, existing):
        c = self.c
        u, v = c.axes(rect.x, rect.y)
        a, _ = c.axes(aisle.x, aisle.y)
        start = a - c.pallet_depth if side < 0 else a + c.aisle_width
        if (
            u < EDGE
            or u + c.pallet_depth > self.cross - EDGE + 1e-7
            or v < SERVICE
            or v + self.run > self.along - SERVICE + 1e-7
        ):
            raise LayoutError("bounds")
        # Each face must remain accessible from its original aisle.
        if not -1e-7 <= (u - start) * side <= c.rack_gap + 1e-7:
            raise LayoutError("access")
        for other in existing:
            opposite = other.aisle == number and other.side != side
            if rect.conflicts(other.rect, 0 if opposite else c.rack_gap):
                raise LayoutError("collision", rack=other.id)

    def generate(self, moves: dict[str, tuple[float, float]] | None = None) -> Warehouse:
        c = self.c
        moves = dict(moves or {})
        if any(getattr(c, k) < value for k, value in self.minimum.items()):
            raise LayoutError("space", minimum=self.minimum)
        racks, aisles = [], []
        cursor = centered_offset(self.cross, self.span)
        # First construct all reserved aisle bands, including the short or single-sided ones.
        for n in self.counts:
            cursor += c.pallet_depth
            aisles.append(self.box(cursor, SERVICE, c.aisle_width, self.along - 2 * SERVICE))
            cursor += c.aisle_width + (c.pallet_depth if n > 1 else 0) + c.rack_gap
        for number, (aisle, count) in enumerate(zip(aisles, self.counts, strict=True), start=1):
            a, _ = c.axes(aisle.x, aisle.y)
            for i in range(count):
                key = f"R{len(racks) + 1:02}"
                side = 1 if i % 2 else -1
                n = (count + 1 - i % 2) // 2
                u = a - c.pallet_depth if side < 0 else a + c.aisle_width
                origin = centered_offset(self.along, n * self.run + (n - 1) * c.rack_gap)
                v = origin + (i // 2) * (self.run + c.rack_gap)
                if key in moves:
                    u, v = c.axes(*moves.pop(key))
                rect = self.box(u, v, c.pallet_depth, self.run)
                self.validate(rect, aisle, number, side, racks)
                if any(rect.conflicts(band) for band in aisles):
                    raise LayoutError("access")
                racks.append(Rack.create(key, rect, number, side, c))
        if moves:
            raise LayoutError("unknown")
        gates, stations = self.resources()
        return Warehouse(
            c, self.minimum, racks, aisles, gates, stations, c.racks * c.levels * c.columns
        )
