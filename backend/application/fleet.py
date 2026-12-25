"""One reproducible task-driven energy cycle per enabled drone. No overlap or redundant passes."""

from dataclasses import asdict, dataclass, field
from itertools import pairwise
from typing import Literal

import simpy

from backend.application.planner import SERVICE
from backend.domain.fleet import Drone, FlightProfile, Point3D, State, TaskType
from backend.domain.hardware import HardwareUsage
from backend.domain.warehouse import Warehouse

STRIP_OFFSET = 0.4


@dataclass(frozen=True, slots=True)
class DroneSetup:
    model_id: str
    profile: FlightProfile
    initial_pct: float = 100
    enabled: bool = True
    task: TaskType = "rack_inspection"
    usage: HardwareUsage = field(default_factory=HardwareUsage)


@dataclass(frozen=True, slots=True)
class Stop:
    location: str
    position: Point3D
    aisle: int
    dwell_s: float
    activity: str
    level: int | None = None
    corridor: Literal["bottom", "top"] | None = None
    sweep_end: Point3D | None = None


def compact(points: list[Point3D]) -> list[Point3D]:
    result = [points[0]]
    for point in points[1:]:
        if point != result[-1]:
            result.append(point)
    return result


def slice_contiguous[T](items: list[T], index: int, parts: int) -> list[T]:
    """Partition items into contiguous non-overlapping slices across parts."""
    if parts <= 0 or index < 0 or index >= parts:
        return []
    base, extra = divmod(len(items), parts)
    start = index * base + min(index, extra)
    end = start + base + (1 if index < extra else 0)
    return items[start:end]


class Fleet:
    def __init__(self, plan: Warehouse, units: list[DroneSetup]):
        if len(units) != plan.config.drones:
            raise ValueError("fleet_count")
        self.clock = simpy.Environment()
        self.plan = plan
        self.ports = {s.id: simpy.Resource(self.clock, capacity=s.capacity) for s in plan.stations}
        self.drones = []
        for i, setup in enumerate(units):
            base = plan.stations[i % len(plan.stations)] if plan.stations else None
            origin = None
            if base:
                box = base.rect
                origin = (box.x + box.w / 2, box.y + box.h / 2, 0.0)
            self.drones.append(
                Drone(
                    f"D{i + 1:02d}",
                    setup.model_id,
                    setup.profile,
                    setup.initial_pct,
                    setup.enabled,
                    base,
                    origin,
                    setup.task,
                    setup.usage,
                )
            )


