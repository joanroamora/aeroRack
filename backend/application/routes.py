"""Aisle-constrained mission routing. The scheduler receives no inventory."""

from collections import defaultdict, deque
from dataclasses import dataclass

from backend.application.fleet import DroneSetup, Fleet
from backend.application.planner import SERVICE
from backend.domain.fleet import Drone, Point3D, State
from backend.domain.inventory import StockError
from backend.domain.warehouse import Warehouse

SCAN_S = 2.0
PROCESS_S = 1.0


@dataclass(frozen=True, slots=True)
class Target:
    location: str
    aisle: int
    position: Point3D
    entry: Point3D
    order: tuple


@dataclass(frozen=True, slots=True)
class Leg:
    state: State
    end: Point3D
    seconds: float
    location: str


class Reservations:
    """Reserve the whole aisle and both service crossings before takeoff."""

    def __init__(self):
        self.intervals: list[dict] = []
        self.pending = []

    def book(self, now, drone_id, aisle, outbound, inbound, duration):
        spans = [(aisle, 0, duration), (0, 0, outbound), (0, inbound, duration)]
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
        self.targets = {}
        c = plan.config
        _, length = c.axes(c.width, c.depth)
        for rack in plan.racks:
            aisle = plan.aisles[rack.aisle - 1]
            cross, _ = c.axes(aisle.x + aisle.w / 2, aisle.y + aisle.h / 2)
            for level in rack.levels:
                for loc in level.locations:
                    _, along = c.axes(loc.x, loc.y)
                    z = loc.z + c.level_pitch / 2
                    pos = (*c.axes(cross, along), z)
                    entry = (*c.axes(cross, length - SERVICE), z)
                    self.targets[loc.id] = Target(
                        loc.id,
                        rack.aisle,
                        pos,
                        entry,
                        (rack.aisle, level.number, -along if level.number % 2 else along, loc.id),
                    )

    def approach(self, drone: Drone, t: Target):
        home = self.bases[drone.id]
        c = self.plan.config
        u, _ = c.axes(*home[:2])
        v, w = c.axes(*t.entry[:2])
        z = t.position[2]
        return [
            home,
            (*home[:2], z),
            (*c.axes(u, w + 0.4), z),
            (*c.axes(v, w + 0.4), z),
            t.entry,
            t.position,
        ]

    def travel(self, drone, path, state, location):
        return [
            Leg(state, b, dt, location)
            for a, b in zip(path, path[1:], strict=False)
            if (dt := drone.leg_time(a, b)) > 0
        ]

    def return_legs(self, drone, target):
        return self.travel(
            drone, self.approach(drone, target)[::-1], State.RETURNING, target.location
        )

    def assign(self, locations):
        jobs = {d.id: deque() for d in self.active}
        if (
            not locations
            or len(set(locations)) != len(locations)
            or any(k not in self.targets for k in locations)
        ):
            raise StockError("targets")
        grouped = defaultdict(list)
        for t in sorted((self.targets[k] for k in locations), key=lambda t: t.order):
            grouped[t.aisle].append(t)
        for group in grouped.values():
            owner = None
            for t in group:
                candidates = []
                for d in self.active:
                    seconds = (
                        2 * sum(leg.seconds for leg in self.return_legs(d, t)) + SCAN_S + PROCESS_S
                    )
                    if (
                        seconds
                        <= d.profile.endurance_min * 60 * (1 - d.profile.reserve_pct / 100) + 1e-8
                    ):
                        candidates.append(d)
                if not candidates:
                    raise StockError("insufficient_range", t.location)
                # Prefer continuing the same aisle. Balance new aisles across eligible units.
                if owner not in candidates:
                    owner = min(candidates, key=lambda d: (len(jobs[d.id]), d.id))
                jobs[owner.id].append(t)
        return jobs

    def sortie(self, drone, pending):
        legs = []
        previous = None
        elapsed = 0
        back = []
        for t in pending:
            if previous and t.aisle != previous.aisle:
                break
            path = (
                self.approach(drone, t)
                if not previous
                else [previous.position, (*previous.position[:2], t.position[2]), t.position]
            )
            approach = self.travel(drone, path, State.NAVIGATING, t.location)
            home = self.return_legs(drone, t)
            cost = sum(leg.seconds for leg in approach) + SCAN_S + PROCESS_S
            if elapsed + cost + sum(leg.seconds for leg in home) > drone.available_seconds() + 1e-8:
                break
            if not previous:
                outbound = sum(leg.seconds for leg in approach[:-1])
            legs.extend(approach)
            legs.append(Leg(State.SCANNING, t.position, SCAN_S, t.location))
            legs.append(Leg(State.PROCESSING, t.position, PROCESS_S, t.location))
            elapsed += cost
            previous = t
            back = home
        if not legs:
            return [], 0
        start = self.reservations.book(
            self.clock.now,
            drone.id,
            previous.aisle,
            outbound,
            elapsed + back[0].seconds,
            elapsed + sum(leg.seconds for leg in back),
        )
        return legs + back, start

    def emit(self, d, state, location=""):
        before = d.state
        before_pct = d.frames[-1].pct if d.frames else d.initial_pct
        d.change(self.clock.now, state)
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
            )
        )

    def charge(self, d, location):
        arrival = self.clock.now
        self.emit(d, State.QUEUED, location)
        with self.ports[d.station.id].request() as port:
            yield port
            d.wait_s += self.clock.now - arrival
            self.emit(d, State.CHARGING, location)
            seconds = d.profile.charge_min * 60 * (1 - d.battery.percent / 100)
            d.charge_s += seconds
            yield self.clock.timeout(seconds)
            d.battery.recharge()

    def fly_jobs(self, d, pending):
        if not pending:
            return
        self.emit(d, State.ASSIGNED, pending[0].location)
        while pending:
            legs, start = self.sortie(d, pending)
            if not legs:
                if d.battery.percent >= 100 - 1e-9:
                    raise StockError("insufficient_range", pending[0].location)
                yield from self.charge(d, pending[0].location)
                continue
            delay = start - self.clock.now
            if delay > 0:
                self.emit(d, State.WAITING, pending[0].location)
                d.wait_s += delay
                yield self.clock.timeout(delay)
            for leg in legs:
                self.emit(d, leg.state, leg.location)
                yield self.clock.timeout(leg.seconds)
                d.fly(leg.end, leg.seconds)
                if leg.state == State.PROCESSING:
                    pending.popleft()
            self.emit(d, State.IDLE)

    def run(self, locations):
        jobs = self.assign(locations)
        for d in self.active:
            self.clock.process(self.fly_jobs(d, jobs[d.id]))
        self.clock.run()
        return self.events
