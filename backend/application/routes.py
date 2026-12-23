"""Aisle-constrained mission routing with multi-aisle sorties and zone tasks."""

from collections import Counter, deque
from dataclasses import dataclass
from typing import Literal

from backend.application.fleet import STRIP_OFFSET, DroneSetup, Fleet
from backend.application.planner import SERVICE
from backend.domain.fleet import Drone, Point3D, State, TaskType
from backend.domain.inventory import StockError
from backend.domain.warehouse import Warehouse

SCAN_S = 2.0
PROCESS_S = 1.0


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
        self.bases = {d.id: d.position for d in self.active}
        self.visits = Counter()
        self.targets: dict[str, Target] = {}
        self.gate_targets: dict[str, Target] = {}
        self.patrol_targets: dict[str, Target] = {}
        c = plan.config
        _, self.length = c.axes(c.width, c.depth)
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

    def nearest_aisle_index(self, target_u: float) -> int:
        return min(
            range(len(self.aisle_centers)),
            key=lambda idx: abs(self.aisle_centers[idx] - target_u),
        )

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

    def approach_legs(self, drone: Drone, t: Target) -> tuple[list[Leg], Point3D]:
        home = self.bases[drone.id]
        assert home is not None
        c = self.plan.config
        u_h, _ = c.axes(*home[:2])
        u_t, _ = c.axes(*t.position[:2])
        z = t.position[2]
        if t.corridor == "bottom":
            p1 = (*home[:2], z)
            p2 = (*c.axes(u_h, self.bottom_v), z)
            segs = [(home, p1, 0), (p1, p2, 0), (p2, t.position, 0)]
            return self.zoned_legs(drone, segs, State.NAVIGATING, t), t.position
        if t.corridor == "top":
            lane_idx = self.nearest_aisle_index((u_h + u_t) / 2)
            lane_u = self.aisle_centers[lane_idx]
            lane_zone = lane_idx + 1
            cz = self.cruise_z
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

    def work_legs(self, drone: Drone, t: Target, start_pos: Point3D) -> tuple[list[Leg], Point3D]:
        if t.task == "aisle_patrol" and t.sweep_end is not None:
            far_end = t.sweep_end if start_pos == t.position else t.position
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

    def return_legs_from(self, drone: Drone, pos: Point3D, t: Target) -> list[Leg]:
        home = self.bases[drone.id]
        assert home is not None
        c = self.plan.config
        u_h, _ = c.axes(*home[:2])
        u_p, _ = c.axes(*pos[:2])
        z = pos[2]
        if t.corridor == "bottom":
            p1 = (*c.axes(u_h, self.bottom_v), z)
            p2 = (*home[:2], z)
            segs = [(pos, p1, 0), (p1, p2, 0), (p2, home, 0)]
            return self.zoned_legs(drone, segs, State.RETURNING, t)
        if t.corridor == "top":
            lane_idx = self.nearest_aisle_index((u_p + u_h) / 2)
            lane_u = self.aisle_centers[lane_idx]
            lane_zone = lane_idx + 1
            cz = self.cruise_z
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

    def return_legs(self, drone: Drone, target: Target) -> list[Leg]:
        return self.return_legs_from(drone, target.position, target)

    def between_legs(
        self, drone: Drone, prev_pos: Point3D, prev_t: Target, next_t: Target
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
            lane_idx = self.nearest_aisle_index((u_a + u_b) / 2)
            lane_u = self.aisle_centers[lane_idx]
            lane_zone = lane_idx + 1
            cz = self.cruise_z
            from_bot = prev_t.corridor == "bottom"
            v_a = self.bottom_v if from_bot else self.top_v
            v_b = self.top_v if from_bot else self.bottom_v
            edge_a = self.length - SERVICE if from_bot else SERVICE
            edge_b = SERVICE if from_bot else self.length - SERVICE
            z_start = 0 if from_bot else self.top_zone
            z_end = self.top_zone if from_bot else 0
            p1 = (*c.axes(u_a, v_a), cz)
            p2 = (*c.axes(lane_u, v_a), cz)
            p3 = (*c.axes(lane_u, edge_a), cz)
            p4 = (*c.axes(lane_u, edge_b), cz)
            p5 = (*c.axes(lane_u, v_b), cz)
            p6 = (*c.axes(u_b, v_b), cz)
            segs = [
                (prev_pos, p1, z_start),
                (p1, p2, z_start),
                (p2, p3, z_start),
                (p3, p4, lane_zone),
                (p4, p5, z_end),
                (p5, p6, z_end),
                (p6, next_t.position, z_end),
            ]
            return self.zoned_legs(drone, segs, State.NAVIGATING, next_t), next_t.position

        # Same aisle -> Same aisle
        if prev_t.corridor is None and next_t.corridor is None and prev_t.aisle == next_t.aisle:
            target_pos = next_t.position
            if next_t.sweep_end is not None:
                _, along_end = c.axes(*next_t.sweep_end[:2])
                if abs(along_a - along_end) < abs(along_a - along_b):
                    target_pos = next_t.sweep_end
            if z_a == z_b:
                segs = [(prev_pos, target_pos, next_t.aisle)]
            else:
                # Pull away from the rack to change height, then approach the next face.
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

        # Aisle -> Corridor (e.g. rack/patrol -> gate)
        if prev_t.corridor is None and next_t.corridor is not None:
            use_bot = next_t.corridor == "bottom"
            edge = self.length - SERVICE if use_bot else SERVICE
            strip = self.bottom_v if use_bot else self.top_v
            strip_zone = 0 if use_bot else self.top_zone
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

        # Corridor -> Aisle (e.g. gate -> rack/patrol)
        if prev_t.corridor is not None and next_t.corridor is None:
            use_bot = prev_t.corridor == "bottom"
            edge = self.length - SERVICE if use_bot else SERVICE
            strip = self.bottom_v if use_bot else self.top_v
            strip_zone = 0 if use_bot else self.top_zone
            target_pos = next_t.position
            if next_t.sweep_end is not None and not use_bot:
                target_pos = next_t.sweep_end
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

        # Aisle -> Different aisle through the closer clear service corridor.
        bot_edge, top_edge = self.length - SERVICE, SERVICE
        if next_t.sweep_end is not None:
            use_bot = (bot_edge - along_a) <= (along_a - top_edge)
            target_pos = next_t.position if use_bot else next_t.sweep_end
        else:
            use_bot = (bot_edge - along_a) + (bot_edge - along_b) <= (along_a - top_edge) + (
                along_b - top_edge
            )
            target_pos = next_t.position
        edge = bot_edge if use_bot else top_edge
        strip = self.bottom_v if use_bot else self.top_v
        strip_zone = 0 if use_bot else self.top_zone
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

    def candidates(self, t: Target) -> dict[str, float]:
        """Return the individual round-trip costs. Prefer immediate range over a recharge."""
        c = self.plan.config
        reachable, ready = {}, {}
        for d in self.active:
            if t.task == "rack_inspection":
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
                out_legs, start_pos = self.approach_legs(d, t)
                work, end_pos = self.work_legs(d, t, start_pos)
                back = self.return_legs_from(d, end_pos, t)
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
    ) -> dict[str, deque[Target]]:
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
        choices = {k: self.candidates(self.all_targets[k]) for k in all_keys}
        eligible = set().union(*choices.values())
        share, extras = divmod(len(all_keys), len(eligible))
        # Place constrained targets first, then keep contiguous runs up to the fair share.
        order = sorted(all_keys, key=lambda k: (len(choices[k]), self.all_targets[k].order))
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

    def sortie(self, drone: Drone, pending: deque[Target]):
        legs: list[Leg] = []
        previous: Target | None = None
        prev_pos: Point3D | None = None
        energy_used = 0.0
        back: list[Leg] = []
        available_wh = drone.available_energy_wh()
        for t in pending:
            if previous is None:
                approach, start_pos = self.approach_legs(drone, t)
            else:
                assert prev_pos is not None
                approach, start_pos = self.between_legs(drone, prev_pos, previous, t)
            work, end_pos = self.work_legs(drone, t, start_pos)
            home = self.return_legs_from(drone, end_pos, t)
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
        if not legs:
            return [], 0.0
        full_legs = legs + back
        start = self.reservations.book(self.clock.now, drone.id, leg_spans(full_legs))
        return full_legs, start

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

    def charge(self, d: Drone, target: Target):
        arrival = self.clock.now
        self.emit(d, State.QUEUED, target.location, target.task, target.level, 0.0)
        assert d.station is not None
        with self.ports[d.station.id].request() as port:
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
            d.charge_s += seconds
            yield self.clock.timeout(seconds)
            d.apply_charge_thermal(seconds)
            d.battery.recharge()

    def fly_jobs(self, d: Drone, pending: deque[Target]):
        if not pending:
            return
        self.emit(d, State.ASSIGNED, pending[0].location, pending[0].task, pending[0].level, 0.0)
        while pending:
            legs, start = self.sortie(d, pending)
            if not legs:
                if d.battery.percent >= 100 - 1e-9:
                    raise StockError("insufficient_range", pending[0].location)
                yield from self.charge(d, pending[0])
                continue
            delay = start - self.clock.now
            if delay > 0:
                self.emit(
                    d, State.WAITING, pending[0].location, pending[0].task, pending[0].level, 0.0
                )
                d.wait_s += delay
                d.cool_on_ground(delay)
                yield self.clock.timeout(delay)
            d.takeoffs += 1
            for leg in legs:
                activity = (
                    "verifying"
                    if leg.state == State.SCANNING and leg.task == "gate_verification"
                    else "patrolling"
                    if leg.state == State.SCANNING and leg.task == "aisle_patrol"
                    else leg.state.lower()
                )
                self.emit(d, leg.state, leg.location, leg.task, leg.target_level, leg.power_w)
                yield self.clock.timeout(leg.seconds)
                d.fly(leg.end, leg.seconds, activity)
                if leg.state == State.PROCESSING:
                    pending.popleft()
                    self.visits[d.id] += 1
                    d.captures += 1
            d.landings += 1
            self.emit(d, State.IDLE, power_w=0.0)

    def run(
        self,
        locations: list[str],
        include_gates: bool = False,
        include_patrol: bool = False,
    ):
        jobs = self.assign(locations, include_gates=include_gates, include_patrol=include_patrol)
        for d in self.active:
            self.clock.process(self.fly_jobs(d, jobs[d.id]))
        self.clock.run()
        return self.events
