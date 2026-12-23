"""Immutable hardware references and independent mutable flight, battery and wear state."""

from dataclasses import dataclass, field
from enum import StrEnum
from math import dist
from typing import Literal

from backend.domain.hardware import (
    CHARGER_EFFICIENCY,
    HardwareUsage,
    PowerModel,
    build_health_report,
)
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
    grid_charged_wh: float = 0
    temp_c: float = 22.0
    peak_temp_c: float = 22.0
    min_voltage_v: float = 0.0

    @property
    def percent(self):
        return self.remaining_wh * 100 / self.capacity_wh

    def discharge_wh(self, energy_wh: float):
        if energy_wh < 0 or energy_wh > self.remaining_wh + 1e-6:
            raise ValueError("invalid_discharge")
        self.remaining_wh = max(0.0, self.remaining_wh - energy_wh)
        self.consumed_wh += energy_wh

    def discharge(self, power_w: float, seconds: float):
        self.discharge_wh(power_w * seconds / 3600.0)

    def recharge(self):
        added = max(0.0, self.capacity_wh - self.remaining_wh)
        self.charged_wh += added
        self.grid_charged_wh += added / CHARGER_EFFICIENCY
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
    power_w: float = 0.0
    voltage_v: float = 0.0
    current_a: float = 0.0
    temp_c: float = 22.0
    autonomy_s: float = 0.0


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
    usage: HardwareUsage = field(default_factory=HardwareUsage)
    power_model: PowerModel = field(init=False)
    battery: Battery = field(init=False)
    state: State = State.IDLE
    reason: str | None = None
    frames: list[Frame] = field(default_factory=list)
    wait_s: float = 0
    charge_s: float = 0
    flight_s: float = 0
    climb_s: float = 0
    scan_s: float = 0
    takeoffs: int = 0
    landings: int = 0
    captures: int = 0
    last_power_w: float = 0.0
    energy_breakdown: dict[str, float] = field(
        default_factory=lambda: {
            "cruise": 0.0,
            "climb": 0.0,
            "descent": 0.0,
            "hover": 0.0,
            "sensors": 0.0,
        }
    )

    def __post_init__(self):
        self.power_model = PowerModel(
            self.profile.energy_wh,
            self.profile.endurance_min,
            self.profile.charge_min,
            self.profile.speed_m_s,
            self.profile.climb_m_s,
            self.usage,
        )
        capacity = self.power_model.effective_capacity_wh
        ocv, _ = self.power_model.pack_electrical(self.initial_pct, 0.0)
        self.battery = Battery(
            capacity,
            capacity * self.initial_pct / 100.0,
            temp_c=self.usage.ambient_c,
            peak_temp_c=self.usage.ambient_c,
            min_voltage_v=ocv,
        )

    def change(
        self,
        at_s: float,
        state: State,
        location: str = "",
        activity: str = "",
        level: int | None = None,
        power_w: float | None = None,
    ):
        self.state = state
        active_w = self.last_power_w if power_w is None else power_w
        if state in (State.IDLE, State.QUEUED, State.WAITING, State.BLOCKED, State.ASSIGNED):
            active_w = 0.0
        voltage_v, current_a = self.power_model.pack_electrical(self.battery.percent, active_w)
        self.battery.min_voltage_v = min(self.battery.min_voltage_v, voltage_v)
        self.frames.append(
            Frame(
                round(at_s, 6),
                state,
                round(self.battery.percent, 6),
                self.position,
                location,
                activity,
                level,
                round(active_w, 2),
                round(voltage_v, 2),
                round(current_a, 2),
                round(self.battery.temp_c, 2),
                round(self.available_seconds(), 2),
            )
        )

    def leg_time(self, start: Point3D, end: Point3D) -> float:
        horizontal = dist(start[:2], end[:2]) / self.profile.speed_m_s
        return horizontal + abs(start[2] - end[2]) / self.profile.climb_m_s

    def leg_energy_wh(
        self, start: Point3D, end: Point3D, duration_s: float | None = None, activity: str = ""
    ) -> float:
        dt = self.leg_time(start, end) if duration_s is None else duration_s
        energy, _, _ = self.power_model.leg_energy(start, end, dt, activity)
        return energy

    def available_energy_wh(self) -> float:
        reserve_wh = self.battery.capacity_wh * self.profile.reserve_pct / 100.0
        return max(0.0, self.battery.remaining_wh - reserve_wh)

    def full_usable_energy_wh(self) -> float:
        return self.battery.capacity_wh * (1.0 - self.profile.reserve_pct / 100.0)

    def available_seconds(self) -> float:
        return self.available_energy_wh() * 3600.0 / self.power_model.hover_w

    def charge_duration_s(self) -> float:
        return self.power_model.cc_cv_charge_seconds(self.battery.percent)

    def apply_charge_thermal(self, seconds: float):
        self.battery.temp_c = self.power_model.next_temperature(
            self.battery.temp_c, seconds, 0.0, charging=True
        )
        self.battery.peak_temp_c = max(self.battery.peak_temp_c, self.battery.temp_c)

    def cool_on_ground(self, seconds: float):
        self.battery.temp_c = self.power_model.next_temperature(
            self.battery.temp_c, seconds, 0.0, charging=False
        )

    def fly(self, destination: Point3D, duration: float, activity: str = ""):
        start = self.position if self.position is not None else destination
        energy_wh, avg_w, breakdown = self.power_model.leg_energy(
            start, destination, duration, activity
        )
        self.battery.discharge_wh(energy_wh)
        self.last_power_w = avg_w
        self.battery.temp_c = self.power_model.next_temperature(
            self.battery.temp_c, duration, avg_w, charging=False
        )
        self.battery.peak_temp_c = max(self.battery.peak_temp_c, self.battery.temp_c)
        voltage_v, _ = self.power_model.pack_electrical(self.battery.percent, avg_w)
        self.battery.min_voltage_v = min(self.battery.min_voltage_v, voltage_v)
        for key, value in breakdown.items():
            self.energy_breakdown[key] += value
        if destination[2] > start[2] + 1e-6:
            self.climb_s += abs(destination[2] - start[2]) / self.profile.climb_m_s
        if activity in ("scanning", "inspecting", "verifying"):
            self.scan_s += duration
        self.flight_s += duration
        self.position = destination

    def health_report(self) -> dict:
        return build_health_report(
            self.power_model,
            self.flight_s,
            self.climb_s,
            self.scan_s,
            self.takeoffs,
            self.landings,
            self.captures,
            self.battery.consumed_wh,
            self.battery.charged_wh,
            self.battery.grid_charged_wh,
            self.battery.peak_temp_c,
            self.battery.min_voltage_v,
            self.energy_breakdown,
        )
