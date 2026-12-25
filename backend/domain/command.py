"""3D obstacle envelopes, safety policies, live interventions, and command alerts."""

from dataclasses import dataclass, field
from typing import Literal

from backend.domain.inventory import StockError
from backend.domain.warehouse import Warehouse, WarehouseConfig

ObstacleKind = Literal["human", "forklift", "pallet_floor", "full_block"]
AisleSection = Literal["all", "north", "center", "south"]
InterventionAction = Literal["rth"]
AlertSeverity = Literal["info", "warning", "critical"]
AlertCategory = Literal["obstacle", "reroute", "deferred", "rth", "cleared"]

VALID_KINDS = ("human", "forklift", "pallet_floor", "full_block")
VALID_SECTIONS = ("all", "north", "center", "south")
EPS = 1e-6


def default_blocked_levels(kind: ObstacleKind, total_levels: int) -> tuple[int, ...]:
    if kind in ("human", "full_block"):
        return tuple(range(1, total_levels + 1))
    if kind == "pallet_floor":
        return (1,)
    return tuple(range(1, min(2, total_levels) + 1))


@dataclass(frozen=True, slots=True)
class Obstacle3D:
    """A 3D aisle obstacle with level-aware blocking and strict human overflight policy."""

    id: str
    aisle: int
    kind: ObstacleKind
    section: AisleSection = "all"
    blocked_levels: tuple[int, ...] = (1,)
    start_s: float = 0.0
    end_s: float | None = None
    forbid_overflight: bool = False

    @classmethod
    def create(
        cls,
        *,
        obstacle_id: str,
        aisle: int,
        kind: ObstacleKind,
        config: WarehouseConfig,
        section: AisleSection = "all",
        blocked_levels: list[int] | tuple[int, ...] | None = None,
        start_s: float = 0.0,
        end_s: float | None = None,
    ) -> "Obstacle3D":
        if not obstacle_id or len(obstacle_id) > 32:
            raise StockError("obstacle", obstacle_id)
        if not 1 <= aisle <= config.aisles:
            raise StockError("obstacle", obstacle_id)
        if kind not in VALID_KINDS or section not in VALID_SECTIONS:
            raise StockError("obstacle", obstacle_id)
        if start_s < 0 or (end_s is not None and end_s <= start_s):
            raise StockError("obstacle", obstacle_id)

        # Strict safety policy: flying over humans or full closures is never permitted at any level.
        forbid_overflight = kind in ("human", "full_block")
        if forbid_overflight:
            levels = tuple(range(1, config.levels + 1))
        elif blocked_levels is None or len(blocked_levels) == 0:
            levels = default_blocked_levels(kind, config.levels)
        else:
            if any(not 1 <= lvl <= config.levels for lvl in blocked_levels):
                raise StockError("obstacle", obstacle_id)
            # Floor-supported equipment occupies the column continuously from floor up to max level.
            levels = tuple(range(1, max(blocked_levels) + 1))

        return cls(
            id=obstacle_id,
            aisle=aisle,
            kind=kind,
            section=section,
            blocked_levels=levels,
            start_s=round(float(start_s), 6),
            end_s=round(float(end_s), 6) if end_s is not None else None,
            forbid_overflight=forbid_overflight,
        )

    @property
    def is_permanent(self) -> bool:
        return self.end_s is None

    def is_active(self, at_s: float) -> bool:
        if at_s < self.start_s - EPS:
            return False
        if self.end_s is not None and at_s >= self.end_s - EPS:
            return False
        return True

    def is_active_during(self, t0: float, t1: float) -> bool:
        if t1 <= self.start_s + EPS:
            return False
        if self.end_s is not None and t0 >= self.end_s - EPS:
            return False
        return True

    def along_bounds(self, aisle_start: float, aisle_end: float) -> tuple[float, float]:
        span = aisle_end - aisle_start
        if self.section == "all":
            return (round(aisle_start, 3), round(aisle_end, 3))
        if self.section == "north":
            return (round(aisle_start, 3), round(aisle_start + span / 3, 3))
        if self.section == "center":
            return (round(aisle_start + span / 3, 3), round(aisle_start + 2 * span / 3, 3))
        return (round(aisle_start + 2 * span / 3, 3), round(aisle_end, 3))

    def overlaps_along(
        self, a_along: float, b_along: float, aisle_start: float, aisle_end: float
    ) -> bool:
        lo, hi = self.along_bounds(aisle_start, aisle_end)
        seg_lo, seg_hi = (a_along, b_along) if a_along <= b_along else (b_along, a_along)
        return max(seg_lo, lo) <= min(seg_hi, hi) + EPS

    def blocks_level(self, level: int | None) -> bool:
        if self.forbid_overflight:
            return True
        if level is None:
            return True
        return level in self.blocked_levels

    def blocked_ceiling_z(self, level_pitch: float, max_height: float) -> float:
        if self.forbid_overflight:
            return max_height
        return max(self.blocked_levels) * level_pitch

    def safe_overflight_z(
        self, level_pitch: float, total_levels: int, max_height: float
    ) -> float | None:
        if self.forbid_overflight:
            return None
        top_blocked = max(self.blocked_levels)
        if top_blocked >= total_levels:
            return None
        clearance_z = (top_blocked + 0.5) * level_pitch
        if clearance_z > max_height - 0.15:
            return None
        return round(clearance_z, 3)

    def blocks_altitude(self, z: float, level_pitch: float, max_height: float) -> bool:
        if self.forbid_overflight:
            return True
        return z < self.blocked_ceiling_z(level_pitch, max_height) + EPS

    def blocks_target(
        self,
        aisle: int,
        along: float,
        level: int | None,
        at_s: float,
        aisle_start: float,
        aisle_end: float,
    ) -> bool:
        if aisle != self.aisle or not self.is_active(at_s):
            return False
        if not self.overlaps_along(along, along, aisle_start, aisle_end):
            return False
        return self.blocks_level(level)

    def blocks_segment(
        self,
        aisle: int,
        a_along: float,
        b_along: float,
        min_z: float,
        level_pitch: float,
        max_height: float,
        at_s: float,
        aisle_start: float,
        aisle_end: float,
    ) -> bool:
        if aisle != self.aisle or not self.is_active(at_s):
            return False
        if not self.overlaps_along(a_along, b_along, aisle_start, aisle_end):
            return False
        return self.blocks_altitude(min_z, level_pitch, max_height)

    def visual_height_m(self, config: WarehouseConfig) -> float:
        if self.kind == "human":
            return min(config.height, 1.8)
        if self.kind == "full_block":
            return round(config.height * 0.85, 3)
        if self.kind == "pallet_floor":
            return round(
                min(config.height, max(self.blocked_levels) * config.level_pitch * 0.78), 3
            )
        return round(min(config.height, max(self.blocked_levels) * config.level_pitch * 0.88), 3)

    def to_dict(self, plan: Warehouse) -> dict:
        c = plan.config
        band = plan.aisles[self.aisle - 1]
        u_band, v_band = c.axes(band.x, band.y)
        w_band, l_band = c.axes(band.w, band.h)
        lo, hi = self.along_bounds(v_band, v_band + l_band)
        rx, ry = c.axes(u_band, lo)
        rw, rh = c.axes(w_band, hi - lo)
        cx, cy = c.axes(u_band + w_band / 2, (lo + hi) / 2)
        return {
            "id": self.id,
            "aisle": self.aisle,
            "kind": self.kind,
            "section": self.section,
            "blocked_levels": list(self.blocked_levels),
            "forbid_overflight": self.forbid_overflight,
            "start_s": self.start_s,
            "end_s": self.end_s,
            "along": [lo, hi],
            "height_m": self.visual_height_m(c),
            "rect": {
                "x": round(rx, 3),
                "y": round(ry, 3),
                "w": round(rw, 3),
                "h": round(rh, 3),
            },
            "center": [round(cx, 3), round(cy, 3)],
        }


@dataclass(frozen=True, slots=True)
class Intervention:
    """Operator command injected into a mission at a specific simulated timestamp."""

    at_s: float
    action: InterventionAction
    drone: str

    @classmethod
    def create(cls, *, at_s: float, action: InterventionAction, drone: str) -> "Intervention":
        if at_s < 0 or action != "rth" or not drone.startswith("D"):
            raise StockError("intervention", drone)
        return cls(at_s=round(float(at_s), 6), action=action, drone=drone)


@dataclass(frozen=True, slots=True)
class CommandAlert:
    """Structured decision or safety alert emitted by the mission command center."""

    seq: int
    at_s: float
    severity: AlertSeverity
    category: AlertCategory
    code: str
    drone: str = ""
    location: str = ""
    detail: dict = field(default_factory=dict)

    def to_dict(self) -> dict:
        return {
            "seq": self.seq,
            "at_s": self.at_s,
            "severity": self.severity,
            "category": self.category,
            "code": self.code,
            "drone": self.drone,
            "location": self.location,
            "detail": dict(self.detail),
        }
