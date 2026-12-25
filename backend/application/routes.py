"""Aisle-constrained mission routing with 3D obstacle avoidance, deferrals, and live RTH."""

from collections import Counter, deque
from dataclasses import dataclass
from typing import Literal

from backend.application.fleet import STRIP_OFFSET, DroneSetup, Fleet
from backend.application.planner import SERVICE
from backend.domain.command import (
    AlertCategory,
    AlertSeverity,
    CommandAlert,
    Intervention,
    Obstacle3D,
)
from backend.domain.fleet import Drone, Point3D, State, TaskType
from backend.domain.inventory import StockError
from backend.domain.warehouse import Warehouse

SCAN_S = 2.0
PROCESS_S = 1.0
EPS = 1e-6


@dataclass(frozen=True, slots=True)
class Target:
    location: str
    aisle: int
    level: int | None
    position: Point3D
    entry: Point3D
    order: tuple
    task: TaskType = "rack_inspection"
    corridor: Literal["bottom", "top"] | None = None
    sweep_end: Point3D | None = None
    bay: int | None = None
    slot: int | None = None


@dataclass(frozen=True, slots=True)
class Leg:
    state: State
    end: Point3D
    seconds: float
    location: str
    zone: int
    task: TaskType = "rack_inspection"
    target_level: int | None = None
    energy_wh: float = 0.0
    power_w: float = 0.0


def leg_spans(legs: list[Leg]) -> list[tuple[int, float, float]]:
    spans: list[tuple[int, float, float]] = []
    t = 0.0
    for leg in legs:
        end = t + leg.seconds
        if spans and spans[-1][0] == leg.zone:
            spans[-1] = (leg.zone, spans[-1][1], end)
        else:
            spans.append((leg.zone, t, end))
        t = end
    return spans


class Reservations:
    """Reserve each occupied aisle and service crossing interval before takeoff."""

    def __init__(self):
        self.intervals: list[dict] = []
        self.pending: list[dict] = []

    def book(self, now: float, drone_id: str, spans: list[tuple[int, float, float]]) -> float:
        start = now
        # Only future intervals can conflict. Shift the entire flight, never wait in the air.
        self.pending = [r for r in self.pending if r["end"] > now]
        while True:
            blocked = [
                old["end"] - a
                for old in self.pending
                for zone, a, b in spans
                if zone == old["zone"] and start + a < old["end"] and start + b > old["start"]
            ]
            if not blocked:
                break
            start = max(blocked) + 0.001
        for zone, a, b in spans:
            self.intervals.append(
                dict(drone=drone_id, zone=zone, start=round(start + a, 6), end=round(start + b, 6))
            )
            self.pending.append(self.intervals[-1])
        return start

    def cancel_after(self, drone_id: str, after_s: float):
        kept: list[dict] = []
        for r in self.intervals:
            if r["drone"] != drone_id or r["end"] <= after_s + EPS:
                kept.append(r)
            elif r["start"] < after_s - EPS:
                kept.append({**r, "end": round(after_s, 6)})
        self.intervals = kept
        self.pending = [r for r in self.intervals if r["end"] > after_s - EPS]

    def record_immediate(
        self, now: float, drone_id: str, spans: list[tuple[int, float, float]]
    ) -> None:
        for zone, a, b in spans:
            entry = dict(drone=drone_id, zone=zone, start=round(now + a, 6), end=round(now + b, 6))
            self.intervals.append(entry)
            self.pending.append(entry)


