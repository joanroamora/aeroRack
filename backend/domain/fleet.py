"""Immutable hardware references and independent mutable flight state."""

from dataclasses import dataclass, field
from enum import StrEnum
from math import dist
from typing import Literal

from backend.domain.warehouse import ChargingStation

Tier = Literal["budget", "mid", "advanced"]
TaskType = Literal["rack_inspection", "gate_verification", "aisle_patrol"]

Point3D = tuple[float, float, float]


@dataclass(frozen=True, slots=True)
class FlightProfile:
    energy_wh: float
    endurance_min: float
    charge_min: float
    speed_m_s: float
    climb_m_s: float
    reserve_pct: float = 20
    price_usd: float | None = None
    scenario_tier: Tier | None = None

    @property
    def power_w(self):
        return self.energy_wh * 60 / self.endurance_min


@dataclass(frozen=True, slots=True)
class Hardware:
    id: str
    maker: str
    model: str
    source: str
    inventory_source: str
    dimensions_m: Point3D | None
    mass_kg: float | None
    camera_mp: int | None
    published_wh: float | None
    published_flight_min: int | None
    published_charge_min: int | None
    processor: str | None
    defaults: FlightProfile


class State(StrEnum):
    IDLE = "IDLE"
    ASSIGNED = "ASSIGNED"
    WAITING = "WAITING"
    NAVIGATING = "NAVIGATING"
    SCANNING = "SCANNING"
    PROCESSING = "PROCESSING"
    OUTBOUND = "OUTBOUND"
    FLYING = "FLYING"
    RETURNING = "RETURNING"
    QUEUED = "QUEUED"
    CHARGING = "CHARGING"
    BLOCKED = "BLOCKED"


@dataclass(slots=True)
class Battery:
    capacity_wh: float
    remaining_wh: float
    consumed_wh: float = 0
    charged_wh: float = 0

    @property
    def percent(self):
        return self.remaining_wh * 100 / self.capacity_wh

    def discharge(self, power_w: float, seconds: float):
        energy = power_w * seconds / 3600
        if energy < 0 or energy > self.remaining_wh + 1e-8:
            raise ValueError("invalid_discharge")
        self.remaining_wh = max(0, self.remaining_wh - energy)
        self.consumed_wh += energy

    def recharge(self):
        self.charged_wh += self.capacity_wh - self.remaining_wh
        self.remaining_wh = self.capacity_wh


@dataclass(frozen=True, slots=True)
class Frame:
    at_s: float
    state: State
    pct: float
    position: Point3D | None
    location: str = ""
    activity: str = ""
    level: int | None = None


@dataclass(slots=True)
class Drone:
    id: str
    model_id: str
    profile: FlightProfile
    initial_pct: float
    enabled: bool
    station: ChargingStation | None
    position: Point3D | None
    task: TaskType = "rack_inspection"
    battery: Battery = field(init=False)
    state: State = State.IDLE
    reason: str | None = None
    frames: list[Frame] = field(default_factory=list)
    wait_s: float = 0
    charge_s: float = 0
    flight_s: float = 0

    def __post_init__(self):
        capacity = self.profile.energy_wh
        self.battery = Battery(capacity, capacity * self.initial_pct / 100)

    def change(
        self,
        at_s: float,
        state: State,
        location: str = "",
        activity: str = "",
        level: int | None = None,
    ):
        self.state = state
        self.frames.append(
            Frame(
                round(at_s, 6),
                state,
                round(self.battery.percent, 6),
                self.position,
                location,
                activity,
                level,
            )
        )

    def leg_time(self, start: Point3D, end: Point3D) -> float:
        horizontal = dist(start[:2], end[:2]) / self.profile.speed_m_s
        return horizontal + abs(start[2] - end[2]) / self.profile.climb_m_s

    def available_seconds(self):
        margin = self.battery.remaining_wh - self.profile.energy_wh * self.profile.reserve_pct / 100
        return margin * 3600 / self.profile.power_w

    def fly(self, destination: Point3D, duration: float):
        self.battery.discharge(self.profile.power_w, duration)
        self.flight_s += duration
        self.position = destination