class FleetTrial(Fleet):
    def __init__(self, plan: Warehouse, units: list[DroneSetup], include_level_1: bool = True):
        super().__init__(plan, units)
        c = plan.config
        self.include_level_1 = include_level_1 or c.levels <= 1
        _, self.length = c.axes(c.width, c.depth)
        self.bottom_v = self.length - SERVICE + STRIP_OFFSET
        self.top_v = SERVICE - STRIP_OFFSET
        self.cruise_z = min(c.height / 2, 2.5)
        self.gate_z = min(c.height / 2, 1.8)
        self.aisle_centers = [
            c.axes(aisle.x + aisle.w / 2, aisle.y + aisle.h / 2)[0] for aisle in plan.aisles
        ]
        self.stops_done: dict[str, int] = {d.id: 0 for d in self.drones}
        self.assigned_count: dict[str, int] = {d.id: 0 for d in self.drones}
        self.assignments = self._partition_tasks()

    def _rack_stops_for_aisles(self, aisle_nums: list[int]) -> list[Stop]:
        c = self.plan.config
        racks_by_aisle: dict[int, list] = {n: [] for n in aisle_nums}
        for rack in self.plan.racks:
            if rack.aisle in racks_by_aisle:
                racks_by_aisle[rack.aisle].append(rack)
        stops: list[Stop] = []
        for aisle_num in aisle_nums:
            center = self.aisle_centers[aisle_num - 1]
            racks = racks_by_aisle[aisle_num]
            for level_idx in range(c.levels):
                if level_idx == 0 and not self.include_level_1:
                    continue
                level_stops = []
                for rack in racks:
                    cross = center + rack.side * c.aisle_width / 4
                    level = rack.levels[level_idx]
                    for loc in level.locations:
                        _, along = c.axes(loc.x, loc.y)
                        z = loc.z + c.level_pitch / 2
                        sort_key = (rack.side, along * rack.side, loc.id)
                        level_stops.append(
                            (
                                sort_key,
                                Stop(
                                    loc.id,
                                    (*c.axes(cross, along), z),
                                    aisle_num,
                                    2.0,
                                    "inspecting",
                                    level.number,
                                ),
                            )
                        )
                level_stops.sort(key=lambda item: item[0])
                stops.extend(stop for _, stop in level_stops)
        return stops

    def _partition_tasks(self) -> dict[str, list[Stop]]:
        """Assign disjoint, single-pass task stops to each enabled drone by task type."""
        c = self.plan.config
        aisle_count = len(self.plan.aisles)
        result: dict[str, list[Stop]] = {d.id: [] for d in self.drones}
        by_task: dict[TaskType, list[Drone]] = {
            "rack_inspection": [],
            "gate_verification": [],
            "aisle_patrol": [],
        }
        for drone in self.drones:
            if drone.enabled:
                by_task[drone.task].append(drone)

        rack_peers = by_task["rack_inspection"]
        if rack_peers:
            all_aisles = list(range(1, aisle_count + 1))
            if aisle_count >= len(rack_peers):
                for idx, drone in enumerate(rack_peers):
                    aisles = slice_contiguous(all_aisles, idx, len(rack_peers))
                    result[drone.id] = self._rack_stops_for_aisles(aisles)
            else:
                all_stops = self._rack_stops_for_aisles(all_aisles)
                for idx, drone in enumerate(rack_peers):
                    result[drone.id] = slice_contiguous(all_stops, idx, len(rack_peers))

        gate_peers = by_task["gate_verification"]
        if gate_peers and self.plan.gates:
            gate_stops = []
            for gate in self.plan.gates:
                u, _ = c.axes(gate.rect.x + gate.rect.w / 2, gate.rect.y + gate.rect.h / 2)
                corridor: Literal["bottom", "top"] = "bottom" if gate.role == "receiving" else "top"
                v = self.bottom_v if corridor == "bottom" else self.top_v
                zone = 0 if corridor == "bottom" else aisle_count + 1
                gate_stops.append(
                    Stop(
                        gate.id,
                        (*c.axes(u, v), self.gate_z),
                        zone,
                        4.0,
                        "verifying",
                        None,
                        corridor,
                    )
                )
            for idx, drone in enumerate(gate_peers):
                result[drone.id] = slice_contiguous(gate_stops, idx, len(gate_peers))

        patrol_peers = by_task["aisle_patrol"]
        if patrol_peers:
            all_aisles = list(range(1, aisle_count + 1))
            for idx, drone in enumerate(patrol_peers):
                aisles = slice_contiguous(all_aisles, idx, len(patrol_peers))
                stops: list[Stop] = []
                for step, aisle_num in enumerate(aisles):
                    center = self.aisle_centers[aisle_num - 1]
                    south = (*c.axes(center, self.length - SERVICE), self.cruise_z)
                    north = (*c.axes(center, SERVICE), self.cruise_z)
                    start, end = (south, north) if step % 2 == 0 else (north, south)
                    stops.append(
                        Stop(
                            f"AISLE-{aisle_num:02d}",
                            start,
                            aisle_num,
                            1.0,
                            "patrolling",
                            None,
                            None,
                            end,
                        )
                    )
                result[drone.id] = stops

        for drone_id, stops in result.items():
            self.assigned_count[drone_id] = len(stops)
        return result

    def nearest_aisle_cross(self, target_u: float) -> float:
        return min(self.aisle_centers, key=lambda x: abs(x - target_u))

    def path_energy_wh(self, drone: Drone, waypoints: list[Point3D], activity: str = "") -> float:
        return sum(drone.leg_energy_wh(a, b, activity=activity) for a, b in pairwise(waypoints))

    def to_first(self, origin: Point3D, first: Stop) -> list[Point3D]:
        c = self.plan.config
        u_home, _ = c.axes(*origin[:2])
        u_dst, _ = c.axes(*first.position[:2])
        z = first.position[2]
        if first.corridor == "bottom":
            return compact(
                [origin, (*origin[:2], z), (*c.axes(u_home, self.bottom_v), z), first.position]
            )
        if first.corridor == "top":
            lane = self.nearest_aisle_cross((u_home + u_dst) / 2)
            cz = self.cruise_z
            return compact(
                [
                    origin,
                    (*origin[:2], cz),
                    (*c.axes(u_home, self.bottom_v), cz),
                    (*c.axes(lane, self.bottom_v), cz),
                    (*c.axes(lane, self.top_v), cz),
                    (*c.axes(u_dst, self.top_v), cz),
                    first.position,
                ]
            )
        return compact(
            [
                origin,
                (*origin[:2], z),
                (*c.axes(u_home, self.bottom_v), z),
                (*c.axes(u_dst, self.bottom_v), z),
                (*c.axes(u_dst, self.length - SERVICE), z),
                first.position,
            ]
        )

    def to_base(self, pos: Point3D, stop: Stop, origin: Point3D) -> list[Point3D]:
        c = self.plan.config
        u_home, _ = c.axes(*origin[:2])
        u_pos, _ = c.axes(*pos[:2])
        z = pos[2]
        if stop.corridor == "bottom":
            return compact([pos, (*c.axes(u_home, self.bottom_v), z), (*origin[:2], z), origin])
        if stop.corridor == "top":
            lane = self.nearest_aisle_cross((u_pos + u_home) / 2)
            cz = self.cruise_z
            return compact(
                [
                    pos,
                    (*c.axes(u_pos, self.top_v), cz),
                    (*c.axes(lane, self.top_v), cz),
                    (*c.axes(lane, self.bottom_v), cz),
                    (*c.axes(u_home, self.bottom_v), cz),
                    (*origin[:2], cz),
                    origin,
                ]
            )
        return compact(
            [
                pos,
                (*c.axes(u_pos, self.length - SERVICE), z),
                (*c.axes(u_pos, self.bottom_v), z),
                (*c.axes(u_home, self.bottom_v), z),
                (*origin[:2], z),
                origin,
            ]
        )

    def route_between(self, pos_a: Point3D, a: Stop, b: Stop) -> list[Point3D]:
        c = self.plan.config
        u_a, along_a = c.axes(*pos_a[:2])
        u_b, along_b = c.axes(*b.position[:2])
        z_a, z_b = pos_a[2], b.position[2]
        if a.corridor is not None and b.corridor is not None:
            if a.corridor == b.corridor:
                return compact([pos_a, (*pos_a[:2], z_b), b.position])
            lane = self.nearest_aisle_cross((u_a + u_b) / 2)
            v_a = self.bottom_v if a.corridor == "bottom" else self.top_v
            v_b = self.bottom_v if b.corridor == "bottom" else self.top_v
            cz = self.cruise_z
            return compact(
                [
                    pos_a,
                    (*c.axes(u_a, v_a), cz),
                    (*c.axes(lane, v_a), cz),
                    (*c.axes(lane, v_b), cz),
                    (*c.axes(u_b, v_b), cz),
                    b.position,
                ]
            )
        if a.corridor is None and b.corridor is None and a.aisle == b.aisle:
            if a.level == b.level:
                return compact([pos_a, b.position])
            center = self.aisle_centers[a.aisle - 1]
            middle = c.axes(center, along_a)
            return compact([pos_a, (*middle, z_a), (*middle, z_b), b.position])
        bot_edge, top_edge = self.length - SERVICE, SERVICE
        use_bottom = (bot_edge - along_a) + (bot_edge - along_b) <= (along_a - top_edge) + (
            along_b - top_edge
        )
        edge = bot_edge if use_bottom else top_edge
        strip = self.bottom_v if use_bottom else self.top_v
        return compact(
            [
                pos_a,
                (*c.axes(u_a, edge), z_a),
                (*c.axes(u_a, strip), z_a),
                (*c.axes(u_b, strip), z_a),
                (*c.axes(u_b, strip), z_b),
                (*c.axes(u_b, edge), z_b),
                b.position,
            ]
        )

    def stop_work_energy_wh(self, drone: Drone, stop: Stop) -> tuple[float, Point3D]:
        energy = 0.0
        end_pos = stop.position
        if stop.sweep_end is not None:
            energy += drone.leg_energy_wh(stop.position, stop.sweep_end, activity=stop.activity)
            end_pos = stop.sweep_end
        if stop.dwell_s > 0:
            energy += drone.leg_energy_wh(end_pos, end_pos, stop.dwell_s, activity=stop.activity)
        return energy, end_pos

    def travel(
        self,
        drone: Drone,
        waypoints: list[Point3D],
        state: State,
        at_s: float,
        location: str,
        activity: str,
        level: int | None = None,
    ) -> float:
        for start, end in pairwise(waypoints):
            duration = drone.leg_time(start, end)
            if duration > 0:
                _, avg_w, _ = drone.power_model.leg_energy(start, end, duration, activity)
                drone.change(at_s, state, location, activity, level, avg_w)
                at_s += duration
                drone.fly(end, duration, activity)
        return at_s

    def execute_stop(self, drone: Drone, stop: Stop, at_s: float) -> tuple[float, Point3D]:
        if stop.sweep_end is not None:
            at_s = self.travel(
                drone,
                [stop.position, stop.sweep_end],
                State.FLYING,
                at_s,
                stop.location,
                stop.activity,
                stop.level,
            )
            end_pos = stop.sweep_end
        else:
            end_pos = stop.position
        if stop.dwell_s > 0:
            _, avg_w, _ = drone.power_model.leg_energy(
                end_pos, end_pos, stop.dwell_s, stop.activity
            )
            drone.change(at_s, State.FLYING, stop.location, stop.activity, stop.level, avg_w)
            drone.fly(end_pos, stop.dwell_s, stop.activity)
            at_s += stop.dwell_s
        self.stops_done[drone.id] += 1
        drone.captures += 1
        return at_s, end_pos

    def cycle(self, drone: Drone):
        if not drone.enabled:
            drone.change(0, State.IDLE, drone.station.id if drone.station else "", "idle", None, 0)
            return
        if drone.station is None:
            drone.reason = "no_station"
            drone.change(0, State.BLOCKED, "", "blocked", None, 0)
            return
        stops = self.assignments[drone.id]
        if not stops:
            if drone.task == "gate_verification" and not self.plan.gates:
                drone.reason = "no_gates"
                drone.change(0, State.BLOCKED, drone.station.id, "blocked", None, 0)
            else:
                drone.change(0, State.IDLE, drone.station.id, "idle", None, 0)
            return
        origin = drone.position
        assert origin is not None
        first = stops[0]
        out_path = self.to_first(origin, first)
        out_wh = self.path_energy_wh(drone, out_path, "transit")
        first_work_wh, first_end = self.stop_work_energy_wh(drone, first)
        first_ret = self.to_base(first_end, first, origin)
        first_ret_wh = self.path_energy_wh(drone, first_ret, "returning")

        if drone.full_usable_energy_wh() < out_wh + first_work_wh + first_ret_wh - 1e-7:
            drone.reason = "insufficient_range"
            drone.change(0, State.BLOCKED, drone.station.id, "blocked", None, 0)
            return
        if drone.available_energy_wh() >= out_wh + first_work_wh + first_ret_wh - 1e-7:
            drone.takeoffs += 1
            at_s = self.travel(
                drone, out_path, State.OUTBOUND, 0.0, first.location, "transit", first.level
            )
            at_s, cur_pos = self.execute_stop(drone, first, at_s)
            current = first
            cur_ret = first_ret
            for nxt in stops[1:]:
                leg_path = self.route_between(cur_pos, current, nxt)
                leg_wh = self.path_energy_wh(drone, leg_path, "transit")
                nxt_work_wh, nxt_end = self.stop_work_energy_wh(drone, nxt)
                nxt_ret = self.to_base(nxt_end, nxt, origin)
                nxt_ret_wh = self.path_energy_wh(drone, nxt_ret, "returning")
                if leg_wh + nxt_work_wh + nxt_ret_wh > drone.available_energy_wh() + 1e-7:
                    drone.reason = "reserve_reached"
                    break
                at_s = self.travel(
                    drone,
                    leg_path,
                    State.FLYING,
                    at_s,
                    nxt.location,
                    "transit",
                    nxt.level,
                )
                at_s, cur_pos = self.execute_stop(drone, nxt, at_s)
                current = nxt
                cur_ret = nxt_ret
            at_s = self.travel(
                drone, cur_ret, State.RETURNING, at_s, drone.station.id, "returning", None
            )
            drone.landings += 1
            # Schedule landing at trace precision so equal arrivals use fleet ID order.
            yield self.clock.timeout(round(at_s, 6))
        else:
            drone.reason = "low_start"
        # Waiting drones have landed. The queue does not consume flight energy.
        arrival = self.clock.now
        port = self.ports[drone.station.id]
        with port.request() as ticket:
            drone.change(arrival, State.QUEUED, drone.station.id, "queued", None, 0)
            yield ticket
            drone.wait_s = self.clock.now - arrival
            drone.cool_on_ground(drone.wait_s)
            drone.charge_s = drone.charge_duration_s()
            charge_power_w = (
                (drone.battery.capacity_wh - drone.battery.remaining_wh) * 3600.0 / drone.charge_s
                if drone.charge_s > 0
                else 0.0
            )
            drone.change(
                self.clock.now, State.CHARGING, drone.station.id, "charging", None, charge_power_w
            )
            yield self.clock.timeout(round(drone.charge_s, 6))
            drone.apply_charge_thermal(drone.charge_s)
            drone.battery.recharge()
            drone.change(self.clock.now, State.IDLE, drone.station.id, "idle", None, 0)

    def run(self):
        for drone in self.drones:
            self.clock.process(self.cycle(drone))
        self.clock.run()
        return {
            "version": 1,
            "include_level_1": self.include_level_1,
            "duration_s": round(self.clock.now, 6),
            "drones": [
                {
                    "id": d.id,
                    "station": d.station.id if d.station else None,
                    "model_id": d.model_id,
                    "task": d.task,
                    "assigned": self.assigned_count[d.id],
                    "stops": self.stops_done[d.id],
                    "reason": d.reason,
                    "consumed_wh": round(d.battery.consumed_wh, 6),
                    "charged_wh": round(d.battery.charged_wh, 6),
                    "grid_charged_wh": round(d.battery.grid_charged_wh, 6),
                    "flight_s": round(d.flight_s, 6),
                    "wait_s": round(d.wait_s, 6),
                    "charge_s": round(d.charge_s, 6),
                    "health": d.health_report(),
                    "frames": [asdict(f) for f in d.frames],
                }
                for d in self.drones
            ],
        }