class MissionPlanner(Fleet):
    def __init__(self, plan: Warehouse, units: list[DroneSetup]):
        super().__init__(plan, units)
        self.active = [d for d in self.drones if d.enabled]
        if not self.active:
            raise StockError("no_drone")
        if not plan.stations:
            raise StockError("no_station")
        self.reservations = Reservations()
        self.events: list[dict] = []
        self.alerts: list[dict] = []
        self.blocked_locations: dict[str, dict] = {}
        self.omitted_level_1: list[str] = []
        self.include_level_1: bool = True
        self.deferred_count: int = 0
        self.rth_events: list[dict] = []
        self.obstacles: list[Obstacle3D] = []
        self.interventions: list[Intervention] = []
        self.rth_at: dict[str, float] = {}
        self.rth_grounded: set[str] = set()
        self.queues: dict[str, deque[Target]] = {d.id: deque() for d in self.active}
        self.inbox: dict[str, list[Target]] = {d.id: [] for d in self.active}
        self.deferred: dict[str, list[tuple[float, Target, str]]] = {d.id: [] for d in self.active}
        self.wakeups: dict[str, object] = {}
        self._done_drones: set[str] = set()
        self._deferred_seen: set[str] = set()
        self._alert_dedup: set[tuple] = set()
        self.bases = {d.id: d.position for d in self.active}
        self.visits = Counter()
        self.targets: dict[str, Target] = {}
        self.gate_targets: dict[str, Target] = {}
        self.patrol_targets: dict[str, Target] = {}
        c = plan.config
        _, self.length = c.axes(c.width, c.depth)
        self.aisle_start = SERVICE
        self.aisle_end = self.length - SERVICE
        self.bottom_v = self.length - SERVICE + STRIP_OFFSET
        self.top_v = SERVICE - STRIP_OFFSET
        self.top_zone = len(plan.aisles) + 1
        self.cruise_z = min(c.height / 2, 2.5)
        self.gate_z = min(c.height / 2, 1.8)
        self.aisle_centers = [
            c.axes(aisle.x + aisle.w / 2, aisle.y + aisle.h / 2)[0] for aisle in plan.aisles
        ]

        for rack in plan.racks:
            cross = self.aisle_centers[rack.aisle - 1]
            # Scan each rack face from its own lane, one quarter of the aisle from the edge.
            cross += rack.side * c.aisle_width / 4
            for level in rack.levels:
                for loc in level.locations:
                    _, along = c.axes(loc.x, loc.y)
                    z = loc.z + c.level_pitch / 2
                    pos = (*c.axes(cross, along), z)
                    entry = (*c.axes(cross, self.length - SERVICE), z)
                    self.targets[loc.id] = Target(
                        loc.id,
                        rack.aisle,
                        level.number,
                        pos,
                        entry,
                        (0, rack.aisle, level.number, rack.side, along * rack.side, loc.id),
                        "rack_inspection",
                        bay=loc.bay,
                        slot=loc.slot,
                    )

        for gate in plan.gates:
            u, _ = c.axes(gate.rect.x + gate.rect.w / 2, gate.rect.y + gate.rect.h / 2)
            corridor: Literal["bottom", "top"] = "bottom" if gate.role == "receiving" else "top"
            v = self.bottom_v if corridor == "bottom" else self.top_v
            zone = 0 if corridor == "bottom" else self.top_zone
            pos = (*c.axes(u, v), self.gate_z)
            self.gate_targets[gate.id] = Target(
                gate.id,
                zone,
                None,
                pos,
                pos,
                (1, 0 if corridor == "bottom" else 1, u, 0, 0, gate.id),
                "gate_verification",
                corridor,
            )

        for aisle_idx in range(len(plan.aisles)):
            aisle_num = aisle_idx + 1
            center = self.aisle_centers[aisle_idx]
            south = (*c.axes(center, self.length - SERVICE), self.cruise_z)
            north = (*c.axes(center, SERVICE), self.cruise_z)
            loc = f"AISLE-{aisle_num:02d}"
            self.patrol_targets[loc] = Target(
                loc,
                aisle_num,
                None,
                south,
                south,
                (2, aisle_num, 0, 0, 0, loc),
                "aisle_patrol",
                None,
                north,
            )

        self.all_targets = {**self.targets, **self.gate_targets, **self.patrol_targets}

    def emit_alert(
        self,
        at_s: float,
        severity: AlertSeverity,
        category: AlertCategory,
        code: str,
        drone: str = "",
        location: str = "",
        detail: dict | None = None,
        dedup_key: tuple | None = None,
    ):
        if dedup_key is not None:
            if dedup_key in self._alert_dedup:
                return
            self._alert_dedup.add(dedup_key)
        alert = CommandAlert(
            seq=len(self.alerts) + 1,
            at_s=round(at_s, 6),
            severity=severity,
            category=category,
            code=code,
            drone=drone,
            location=location,
            detail=detail or {},
        )
        self.alerts.append(alert.to_dict())

    def record_blocked(
        self,
        target: Target,
        *,
        obstacle: Obstacle3D | None = None,
        reason: str = "obstacle_blocked",
    ):
        if target.location in self.blocked_locations:
            return
        self.blocked_locations[target.location] = {
            "location": target.location,
            "task": target.task,
            "aisle": target.aisle,
            "level": target.level,
            "obstacle_id": obstacle.id if obstacle else None,
            "kind": obstacle.kind if obstacle else None,
            "reason": reason,
        }

    def active_obstacles(self, at_s: float) -> list[Obstacle3D]:
        if not self.obstacles:
            return []
        return [o for o in self.obstacles if o.is_active(at_s)]

    def safe_aisle_overflight_z(
        self, aisle: int, a_along: float, b_along: float, at_s: float
    ) -> float | None:
        """Return 0.0 if unobstructed, min safe overflight altitude if clear above, or None."""
        c = self.plan.config
        required_z = 0.0
        for obs in self.active_obstacles(at_s):
            if obs.aisle != aisle:
                continue
            if not obs.overlaps_along(a_along, b_along, self.aisle_start, self.aisle_end):
                continue
            over_z = obs.safe_overflight_z(c.level_pitch, c.levels, c.height)
            if over_z is None:
                return None
            required_z = max(required_z, over_z)
        return required_z

    def aisle_segment_blocked(
        self, aisle: int, a_along: float, b_along: float, min_z: float, at_s: float
    ) -> list[Obstacle3D]:
        c = self.plan.config
        return [
            obs
            for obs in self.active_obstacles(at_s)
            if obs.blocks_segment(
                aisle,
                a_along,
                b_along,
                min_z,
                c.level_pitch,
                c.height,
                at_s,
                self.aisle_start,
                self.aisle_end,
            )
        ]

    def nearest_aisle_index(self, target_u: float) -> int:
        return min(
            range(len(self.aisle_centers)),
            key=lambda idx: abs(self.aisle_centers[idx] - target_u),
        )

    def clear_transit_aisle(self, target_u: float, at_s: float) -> tuple[int, float] | None:
        """Find nearest traversable aisle (preferring zero obstacles, then safe overflight)."""
        if not self.obstacles:
            return self.nearest_aisle_index(target_u), self.cruise_z
        indices = sorted(
            range(len(self.aisle_centers)),
            key=lambda idx: abs(self.aisle_centers[idx] - target_u),
        )
        overflight_fallback: tuple[int, float] | None = None
        for idx in indices:
            over_z = self.safe_aisle_overflight_z(idx + 1, self.aisle_start, self.aisle_end, at_s)
            if over_z is None:
                continue
            if over_z == 0.0:
                return idx, self.cruise_z
            if overflight_fallback is None:
                overflight_fallback = (idx, max(self.cruise_z, over_z))
        return overflight_fallback

    def blocking_obstacle_for_target(self, t: Target, at_s: float) -> Obstacle3D | None:
        if not self.obstacles:
            return None
        c = self.plan.config
        if t.corridor == "bottom":
            return None
        if t.corridor == "top":
            if self.clear_transit_aisle(c.axes(*t.position[:2])[0], at_s) is not None:
                return None
            # All aisles blocked against transit: attribute to the nearest active blocking obstacle.
            active = self.active_obstacles(at_s)
            return active[0] if active else None
        if t.task == "aisle_patrol":
            for obs in self.active_obstacles(at_s):
                if obs.aisle != t.aisle:
                    continue
                if obs.safe_overflight_z(c.level_pitch, c.levels, c.height) is None:
                    return obs
            return None
        _, along = c.axes(*t.position[:2])
        for obs in self.active_obstacles(at_s):
            if obs.blocks_target(t.aisle, along, t.level, at_s, self.aisle_start, self.aisle_end):
                return obs
        # Target slot itself is clear; verify at least one end (south or north) is reachable.
        south_ok = self.safe_aisle_overflight_z(t.aisle, along, self.aisle_end, at_s) is not None
        if south_ok:
            return None
        north_ok = (
            self.safe_aisle_overflight_z(t.aisle, self.aisle_start, along, at_s) is not None
            and self.clear_transit_aisle(c.axes(*t.position[:2])[0], at_s) is not None
        )
        if north_ok:
            return None
        for obs in self.active_obstacles(at_s):
            if (
                obs.aisle == t.aisle
                and obs.safe_overflight_z(c.level_pitch, c.levels, c.height) is None
            ):
                return obs
        active = self.active_obstacles(at_s)
        return active[0] if active else None

    def zoned_legs(
        self,
        drone: Drone,
        segments: list[tuple[Point3D, Point3D, int]],
        state: State,
        t: Target,
    ) -> list[Leg]:
        activity = state.lower()
        result = []
        for start, end, zone in segments:
            dt = drone.leg_time(start, end)
            if dt > 0:
                energy_wh, avg_w, _ = drone.power_model.leg_energy(start, end, dt, activity)
                result.append(
                    Leg(state, end, dt, t.location, zone, t.task, t.level, energy_wh, avg_w)
                )
        return result

    def _aisle_enter_segments(
        self,
        aisle: int,
        u_target: float,
        along_target: float,
        z_target: float,
        from_bottom: bool,
        at_s: float,
    ) -> list[tuple[Point3D, Point3D, int]] | None:
        """Build segments from the corridor strip into an aisle slot, climbing BEFORE entering."""
        c = self.plan.config
        strip = self.bottom_v if from_bottom else self.top_v
        edge = self.aisle_end if from_bottom else self.aisle_start
        strip_zone = 0 if from_bottom else self.top_zone
        over_z = self.safe_aisle_overflight_z(aisle, edge, along_target, at_s)
        if over_z is None:
            return None
        entry_z = max(z_target, over_z)
        strip_pt = (*c.axes(u_target, strip), entry_z)
        edge_pt = (*c.axes(u_target, edge), entry_z)
        target_pt = (*c.axes(u_target, along_target), z_target)
        if entry_z <= z_target + EPS:
            return [
                (strip_pt, edge_pt, strip_zone),
                (edge_pt, target_pt, aisle),
            ]
        # Overflight above a physical obstacle, then descend on the clear side of the aisle.
        center = self.aisle_centers[aisle - 1]
        c_edge = (*c.axes(center, edge), entry_z)
        c_above = (*c.axes(center, along_target), entry_z)
        c_low = (*c.axes(center, along_target), z_target)
        return [
            (strip_pt, c_edge, strip_zone),
            (c_edge, c_above, aisle),
            (c_above, c_low, aisle),
            (c_low, target_pt, aisle),
        ]

    def _aisle_exit_segments(
        self,
        aisle: int,
        pos: Point3D,
        to_bottom: bool,
        at_s: float,
    ) -> tuple[list[tuple[Point3D, Point3D, int]], Point3D] | None:
        """Exit an aisle from pos to the bottom or top service strip, climbing over physical obstacles if needed."""
        c = self.plan.config
        u_p, along_p = c.axes(*pos[:2])
        z_p = pos[2]
        edge = self.aisle_end if to_bottom else self.aisle_start
        strip = self.bottom_v if to_bottom else self.top_v
        strip_zone = 0 if to_bottom else self.top_zone
        over_z = self.safe_aisle_overflight_z(aisle, along_p, edge, at_s)
        if over_z is None:
            return None
        if over_z <= z_p + EPS:
            edge_pt = (*c.axes(u_p, edge), z_p)
            strip_pt = (*c.axes(u_p, strip), z_p)
            return [(pos, edge_pt, aisle), (edge_pt, strip_pt, strip_zone)], strip_pt
        center = self.aisle_centers[aisle - 1]
        c_here = (*c.axes(center, along_p), z_p)
        c_high = (*c.axes(center, along_p), over_z)
        c_edge = (*c.axes(center, edge), over_z)
        strip_pt = (*c.axes(center, strip), over_z)
        return (
            [
                (pos, c_here, aisle),
                (c_here, c_high, aisle),
                (c_high, c_edge, aisle),
                (c_edge, strip_pt, strip_zone),
            ],
            strip_pt,
        )

    def _corridor_cross_segments(
        self,
        start_pos: Point3D,
        from_bottom: bool,
        target_u: float,
        at_s: float,
    ) -> tuple[list[tuple[Point3D, Point3D, int]], Point3D] | None:
        """Cross from bottom_v to top_v (or reverse) through the nearest traversable aisle."""
        c = self.plan.config
        u_a, _ = c.axes(*start_pos[:2])
        transit = self.clear_transit_aisle((u_a + target_u) / 2, at_s)
        if transit is None:
            return None
        lane_idx, cz = transit
        lane_u = self.aisle_centers[lane_idx]
        lane_zone = lane_idx + 1
        v_a = self.bottom_v if from_bottom else self.top_v
        v_b = self.top_v if from_bottom else self.bottom_v
        edge_a = self.aisle_end if from_bottom else self.aisle_start
        edge_b = self.aisle_start if from_bottom else self.aisle_end
        z_start = 0 if from_bottom else self.top_zone
        z_end = self.top_zone if from_bottom else 0
        p1 = (*c.axes(u_a, v_a), cz)
        p2 = (*c.axes(lane_u, v_a), cz)
        p3 = (*c.axes(lane_u, edge_a), cz)
        p4 = (*c.axes(lane_u, edge_b), cz)
        p5 = (*c.axes(lane_u, v_b), cz)
        p6 = (*c.axes(target_u, v_b), cz)
        return (
            [
                (start_pos, p1, z_start),
                (p1, p2, z_start),
                (p2, p3, z_start),
                (p3, p4, lane_zone),
                (p4, p5, z_end),
                (p5, p6, z_end),
            ],
            p6,
        )

    def approach_legs(
        self, drone: Drone, t: Target, at_s: float = 0.0
    ) -> tuple[list[Leg], Point3D]:
        home = self.bases[drone.id]
        assert home is not None
        c = self.plan.config
        u_h, _ = c.axes(*home[:2])
        u_t, along_t = c.axes(*t.position[:2])
        z = t.position[2]
        if t.corridor == "bottom":
            p1 = (*home[:2], z)
            p2 = (*c.axes(u_h, self.bottom_v), z)
            segs = [(home, p1, 0), (p1, p2, 0), (p2, t.position, 0)]
            return self.zoned_legs(drone, segs, State.NAVIGATING, t), t.position
        if t.corridor == "top":
            transit = self.clear_transit_aisle((u_h + u_t) / 2, at_s)
            if transit is None:
                return [], home
            lane_idx, cz = transit
            lane_u = self.aisle_centers[lane_idx]
            lane_zone = lane_idx + 1
            p1 = (*home[:2], cz)
            p2 = (*c.axes(u_h, self.bottom_v), cz)
            p3 = (*c.axes(lane_u, self.bottom_v), cz)
            p4 = (*c.axes(lane_u, self.length - SERVICE), cz)
            p5 = (*c.axes(lane_u, SERVICE), cz)
            p6 = (*c.axes(lane_u, self.top_v), cz)
            p7 = (*c.axes(u_t, self.top_v), cz)
            segs = [
                (home, p1, 0),
                (p1, p2, 0),
                (p2, p3, 0),
                (p3, p4, 0),
                (p4, p5, lane_zone),
                (p5, p6, self.top_zone),
                (p6, p7, self.top_zone),
                (p7, t.position, self.top_zone),
            ]
            return self.zoned_legs(drone, segs, State.NAVIGATING, t), t.position

        if t.task == "aisle_patrol":
            over_z = self.safe_aisle_overflight_z(t.aisle, self.aisle_start, self.aisle_end, at_s)
            if over_z is None:
                return [], home
            patrol_z = max(z, over_z)
            target_pos = (*t.position[:2], patrol_z)
            p1 = (*home[:2], patrol_z)
            p2 = (*c.axes(u_h, self.bottom_v), patrol_z)
            p3 = (*c.axes(u_t, self.bottom_v), patrol_z)
            entry = (*t.entry[:2], patrol_z)
            segs = [
                (home, p1, 0),
                (p1, p2, 0),
                (p2, p3, 0),
                (p3, entry, 0),
                (entry, target_pos, t.aisle),
            ]
            return self.zoned_legs(drone, segs, State.NAVIGATING, t), target_pos

        if not self.obstacles:
            p1 = (*home[:2], z)
            p2 = (*c.axes(u_h, self.bottom_v), z)
            p3 = (*c.axes(u_t, self.bottom_v), z)
            segs = [
                (home, p1, 0),
                (p1, p2, 0),
                (p2, p3, 0),
                (p3, t.entry, 0),
                (t.entry, t.position, t.aisle),
            ]
            return self.zoned_legs(drone, segs, State.NAVIGATING, t), t.position

        south_enter = self._aisle_enter_segments(t.aisle, u_t, along_t, z, True, at_s)
        if south_enter is not None:
            entry_z = south_enter[0][0][2]
            p1 = (*home[:2], entry_z)
            p2 = (*c.axes(u_h, self.bottom_v), entry_z)
            segs = [
                (home, p1, 0),
                (p1, p2, 0),
                (p2, south_enter[0][0], 0),
                *south_enter,
            ]
            return self.zoned_legs(drone, segs, State.NAVIGATING, t), t.position

        # South blocked by no-overflight obstacle -> detour through a clear aisle to the north end.
        north_enter = self._aisle_enter_segments(t.aisle, u_t, along_t, z, False, at_s)
        if north_enter is None:
            return [], home
        p1 = (*home[:2], self.cruise_z)
        p2 = (*c.axes(u_h, self.bottom_v), self.cruise_z)
        crossed = self._corridor_cross_segments(p2, True, u_t, at_s)
        if crossed is None:
            return [], home
        cross_segs, top_pt = crossed
        segs = [
            (home, p1, 0),
            (p1, p2, 0),
            *cross_segs,
            (top_pt, north_enter[0][0], self.top_zone),
            *north_enter,
        ]
        return self.zoned_legs(drone, segs, State.NAVIGATING, t), t.position

    def work_legs(self, drone: Drone, t: Target, start_pos: Point3D) -> tuple[list[Leg], Point3D]:
        if t.task == "aisle_patrol" and t.sweep_end is not None:
            # Keep the safe altitude chosen during approach (e.g. elevated over a forklift).
            base_far = t.sweep_end if start_pos[:2] == t.position[:2] else t.position
            far_end: Point3D = (base_far[0], base_far[1], start_pos[2])
            sweep_s = drone.leg_time(start_pos, far_end)
            dt = sweep_s if sweep_s > 0 else SCAN_S
            scan_wh, scan_w, _ = drone.power_model.leg_energy(start_pos, far_end, dt, "patrolling")
            proc_wh, proc_w, _ = drone.power_model.leg_energy(
                far_end, far_end, PROCESS_S, "processing"
            )
            return (
                [
                    Leg(
                        State.SCANNING,
                        far_end,
                        dt,
                        t.location,
                        t.aisle,
                        t.task,
                        None,
                        scan_wh,
                        scan_w,
                    ),
                    Leg(
                        State.PROCESSING,
                        far_end,
                        PROCESS_S,
                        t.location,
                        t.aisle,
                        t.task,
                        None,
                        proc_wh,
                        proc_w,
                    ),
                ],
                far_end,
            )
        scan_act = "verifying" if t.task == "gate_verification" else "scanning"
        scan_wh, scan_w, _ = drone.power_model.leg_energy(start_pos, start_pos, SCAN_S, scan_act)
        proc_wh, proc_w, _ = drone.power_model.leg_energy(
            start_pos, start_pos, PROCESS_S, "processing"
        )
        return (
            [
                Leg(
                    State.SCANNING,
                    start_pos,
                    SCAN_S,
                    t.location,
                    t.aisle,
                    t.task,
                    t.level,
                    scan_wh,
                    scan_w,
                ),
                Leg(
                    State.PROCESSING,
                    start_pos,
                    PROCESS_S,
                    t.location,
                    t.aisle,
                    t.task,
                    t.level,
                    proc_wh,
                    proc_w,
                ),
            ],
            start_pos,
        )

    def return_legs_from(
        self, drone: Drone, pos: Point3D, t: Target, at_s: float = 0.0
    ) -> list[Leg]:
        home = self.bases[drone.id]
        assert home is not None
        c = self.plan.config
        u_h, _ = c.axes(*home[:2])
        u_p, along_p = c.axes(*pos[:2])
        z = pos[2]
        if pos == home:
            return []
        # Handle mid-flight abort while already in bottom or top service strip.
        if t.corridor == "bottom" or along_p >= self.aisle_end - EPS:
            p1 = (*c.axes(u_p, self.bottom_v), z)
            p2 = (*c.axes(u_h, self.bottom_v), z)
            p3 = (*home[:2], z)
            segs = (
                [(pos, p2, 0), (p2, p3, 0), (p3, home, 0)]
                if t.corridor == "bottom"
                else [(pos, p1, 0), (p1, p2, 0), (p2, p3, 0), (p3, home, 0)]
            )
            return self.zoned_legs(drone, segs, State.RETURNING, t)
        if t.corridor == "top" or along_p <= self.aisle_start + EPS:
            transit = self.clear_transit_aisle((u_p + u_h) / 2, at_s)
            if transit is None:
                lane_idx, cz = self.nearest_aisle_index((u_p + u_h) / 2), self.cruise_z
            else:
                lane_idx, cz = transit
            lane_u = self.aisle_centers[lane_idx]
            lane_zone = lane_idx + 1
            p1 = (*c.axes(u_p, self.top_v), cz)
            p2 = (*c.axes(lane_u, self.top_v), cz)
            p3 = (*c.axes(lane_u, SERVICE), cz)
            p4 = (*c.axes(lane_u, self.length - SERVICE), cz)
            p5 = (*c.axes(lane_u, self.bottom_v), cz)
            p6 = (*c.axes(u_h, self.bottom_v), cz)
            p7 = (*home[:2], cz)
            segs = [
                (pos, p1, self.top_zone),
                (p1, p2, self.top_zone),
                (p2, p3, self.top_zone),
                (p3, p4, lane_zone),
                (p4, p5, 0),
                (p5, p6, 0),
                (p6, p7, 0),
                (p7, home, 0),
            ]
            return self.zoned_legs(drone, segs, State.RETURNING, t)

        if not self.obstacles:
            entry = (*c.axes(u_p, self.length - SERVICE), z)
            p1 = (*c.axes(u_p, self.bottom_v), z)
            p2 = (*c.axes(u_h, self.bottom_v), z)
            p3 = (*home[:2], z)
            segs = [
                (pos, entry, t.aisle),
                (entry, p1, 0),
                (p1, p2, 0),
                (p2, p3, 0),
                (p3, home, 0),
            ]
            return self.zoned_legs(drone, segs, State.RETURNING, t)

        # Prefer south exit if clear (or safe overflight above physical obstacle).
        south_exit = self._aisle_exit_segments(t.aisle, pos, True, at_s)
        if south_exit is not None:
            exit_segs, strip_pt = south_exit
            ez = strip_pt[2]
            p2 = (*c.axes(u_h, self.bottom_v), ez)
            p3 = (*home[:2], ez)
            segs = [*exit_segs, (strip_pt, p2, 0), (p2, p3, 0), (p3, home, 0)]
            return self.zoned_legs(drone, segs, State.RETURNING, t)

        # South blocked by no-overflight obstacle -> exit north and transit via a clear aisle.
        north_exit = self._aisle_exit_segments(t.aisle, pos, False, at_s)
        if north_exit is not None:
            exit_segs, top_pt = north_exit
            crossed = self._corridor_cross_segments(top_pt, False, u_h, at_s)
            if crossed is not None:
                cross_segs, bot_pt = crossed
                bz = bot_pt[2]
                p3 = (*home[:2], bz)
                segs = [*exit_segs, *cross_segs, (bot_pt, p3, 0), (p3, home, 0)]
                return self.zoned_legs(drone, segs, State.RETURNING, t)

        # Emergency fallback if operator boxed an airborne drone in from all sides mid-flight.
        entry = (*c.axes(u_p, self.length - SERVICE), max(z, self.cruise_z))
        p0 = (pos[0], pos[1], entry[2])
        p1 = (*c.axes(u_p, self.bottom_v), entry[2])
        p2 = (*c.axes(u_h, self.bottom_v), entry[2])
        p3 = (*home[:2], entry[2])
        segs = [
            (pos, p0, t.aisle),
            (p0, entry, t.aisle),
            (entry, p1, 0),
            (p1, p2, 0),
            (p2, p3, 0),
            (p3, home, 0),
        ]
        return self.zoned_legs(drone, segs, State.RETURNING, t)

    def return_legs(self, drone: Drone, target: Target) -> list[Leg]:
        return self.return_legs_from(drone, target.position, target)

    def between_legs(
        self,
        drone: Drone,
        prev_pos: Point3D,
        prev_t: Target,
        next_t: Target,
        at_s: float = 0.0,
    ) -> tuple[list[Leg], Point3D]:
        c = self.plan.config
        u_a, along_a = c.axes(*prev_pos[:2])
        u_b, along_b = c.axes(*next_t.position[:2])
        z_a, z_b = prev_pos[2], next_t.position[2]

        # Corridor -> Corridor (gates)
        if prev_t.corridor is not None and next_t.corridor is not None:
            if prev_t.corridor == next_t.corridor:
                zone = 0 if prev_t.corridor == "bottom" else self.top_zone
                p1 = (*prev_pos[:2], z_b)
                return self.zoned_legs(
                    drone,
                    [(prev_pos, p1, zone), (p1, next_t.position, zone)],
                    State.NAVIGATING,
                    next_t,
                ), next_t.position
            crossed = self._corridor_cross_segments(
                prev_pos, prev_t.corridor == "bottom", u_b, at_s
            )
            if crossed is None:
                return [], prev_pos
            cross_segs, end_strip = crossed
            z_end = self.top_zone if prev_t.corridor == "bottom" else 0
            segs = [*cross_segs, (end_strip, next_t.position, z_end)]
            return self.zoned_legs(drone, segs, State.NAVIGATING, next_t), next_t.position

        # Same aisle -> Same aisle
        if prev_t.corridor is None and next_t.corridor is None and prev_t.aisle == next_t.aisle:
            target_pos = next_t.position
            if next_t.sweep_end is not None:
                over_patrol = self.safe_aisle_overflight_z(
                    next_t.aisle, self.aisle_start, self.aisle_end, at_s
                )
                if over_patrol is None:
                    return [], prev_pos
                pz = max(z_b, over_patrol)
                _, along_end = c.axes(*next_t.sweep_end[:2])
                chosen = (
                    next_t.sweep_end
                    if abs(along_a - along_end) < abs(along_a - along_b)
                    else next_t.position
                )
                target_pos = (chosen[0], chosen[1], pz)
                z_b = pz
                u_b, along_b = c.axes(*target_pos[:2])
            if not self.obstacles or not self.aisle_segment_blocked(
                prev_t.aisle, along_a, along_b, min(z_a, z_b), at_s
            ):
                if z_a == z_b:
                    segs = [(prev_pos, target_pos, next_t.aisle)]
                else:
                    center = self.aisle_centers[prev_t.aisle - 1]
                    middle = c.axes(center, along_a)
                    p1 = (*middle, z_a)
                    p2 = (*middle, z_b)
                    segs = [
                        (prev_pos, p1, prev_t.aisle),
                        (p1, p2, prev_t.aisle),
                        (p2, target_pos, next_t.aisle),
                    ]
                return self.zoned_legs(drone, segs, State.NAVIGATING, next_t), target_pos

            over_z = self.safe_aisle_overflight_z(prev_t.aisle, along_a, along_b, at_s)
            if over_z is not None:
                fly_z = max(z_a, z_b, over_z)
                center = self.aisle_centers[prev_t.aisle - 1]
                p1 = (*c.axes(center, along_a), z_a)
                p2 = (*c.axes(center, along_a), fly_z)
                p3 = (*c.axes(center, along_b), fly_z)
                p4 = (*c.axes(center, along_b), z_b)
                segs = [
                    (prev_pos, p1, prev_t.aisle),
                    (p1, p2, prev_t.aisle),
                    (p2, p3, prev_t.aisle),
                    (p3, p4, prev_t.aisle),
                    (p4, target_pos, next_t.aisle),
                ]
                return self.zoned_legs(drone, segs, State.NAVIGATING, next_t), target_pos

            # Human or full closure separates prev_pos and next_t inside the same aisle:
            # exit the clear end, transit via a clear aisle, and enter the opposite end.
            for exit_bottom in (True, False):
                ex = self._aisle_exit_segments(prev_t.aisle, prev_pos, exit_bottom, at_s)
                ent = self._aisle_enter_segments(
                    next_t.aisle, u_b, along_b, z_b, not exit_bottom, at_s
                )
                if ex is None or ent is None:
                    continue
                ex_segs, ex_strip = ex
                crossed = self._corridor_cross_segments(ex_strip, exit_bottom, u_b, at_s)
                if crossed is None:
                    continue
                cross_segs, opp_strip = crossed
                opp_zone = self.top_zone if exit_bottom else 0
                segs = [
                    *ex_segs,
                    *cross_segs,
                    (opp_strip, ent[0][0], opp_zone),
                    *ent,
                ]
                return self.zoned_legs(drone, segs, State.NAVIGATING, next_t), target_pos
            return [], prev_pos

        # Aisle -> Corridor (e.g. rack/patrol -> gate)
        if prev_t.corridor is None and next_t.corridor is not None:
            want_bot = next_t.corridor == "bottom"
            if not self.obstacles:
                edge = self.length - SERVICE if want_bot else SERVICE
                strip = self.bottom_v if want_bot else self.top_v
                strip_zone = 0 if want_bot else self.top_zone
                p1 = (*c.axes(u_a, edge), z_a)
                p2 = (*c.axes(u_a, strip), z_a)
                p3 = (*c.axes(u_b, strip), z_a)
                segs = [
                    (prev_pos, p1, prev_t.aisle),
                    (p1, p2, strip_zone),
                    (p2, p3, strip_zone),
                    (p3, next_t.position, strip_zone),
                ]
                return self.zoned_legs(drone, segs, State.NAVIGATING, next_t), next_t.position
            direct_exit = self._aisle_exit_segments(prev_t.aisle, prev_pos, want_bot, at_s)
            if direct_exit is not None:
                ex_segs, strip_pt = direct_exit
                strip_zone = 0 if want_bot else self.top_zone
                p3 = (*c.axes(u_b, self.bottom_v if want_bot else self.top_v), strip_pt[2])
                segs = [*ex_segs, (strip_pt, p3, strip_zone), (p3, next_t.position, strip_zone)]
                return self.zoned_legs(drone, segs, State.NAVIGATING, next_t), next_t.position
            alt_exit = self._aisle_exit_segments(prev_t.aisle, prev_pos, not want_bot, at_s)
            if alt_exit is None:
                return [], prev_pos
            ex_segs, strip_pt = alt_exit
            crossed = self._corridor_cross_segments(strip_pt, not want_bot, u_b, at_s)
            if crossed is None:
                return [], prev_pos
            cross_segs, dst_strip = crossed
            dst_zone = 0 if want_bot else self.top_zone
            segs = [*ex_segs, *cross_segs, (dst_strip, next_t.position, dst_zone)]
            return self.zoned_legs(drone, segs, State.NAVIGATING, next_t), next_t.position

        # Corridor -> Aisle (e.g. gate -> rack/patrol)
        if prev_t.corridor is not None and next_t.corridor is None:
            use_bot = prev_t.corridor == "bottom"
            strip = self.bottom_v if use_bot else self.top_v
            strip_zone = 0 if use_bot else self.top_zone
            target_pos = next_t.position
            if next_t.sweep_end is not None:
                over_patrol = self.safe_aisle_overflight_z(
                    next_t.aisle, self.aisle_start, self.aisle_end, at_s
                )
                if over_patrol is None:
                    return [], prev_pos
                pz = max(z_b, over_patrol)
                chosen = next_t.position if use_bot else next_t.sweep_end
                target_pos = (chosen[0], chosen[1], pz)
                z_b = pz
                u_b, along_b = c.axes(*target_pos[:2])
            if not self.obstacles:
                edge = self.length - SERVICE if use_bot else SERVICE
                p1 = (*c.axes(u_b, strip), z_a)
                p2 = (*c.axes(u_b, strip), z_b)
                p3 = (*c.axes(u_b, edge), z_b)
                segs = [
                    (prev_pos, p1, strip_zone),
                    (p1, p2, strip_zone),
                    (p2, p3, strip_zone),
                    (p3, target_pos, next_t.aisle),
                ]
                return self.zoned_legs(drone, segs, State.NAVIGATING, next_t), target_pos
            direct_enter = self._aisle_enter_segments(
                next_t.aisle, u_b, along_b, z_b, use_bot, at_s
            )
            if direct_enter is not None:
                p1 = (*c.axes(u_b, strip), z_a)
                segs = [
                    (prev_pos, p1, strip_zone),
                    (p1, direct_enter[0][0], strip_zone),
                    *direct_enter,
                ]
                return self.zoned_legs(drone, segs, State.NAVIGATING, next_t), target_pos
            opp_enter = self._aisle_enter_segments(
                next_t.aisle, u_b, along_b, z_b, not use_bot, at_s
            )
            if opp_enter is None:
                return [], prev_pos
            crossed = self._corridor_cross_segments(prev_pos, use_bot, u_b, at_s)
            if crossed is None:
                return [], prev_pos
            cross_segs, opp_strip = crossed
            opp_zone = self.top_zone if use_bot else 0
            segs = [*cross_segs, (opp_strip, opp_enter[0][0], opp_zone), *opp_enter]
            return self.zoned_legs(drone, segs, State.NAVIGATING, next_t), target_pos

        # Aisle -> Different aisle through the closer clear service corridor.
        bot_edge, top_edge = self.length - SERVICE, SERVICE
        if next_t.sweep_end is not None:
            over_patrol = self.safe_aisle_overflight_z(
                next_t.aisle, self.aisle_start, self.aisle_end, at_s
            )
            if over_patrol is None:
                return [], prev_pos
            prefer_bot = (bot_edge - along_a) <= (along_a - top_edge)
            z_b = max(z_b, over_patrol)
        else:
            prefer_bot = (bot_edge - along_a) + (bot_edge - along_b) <= (along_a - top_edge) + (
                along_b - top_edge
            )

        if not self.obstacles:
            target_pos = (
                (next_t.position if prefer_bot else next_t.sweep_end)
                if next_t.sweep_end is not None
                else next_t.position
            )
            assert target_pos is not None
            edge = bot_edge if prefer_bot else top_edge
            strip = self.bottom_v if prefer_bot else self.top_v
            strip_zone = 0 if prefer_bot else self.top_zone
            p1 = (*c.axes(u_a, edge), z_a)
            p2 = (*c.axes(u_a, strip), z_a)
            p3 = (*c.axes(u_b, strip), z_a)
            p4 = (*c.axes(u_b, strip), z_b)
            p5 = (*c.axes(u_b, edge), z_b)
            segs = [
                (prev_pos, p1, prev_t.aisle),
                (p1, p2, strip_zone),
                (p2, p3, strip_zone),
                (p3, p4, strip_zone),
                (p4, p5, strip_zone),
                (p5, target_pos, next_t.aisle),
            ]
            return self.zoned_legs(drone, segs, State.NAVIGATING, next_t), target_pos

        # Try same-side corridor transitions first (bottom-bottom or top-top), then cross-corridor.
        order_sides = (True, False) if prefer_bot else (False, True)
        for side in order_sides:
            ex = self._aisle_exit_segments(prev_t.aisle, prev_pos, side, at_s)
            if ex is None:
                continue
            chosen_target = (
                (next_t.position if side else next_t.sweep_end)
                if next_t.sweep_end is not None
                else next_t.position
            )
            assert chosen_target is not None
            target_pos = (chosen_target[0], chosen_target[1], z_b)
            ub2, ab2 = c.axes(*target_pos[:2])
            ent = self._aisle_enter_segments(next_t.aisle, ub2, ab2, z_b, side, at_s)
            if ent is None:
                continue
            ex_segs, ex_strip = ex
            strip_v = self.bottom_v if side else self.top_v
            strip_zone = 0 if side else self.top_zone
            p_move = (*c.axes(ub2, strip_v), ex_strip[2])
            segs = [
                *ex_segs,
                (ex_strip, p_move, strip_zone),
                (p_move, ent[0][0], strip_zone),
                *ent,
            ]
            return self.zoned_legs(drone, segs, State.NAVIGATING, next_t), target_pos

        for exit_side in order_sides:
            enter_side = not exit_side
            ex = self._aisle_exit_segments(prev_t.aisle, prev_pos, exit_side, at_s)
            if ex is None:
                continue
            chosen_target = (
                (next_t.position if enter_side else next_t.sweep_end)
                if next_t.sweep_end is not None
                else next_t.position
            )
            assert chosen_target is not None
            target_pos = (chosen_target[0], chosen_target[1], z_b)
            ub2, ab2 = c.axes(*target_pos[:2])
            ent = self._aisle_enter_segments(next_t.aisle, ub2, ab2, z_b, enter_side, at_s)
            if ent is None:
                continue
            ex_segs, ex_strip = ex
            crossed = self._corridor_cross_segments(ex_strip, exit_side, ub2, at_s)
            if crossed is None:
                continue
            cross_segs, opp_strip = crossed
            opp_zone = 0 if enter_side else self.top_zone
            segs = [
                *ex_segs,
                *cross_segs,
                (opp_strip, ent[0][0], opp_zone),
                *ent,
            ]
            return self.zoned_legs(drone, segs, State.NAVIGATING, next_t), target_pos
        return [], prev_pos

    def candidates(
        self, t: Target, at_s: float = 0.0, pool: list[Drone] | None = None
    ) -> dict[str, float]:
        """Return the individual round-trip costs. Prefer immediate range over a recharge."""
        c = self.plan.config
        reachable, ready = {}, {}
        drones = self.active if pool is None else pool
        for d in drones:
            if t.task == "rack_inspection" and not self.obstacles:
                v, along = c.axes(*t.position[:2])
                u, base = c.axes(*self.bases[d.id][:2])
                horizontal = abs(u - v) + base - along
                t_h = horizontal / d.profile.speed_m_s
                t_v = t.position[2] / d.profile.climb_m_s
                seconds = 2 * (t_h + t_v) + SCAN_S + PROCESS_S
                pm = d.power_model
                energy_wh = (
                    2 * t_h * pm.cruise_w
                    + t_v * (pm.climb_w + pm.descent_w)
                    + SCAN_S * (pm.hover_w + pm.sensor_extra_w)
                    + PROCESS_S * (pm.hover_w + pm.compute_extra_w)
                ) / 3600.0
            else:
                out_legs, start_pos = self.approach_legs(d, t, at_s)
                if not out_legs:
                    continue
                work, end_pos = self.work_legs(d, t, start_pos)
                back = self.return_legs_from(d, end_pos, t, at_s)
                all_legs = (*out_legs, *work, *back)
                seconds = sum(leg.seconds for leg in all_legs)
                energy_wh = sum(leg.energy_wh for leg in all_legs)
            if energy_wh <= d.available_energy_wh() + 1e-7:
                ready[d.id] = seconds
            if energy_wh <= d.full_usable_energy_wh() + 1e-7:
                reachable[d.id] = seconds
        if not reachable:
            raise StockError("insufficient_range", t.location)
        return ready or reachable

    def assign(
        self,
        locations: list[str],
        include_gates: bool = False,
        include_patrol: bool = False,
        pool: list[Drone] | None = None,
    ) -> dict[str, deque[Target]]:
        drones = self.active if pool is None else pool
        jobs: dict[str, list[Target]] = {d.id: [] for d in self.active}
        if (
            not locations
            or len(set(locations)) != len(locations)
            or any(k not in self.targets for k in locations)
        ):
            raise StockError("targets")
        all_keys = list(locations)
        if include_gates:
            all_keys.extend(self.gate_targets.keys())
        if include_patrol:
            all_keys.extend(self.patrol_targets.keys())

        # Enforce Level 1 picking exclusion policy when disabled (for multi-level warehouses).
        if not self.include_level_1 and self.plan.config.levels > 1:
            kept_keys: list[str] = []
            omitted_now: list[str] = []
            for key in all_keys:
                t = self.all_targets[key]
                if t.task == "rack_inspection" and t.level == 1:
                    omitted_now.append(key)
                    if key not in self.omitted_level_1:
                        self.omitted_level_1.append(key)
                    continue
                kept_keys.append(key)
            all_keys = kept_keys
            if omitted_now:
                self.emit_alert(
                    0.0,
                    "info",
                    "reroute",
                    "level_1_omitted",
                    detail={"count": len(omitted_now)},
                    dedup_key=("level_1_omitted",),
                )

        # Filter permanently blocked targets active from t=0 before assignment.
        # Keep temporary and future-scheduled obstacles in queues so temporal replay stays causal.
        assignable: list[str] = []
        blocked_by_obs: dict[str, list[Target]] = {}
        overflight_aisles: set[tuple[str, int]] = set()
        for key in all_keys:
            t = self.all_targets[key]
            obs = self.blocking_obstacle_for_target(t, 0.0)
            if obs is not None and obs.is_permanent:
                reason = "human_no_overflight" if obs.kind == "human" else "obstacle_blocked"
                self.record_blocked(t, obstacle=obs, reason=reason)
                blocked_by_obs.setdefault(obs.id, []).append(t)
                continue
            if self.obstacles and t.corridor is None:
                c = self.plan.config
                for active_obs in self.active_obstacles(0.0):
                    if (
                        active_obs.aisle == t.aisle
                        and active_obs.is_permanent
                        and not active_obs.forbid_overflight
                    ):
                        if (
                            active_obs.safe_overflight_z(c.level_pitch, c.levels, c.height)
                            is not None
                        ):
                            overflight_aisles.add((active_obs.id, t.aisle))
            assignable.append(key)

        obs_map = {o.id: o for o in self.obstacles}
        for obs_id, blocked_list in blocked_by_obs.items():
            obs = obs_map[obs_id]
            self.emit_alert(
                0.0,
                "critical" if obs.forbid_overflight else "warning",
                "obstacle",
                "human_no_overflight" if obs.kind == "human" else "obstacle_blocked_slots",
                location=f"AISLE-{obs.aisle:02d}",
                detail={
                    "obstacle_id": obs.id,
                    "kind": obs.kind,
                    "aisle": obs.aisle,
                    "section": obs.section,
                    "blocked_levels": list(obs.blocked_levels),
                    "count": len(blocked_list),
                },
                dedup_key=("perm_block", obs.id),
            )
        for obs_id, aisle_num in sorted(overflight_aisles):
            obs = obs_map[obs_id]
            free_levels = [
                lvl
                for lvl in range(1, self.plan.config.levels + 1)
                if lvl not in obs.blocked_levels
            ]
            if free_levels:
                self.emit_alert(
                    0.0,
                    "info",
                    "reroute",
                    "overflight_levels_clear",
                    location=f"AISLE-{aisle_num:02d}",
                    detail={
                        "obstacle_id": obs.id,
                        "kind": obs.kind,
                        "aisle": aisle_num,
                        "blocked_levels": list(obs.blocked_levels),
                        "free_levels": free_levels,
                    },
                    dedup_key=("overflight_clear", obs.id, aisle_num),
                )

        if not assignable or not drones:
            return {d.id: deque() for d in self.active}

        choices: dict[str, dict[str, float]] = {}
        feasible_keys: list[str] = []
        for k in assignable:
            try:
                choices[k] = self.candidates(self.all_targets[k], 0.0, drones)
                feasible_keys.append(k)
            except StockError:
                if not self.obstacles:
                    raise
                self.record_blocked(self.all_targets[k], reason="detour_out_of_range")
                self.emit_alert(
                    0.0,
                    "warning",
                    "obstacle",
                    "detour_out_of_range",
                    location=k,
                    detail={"aisle": self.all_targets[k].aisle},
                    dedup_key=("detour_oor", k),
                )

        if not feasible_keys:
            return {d.id: deque() for d in self.active}

        eligible = set().union(*(choices[k] for k in feasible_keys))
        share, extras = divmod(len(feasible_keys), len(eligible))
        # Place constrained targets first, then keep contiguous runs up to the fair share.
        order = sorted(feasible_keys, key=lambda k: (len(choices[k]), self.all_targets[k].order))
        owner = None
        for key in order:
            t = self.all_targets[key]
            options = choices[key]
            limit = share + (extras > 0)
            if (
                owner not in options
                or len(jobs[owner]) >= limit
                or jobs[owner][-1].aisle != t.aisle
                or jobs[owner][-1].task != t.task
            ):
                owner = min(options, key=lambda i: (len(jobs[i]), self.visits[i], options[i], i))
            if len(jobs[owner]) == share and extras:
                extras -= 1
            jobs[owner].append(t)
        return {key: deque(sorted(tasks, key=lambda t: t.order)) for key, tasks in jobs.items()}

    def sortie(self, drone: Drone, pending: deque[Target], at_s: float = 0.0):
        legs: list[Leg] = []
        previous: Target | None = None
        prev_pos: Point3D | None = None
        energy_used = 0.0
        back: list[Leg] = []
        available_wh = drone.available_energy_wh()
        planned_targets: list[Target] = []
        for t in pending:
            if previous is None:
                approach, start_pos = self.approach_legs(drone, t, at_s)
            else:
                assert prev_pos is not None
                approach, start_pos = self.between_legs(drone, prev_pos, previous, t, at_s)
            if not approach:
                if previous is None:
                    return [], 0.0, []
                break
            work, end_pos = self.work_legs(drone, t, start_pos)
            home = self.return_legs_from(drone, end_pos, t, at_s)
            cost_wh = sum(leg.energy_wh for leg in approach) + sum(leg.energy_wh for leg in work)
            home_wh = sum(leg.energy_wh for leg in home)
            if energy_used + cost_wh + home_wh > available_wh + 1e-7:
                break
            legs.extend(approach)
            legs.extend(work)
            energy_used += cost_wh
            previous = t
            prev_pos = end_pos
            back = home
            planned_targets.append(t)
        if not legs:
            return [], 0.0, []
        full_legs = legs + back
        start = self.reservations.book(self.clock.now, drone.id, leg_spans(full_legs))
        return full_legs, start, planned_targets

    def emit(
        self,
        d: Drone,
        state: State,
        location: str = "",
        task: TaskType = "rack_inspection",
        target_level: int | None = None,
        power_w: float | None = None,
    ):
        before = d.state
        before_pct = d.frames[-1].pct if d.frames else d.initial_pct
        level = target_level if location and state != State.RETURNING else None
        d.change(self.clock.now, state, location, state.lower(), level, power_w)
        frame = d.frames[-1]
        self.events.append(
            dict(
                seq=len(self.events) + 1,
                drone=d.id,
                at_s=frame.at_s,
                state=state,
                before=before,
                before_pct=before_pct,
                pct=frame.pct,
                position=frame.position,
                location=location,
                task=task,
                target_level=level,
                power_w=frame.power_w,
                voltage_v=frame.voltage_v,
                current_a=frame.current_a,
                temp_c=frame.temp_c,
                soh_pct=round(d.power_model.soh_pct, 2),
                autonomy_s=frame.autonomy_s,
            )
        )

    def _wake_drone(self, drone_id: str):
        ev = self.wakeups.get(drone_id)
        if ev is not None and not ev.triggered:
            ev.succeed()

    def _wake_all_standby(self):
        for drone_id in list(self.wakeups):
            self._wake_drone(drone_id)

    def _has_pending_rth_elsewhere(self, drone_id: str) -> bool:
        for other in self.active:
            if (
                other.id == drone_id
                or other.id in self.rth_grounded
                or other.id in self._done_drones
            ):
                continue
            if other.id in self.rth_at:
                return True
        return False

    def _drain_inbox(self, d: Drone):
        incoming = self.inbox[d.id]
        if not incoming:
            return
        combined = list(self.queues[d.id]) + incoming
        incoming.clear()
        combined.sort(key=lambda t: t.order)
        self.queues[d.id] = deque(combined)

    def _release_deferred(self, d: Drone):
        now = self.clock.now
        still_waiting: list[tuple[float, Target, str]] = []
        released: list[Target] = []
        cleared_obs: set[str] = set()
        for release_at, target, obs_id in self.deferred[d.id]:
            if now >= release_at - EPS:
                released.append(target)
                cleared_obs.add(obs_id)
            else:
                still_waiting.append((release_at, target, obs_id))
        self.deferred[d.id] = still_waiting
        if released:
            merged = list(self.queues[d.id]) + released
            merged.sort(key=lambda t: t.order)
            self.queues[d.id] = deque(merged)
            obs_map = {o.id: o for o in self.obstacles}
            for obs_id in sorted(cleared_obs):
                obs = obs_map.get(obs_id)
                self.emit_alert(
                    now,
                    "info",
                    "cleared",
                    "obstacle_cleared",
                    drone=d.id,
                    location=f"AISLE-{obs.aisle:02d}" if obs else "",
                    detail={
                        "obstacle_id": obs_id,
                        "aisle": obs.aisle if obs else None,
                        "kind": obs.kind if obs else None,
                        "released": len(released),
                    },
                    dedup_key=("cleared", obs_id, d.id),
                )

    def _filter_pending(self, d: Drone):
        if not self.obstacles or not self.queues[d.id]:
            return
        now = self.clock.now
        ready: list[Target] = []
        deferred_by_obs: dict[str, list[Target]] = {}
        blocked_by_obs: dict[str, list[Target]] = {}
        obs_map = {o.id: o for o in self.obstacles}

        for target in self.queues[d.id]:
            obs = self.blocking_obstacle_for_target(target, now)
            if obs is None:
                ready.append(target)
                continue
            if obs.end_s is not None:
                self.deferred[d.id].append((obs.end_s, target, obs.id))
                if target.location not in self._deferred_seen:
                    self._deferred_seen.add(target.location)
                    self.deferred_count += 1
                deferred_by_obs.setdefault(obs.id, []).append(target)
            else:
                reason = "human_no_overflight" if obs.kind == "human" else "obstacle_blocked"
                self.record_blocked(target, obstacle=obs, reason=reason)
                blocked_by_obs.setdefault(obs.id, []).append(target)

        self.queues[d.id] = deque(ready)
        for obs_id, items in deferred_by_obs.items():
            obs = obs_map[obs_id]
            self.emit_alert(
                now,
                "warning",
                "deferred",
                "targets_deferred",
                drone=d.id,
                location=f"AISLE-{obs.aisle:02d}",
                detail={
                    "obstacle_id": obs.id,
                    "kind": obs.kind,
                    "aisle": obs.aisle,
                    "count": len(items),
                    "until_s": obs.end_s,
                },
                dedup_key=("deferred", obs.id, d.id),
            )
        for obs_id, items in blocked_by_obs.items():
            obs = obs_map[obs_id]
            self.emit_alert(
                now,
                "critical" if obs.forbid_overflight else "warning",
                "obstacle",
                "human_no_overflight" if obs.kind == "human" else "obstacle_blocked_slots",
                drone=d.id,
                location=f"AISLE-{obs.aisle:02d}",
                detail={
                    "obstacle_id": obs.id,
                    "kind": obs.kind,
                    "aisle": obs.aisle,
                    "section": obs.section,
                    "blocked_levels": list(obs.blocked_levels),
                    "count": len(items),
                },
                dedup_key=("live_block", obs.id, d.id),
            )

    def _reassign_from(self, d: Drone) -> tuple[int, int]:
        """Reassign all unfinished targets from a grounded drone to remaining active drones."""
        self._drain_inbox(d)
        remaining = list(self.queues[d.id]) + [t for _, t, _ in self.deferred[d.id]]
        self.queues[d.id].clear()
        self.deferred[d.id].clear()
        if not remaining:
            return 0, 0
        now = self.clock.now
        peers = [o for o in self.active if o.id != d.id and o.id not in self.rth_grounded]
        reassigned = 0
        unassigned = 0
        touched: set[str] = set()
        for target in remaining:
            if not peers:
                self.record_blocked(target, reason="rth_unassigned")
                unassigned += 1
                continue
            try:
                options = self.candidates(target, now, peers)
            except StockError:
                self.record_blocked(target, reason="rth_unassigned")
                unassigned += 1
                continue
            best = min(
                options,
                key=lambda oid: (
                    len(self.queues[oid]) + len(self.inbox[oid]) + len(self.deferred[oid]),
                    self.visits[oid],
                    options[oid],
                    oid,
                ),
            )
            self.inbox[best].append(target)
            touched.add(best)
            reassigned += 1
        for oid in touched:
            self._wake_drone(oid)
        return reassigned, unassigned

    def _finalize_rth(self, d: Drone, at_s: float):
        if d.id in self.rth_grounded:
            return
        self.rth_grounded.add(d.id)
        reassigned, unassigned = self._reassign_from(d)
        self.rth_events.append(
            {
                "drone": d.id,
                "at_s": round(at_s, 6),
                "reassigned": reassigned,
                "unassigned": unassigned,
            }
        )
        self.emit_alert(
            at_s,
            "critical" if unassigned else "warning",
            "rth",
            "rth_no_backup" if unassigned else "rth_reassigned",
            drone=d.id,
            detail={"reassigned": reassigned, "unassigned": unassigned},
        )
        self._done_drones.add(d.id)
        self._wake_all_standby()

    def _fly_abort_return(self, d: Drone, cur_target: Target, on_booked=None):
        """Safely return an airborne drone to its charging base with conflict-free reservations."""
        now = self.clock.now
        assert d.position is not None
        self.reservations.cancel_after(d.id, now)
        back_legs = self.return_legs_from(d, d.position, cur_target, now)
        if not back_legs:
            if on_booked is not None:
                on_booked()
            if d.state != State.IDLE:
                self.emit(d, State.IDLE, power_w=0.0)
            return
        spans = leg_spans(back_legs)
        back_start = self.reservations.book(now, d.id, spans)
        wait_s = back_start - now
        if wait_s > EPS:
            hover_wh, _, _ = d.power_model.leg_energy(d.position, d.position, wait_s, "hover")
            return_wh = sum(leg.energy_wh for leg in back_legs)
            if hover_wh + return_wh <= d.battery.remaining_wh - 1e-6:
                if on_booked is not None:
                    on_booked()
                self.emit(
                    d,
                    State.WAITING,
                    cur_target.location,
                    cur_target.task,
                    cur_target.level,
                    d.power_model.hover_w,
                )
                yield self.clock.timeout(wait_s)
                d.fly(d.position, wait_s, "hover")
            else:
                self.reservations.cancel_after(d.id, now)
                self.reservations.record_immediate(now, d.id, spans)
                if on_booked is not None:
                    on_booked()
        elif on_booked is not None:
            on_booked()
        for leg in back_legs:
            self.emit(d, leg.state, leg.location, leg.task, leg.target_level, leg.power_w)
            yield self.clock.timeout(leg.seconds)
            d.fly(leg.end, leg.seconds, leg.state.lower())
        d.landings += 1
        self.emit(d, State.IDLE, power_w=0.0)

    def _leg_live_obstacle_split(
        self, start_pos: Point3D, leg: Leg, t0: float, t1: float
    ) -> tuple[float | None, Obstacle3D | None]:
        """Check whether an obstacle active at t0 or starting inside (t0, t1) blocks this aisle leg."""
        if not self.obstacles or leg.zone <= 0 or leg.zone > len(self.plan.aisles):
            return None, None
        c = self.plan.config
        _, along_a = c.axes(*start_pos[:2])
        _, along_b = c.axes(*leg.end[:2])
        min_z = min(start_pos[2], leg.end[2])
        earliest_hit: tuple[float, Obstacle3D] | None = None
        for obs in self.obstacles:
            if obs.aisle != leg.zone:
                continue
            if not obs.is_active_during(t0, t1):
                continue
            if not obs.overlaps_along(along_a, along_b, self.aisle_start, self.aisle_end):
                continue
            if not obs.blocks_altitude(min_z, c.level_pitch, c.height):
                continue
            hit_t = max(t0, obs.start_s)
            if earliest_hit is None or hit_t < earliest_hit[0]:
                earliest_hit = (hit_t, obs)
        if earliest_hit is None:
            return None, None
        return earliest_hit

    def charge(self, d: Drone, target: Target):
        arrival = self.clock.now
        self.emit(d, State.QUEUED, target.location, target.task, target.level, 0.0)
        assert d.station is not None
        rth_time = self.rth_at.get(d.id)
        with self.ports[d.station.id].request() as port:
            if rth_time is not None:
                rem = max(0.0, rth_time - self.clock.now)
                res = yield port | self.clock.timeout(rem)
                if port not in res:
                    d.wait_s += self.clock.now - arrival
                    d.cool_on_ground(self.clock.now - arrival)
                    self.emit(d, State.IDLE, power_w=0.0)
                    return True
            else:
                yield port
            wait = self.clock.now - arrival
            d.wait_s += wait
            d.cool_on_ground(wait)
            seconds = d.charge_duration_s()
            charge_w = (
                (d.battery.capacity_wh - d.battery.remaining_wh) * 3600.0 / seconds
                if seconds > 0
                else 0.0
            )
            self.emit(d, State.CHARGING, target.location, target.task, target.level, charge_w)
            if rth_time is not None and self.clock.now + seconds > rth_time + EPS:
                part = max(0.0, rth_time - self.clock.now)
                if part > 0:
                    d.charge_s += part
                    yield self.clock.timeout(part)
                    d.apply_charge_thermal(part)
                    added = min(
                        d.battery.capacity_wh - d.battery.remaining_wh,
                        charge_w * part / 3600.0,
                    )
                    d.battery.remaining_wh += added
                    d.battery.charged_wh += added
                self.emit(d, State.IDLE, power_w=0.0)
                return True
            d.charge_s += seconds
            yield self.clock.timeout(seconds)
            d.apply_charge_thermal(seconds)
            d.battery.recharge()
        return False

    def fly_jobs(self, d: Drone):
        assigned_emitted = False
        while True:
            self._drain_inbox(d)
            rth_time = self.rth_at.get(d.id)
            if rth_time is not None and self.clock.now >= rth_time - EPS:
                self._finalize_rth(d, self.clock.now)
                return

            self._release_deferred(d)
            self._filter_pending(d)

            pending = self.queues[d.id]
            if pending:
                if not assigned_emitted:
                    self.emit(
                        d,
                        State.ASSIGNED,
                        pending[0].location,
                        pending[0].task,
                        pending[0].level,
                        0.0,
                    )
                    assigned_emitted = True

                legs, start, planned = self.sortie(d, pending, self.clock.now)
                if not legs:
                    if d.battery.percent >= 100 - 1e-9:
                        if not self.obstacles:
                            raise StockError("insufficient_range", pending[0].location)
                        dropped = pending.popleft()
                        self.record_blocked(dropped, reason="detour_out_of_range")
                        continue
                    interrupted = yield from self.charge(d, pending[0])
                    if interrupted:
                        self._finalize_rth(d, self.clock.now)
                        return
                    continue

                delay = start - self.clock.now
                if delay > 0:
                    self.emit(
                        d,
                        State.WAITING,
                        pending[0].location,
                        pending[0].task,
                        pending[0].level,
                        0.0,
                    )
                    if rth_time is not None and self.clock.now + delay > rth_time + EPS:
                        part = max(0.0, rth_time - self.clock.now)
                        d.wait_s += part
                        d.cool_on_ground(part)
                        if part > 0:
                            yield self.clock.timeout(part)
                        self.reservations.cancel_after(d.id, self.clock.now)
                        self.emit(d, State.IDLE, power_w=0.0)
                        self._finalize_rth(d, self.clock.now)
                        return
                    d.wait_s += delay
                    d.cool_on_ground(delay)
                    yield self.clock.timeout(delay)

                d.takeoffs += 1
                aborted = False
                rth_aborted = False
                last_target = planned[0]
                planned_by_loc = {t.location: t for t in planned}

                for leg in legs:
                    now = self.clock.now
                    if leg.location in planned_by_loc:
                        last_target = planned_by_loc[leg.location]
                    t0 = now
                    t1 = now + leg.seconds
                    activity = (
                        "verifying"
                        if leg.state == State.SCANNING and leg.task == "gate_verification"
                        else "patrolling"
                        if leg.state == State.SCANNING and leg.task == "aisle_patrol"
                        else leg.state.lower()
                    )

                    # 1. Check RTH trigger before or during this leg.
                    if rth_time is not None and leg.state == State.RETURNING:
                        if now >= rth_time - EPS and d.id not in self.rth_grounded:
                            self._finalize_rth(d, now)
                    elif rth_time is not None and leg.state != State.RETURNING:
                        if now >= rth_time - EPS:
                            rth_aborted = True
                            break
                        if leg.state == State.NAVIGATING and t0 < rth_time < t1 - EPS:
                            part = rth_time - t0
                            frac = part / leg.seconds
                            assert d.position is not None
                            mid: Point3D = (
                                d.position[0] + (leg.end[0] - d.position[0]) * frac,
                                d.position[1] + (leg.end[1] - d.position[1]) * frac,
                                d.position[2] + (leg.end[2] - d.position[2]) * frac,
                            )
                            self.emit(
                                d, leg.state, leg.location, leg.task, leg.target_level, leg.power_w
                            )
                            yield self.clock.timeout(part)
                            d.fly(mid, part, activity)
                            rth_aborted = True
                            break
                        if leg.state == State.SCANNING and t0 < rth_time < t1 - EPS:
                            part = rth_time - t0
                            assert d.position is not None
                            self.emit(
                                d, leg.state, leg.location, leg.task, leg.target_level, leg.power_w
                            )
                            yield self.clock.timeout(part)
                            d.fly(d.position, part, activity)
                            rth_aborted = True
                            break

                    # 2. Check live-injected obstacle activating before or during this leg.
                    if self.obstacles and leg.state != State.RETURNING:
                        assert d.position is not None
                        hit_t, hit_obs = self._leg_live_obstacle_split(d.position, leg, t0, t1)
                        if hit_t is not None and hit_obs is not None:
                            if hit_t > t0 + EPS and leg.state in (State.NAVIGATING, State.SCANNING):
                                part = hit_t - t0
                                frac = part / leg.seconds
                                mid_pos: Point3D = (
                                    (
                                        d.position[0] + (leg.end[0] - d.position[0]) * frac,
                                        d.position[1] + (leg.end[1] - d.position[1]) * frac,
                                        d.position[2] + (leg.end[2] - d.position[2]) * frac,
                                    )
                                    if leg.state == State.NAVIGATING
                                    else d.position
                                )
                                self.emit(
                                    d,
                                    leg.state,
                                    leg.location,
                                    leg.task,
                                    leg.target_level,
                                    leg.power_w,
                                )
                                yield self.clock.timeout(part)
                                d.fly(mid_pos, part, activity)
                            self.emit_alert(
                                self.clock.now,
                                "critical" if hit_obs.forbid_overflight else "warning",
                                "reroute",
                                "live_obstacle_reroute",
                                drone=d.id,
                                location=leg.location,
                                detail={
                                    "obstacle_id": hit_obs.id,
                                    "kind": hit_obs.kind,
                                    "aisle": hit_obs.aisle,
                                },
                                dedup_key=(
                                    "live_reroute",
                                    hit_obs.id,
                                    d.id,
                                    round(self.clock.now, 1),
                                ),
                            )
                            aborted = True
                            break

                    self.emit(d, leg.state, leg.location, leg.task, leg.target_level, leg.power_w)
                    yield self.clock.timeout(leg.seconds)
                    d.fly(leg.end, leg.seconds, activity)
                    if leg.state == State.PROCESSING:
                        # Remove the exact processed target from pending safely.
                        for idx, item in enumerate(pending):
                            if item.location == leg.location:
                                del pending[idx]
                                break
                        self.visits[d.id] += 1
                        d.captures += 1

                if rth_aborted:
                    trigger_at = (
                        min(self.clock.now, rth_time) if rth_time is not None else self.clock.now
                    )
                    yield from self._fly_abort_return(
                        d,
                        last_target,
                        on_booked=lambda ts=trigger_at: self._finalize_rth(d, ts),
                    )
                    return
                if aborted:
                    yield from self._fly_abort_return(d, last_target)
                    continue

                d.landings += 1
                self.emit(d, State.IDLE, power_w=0.0)
                if rth_time is not None and self.clock.now >= rth_time - EPS:
                    self._finalize_rth(d, self.clock.now)
                    return
                continue

            # No immediately ready targets; check temporarily deferred targets.
            if self.deferred[d.id]:
                earliest = min(rel for rel, _, _ in self.deferred[d.id])
                wait_s = max(0.0, earliest - self.clock.now)
                if rth_time is not None and self.clock.now + wait_s > rth_time + EPS:
                    wait_s = max(0.0, rth_time - self.clock.now)
                if wait_s > EPS:
                    next_target = self.deferred[d.id][0][1]
                    self.emit(
                        d,
                        State.WAITING,
                        next_target.location,
                        next_target.task,
                        next_target.level,
                        0.0,
                    )
                    ev = self.clock.event()
                    self.wakeups[d.id] = ev
                    start_wait = self.clock.now
                    yield ev | self.clock.timeout(wait_s)
                    waited = self.clock.now - start_wait
                    d.wait_s += waited
                    d.cool_on_ground(waited)
                    self.wakeups.pop(d.id, None)
                continue

            # Both pending and deferred are empty. Wait only if another active drone has a pending RTH.
            if self._has_pending_rth_elsewhere(d.id):
                ev = self.clock.event()
                self.wakeups[d.id] = ev
                if rth_time is not None:
                    rem = max(0.0, rth_time - self.clock.now)
                    yield ev | self.clock.timeout(rem)
                else:
                    yield ev
                self.wakeups.pop(d.id, None)
                continue

            self._done_drones.add(d.id)
            self._wake_all_standby()
            return

    def run(
        self,
        locations: list[str],
        include_gates: bool = False,
        include_patrol: bool = False,
        obstacles: list[Obstacle3D] | tuple[Obstacle3D, ...] = (),
        interventions: list[Intervention] | tuple[Intervention, ...] = (),
        include_level_1: bool = True,
    ):
        self.include_level_1 = include_level_1 or self.plan.config.levels <= 1
        self.obstacles = list(obstacles)
        self.interventions = list(interventions)
        self.rth_at = {}
        active_ids = {d.id for d in self.active}
        for cmd in self.interventions:
            if cmd.drone not in active_ids:
                raise StockError("intervention", cmd.drone)
            if cmd.action == "rth":
                prev = self.rth_at.get(cmd.drone)
                if prev is None or cmd.at_s < prev:
                    self.rth_at[cmd.drone] = cmd.at_s

        available_pool = [d for d in self.active if d.id not in self.rth_grounded]
        jobs = self.assign(
            locations,
            include_gates=include_gates,
            include_patrol=include_patrol,
            pool=available_pool,
        )
        self._done_drones = set(self.rth_grounded)
        for d in self.active:
            if d.id in self.rth_grounded:
                continue
            self.queues[d.id] = jobs[d.id]
            self.inbox[d.id] = []
            self.deferred[d.id] = []
        for d in self.active:
            if d.id in self.rth_grounded:
                continue
            self.clock.process(self.fly_jobs(d))
        self.clock.run()
        if not self.events:
            self.emit(self.active[0], State.IDLE, power_w=0.0)
        return self.events
