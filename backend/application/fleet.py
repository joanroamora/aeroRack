"""One reproducible energy trial per enabled drone. No inventory or mission access."""

from dataclasses import asdict, dataclass
from itertools import pairwise

import simpy

from backend.domain.fleet import Drone, FlightProfile, Point3D, State
from backend.domain.warehouse import Warehouse


@dataclass(frozen=True, slots=True)
class DroneSetup:
    model_id: str
    profile: FlightProfile
    initial_pct: float = 100
    enabled: bool = True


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
                )
            )


class FleetTrial(Fleet):
    def test_leg(self, drone: Drone, index: int) -> list[Point3D]:
        """Fixed out-and-back test along the service strip and aisle centreline."""
        c = self.plan.config
        origin = drone.position
        assert origin is not None
        u, _ = c.axes(*origin[:2])
        aisle = self.plan.aisles[index % len(self.plan.aisles)]
        target = (aisle.x + aisle.w / 2, aisle.y + aisle.h / 2)
        cross, _ = c.axes(*target)
        service = (c.width if c.horizontal else c.depth) - 2.1
        z = min(c.height / 2, 2.5)
        return [
            origin,
            (*origin[:2], z),
            (*c.axes(u, service), z),
            (*c.axes(cross, service), z),
            (*target, z),
        ]

    def travel(self, drone: Drone, waypoints: list[Point3D], state: State, at_s: float) -> float:
        for start, end in pairwise(waypoints):
            duration = drone.leg_time(start, end)
            if duration > 0:
                drone.change(at_s, state)
                at_s += duration
                drone.fly(end, duration)
        return at_s

    def cycle(self, drone: Drone, index: int):
        if not drone.enabled:
            drone.change(0, State.IDLE)
            return
        if drone.station is None:
            drone.reason = "no_station"
            drone.change(0, State.BLOCKED)
            return
        path = self.test_leg(drone, index)
        transit = sum(drone.leg_time(a, b) for a, b in pairwise(path))
        usable_full = drone.profile.endurance_min * 60 * (1 - drone.profile.reserve_pct / 100)
        if usable_full <= 2 * transit + 1e-8:
            drone.reason = "insufficient_range"
            drone.change(0, State.BLOCKED)
            return
        available = drone.available_seconds()
        if available > 2 * transit + 1e-8:
            at_s = self.travel(drone, path, State.OUTBOUND, 0.0)
            # Start the return before spending the energy needed to reach home with reserve.
            hover = available - 2 * transit
            drone.change(at_s, State.FLYING)
            drone.fly(path[-1], hover)
            self.travel(drone, path[::-1], State.RETURNING, at_s + hover)
            # The first shared event is landing. Schedule it once at trace precision
            # so equal arrival times use fleet order regardless of leg lengths.
            yield self.clock.timeout(round(available, 6))
        else:
            drone.reason = "low_start"
        # Waiting drones have landed. The queue does not consume flight energy.
        arrival = self.clock.now
        port = self.ports[drone.station.id]
        with port.request() as ticket:
            drone.change(arrival, State.QUEUED)
            yield ticket
            drone.wait_s = self.clock.now - arrival
            drone.change(self.clock.now, State.CHARGING)
            drone.charge_s = drone.profile.charge_min * 60 * (1 - drone.battery.percent / 100)
            yield self.clock.timeout(round(drone.charge_s, 6))
            drone.battery.recharge()
            drone.change(self.clock.now, State.IDLE)

    def run(self):
        for i, drone in enumerate(self.drones):
            self.clock.process(self.cycle(drone, i))
        self.clock.run()
        return {
            "version": 1,
            "duration_s": round(self.clock.now, 6),
            "drones": [
                {
                    "id": d.id,
                    "station": d.station.id if d.station else None,
                    "model_id": d.model_id,
                    "reason": d.reason,
                    "consumed_wh": round(d.battery.consumed_wh, 6),
                    "charged_wh": round(d.battery.charged_wh, 6),
                    "flight_s": round(d.flight_s, 6),
                    "wait_s": round(d.wait_s, 6),
                    "charge_s": round(d.charge_s, 6),
                    "frames": [asdict(f) for f in d.frames],
                }
                for d in self.drones
            ],
        }
