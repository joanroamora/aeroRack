"""Physics-based multirotor power, LiPo electrochemistry, thermal, and component wear models."""

from dataclasses import dataclass
from math import dist, exp, sqrt
from typing import Literal

HealthStatus = Literal["optimal", "watch", "service", "replace"]

RATED_BATTERY_CYCLES = 400.0
RATED_MOTOR_HOURS = 500.0
RATED_PROPELLER_HOURS = 100.0
RATED_ESC_HOURS = 800.0
RATED_OPTICS_HOURS = 1500.0
RATED_AIRFRAME_HOURS = 1200.0
CHARGER_EFFICIENCY = 0.92


@dataclass(frozen=True, slots=True)
class HardwareUsage:
    """Operator-configurable baseline hardware wear and warehouse ambient temperature."""

    battery_cycles: int = 0
    flight_hours: float = 0.0
    propeller_hours: float = 0.0
    sensor_hours: float = 0.0
    ambient_c: float = 22.0


def classify_health(pct: float) -> HealthStatus:
    if pct >= 80:
        return "optimal"
    if pct >= 65:
        return "watch"
    if pct >= 45:
        return "service"
    return "replace"


def cell_ocv_v(soc_pct: float) -> float:
    """Piecewise-linear LiPo single-cell open-circuit voltage curve (V vs SoC %)."""
    s = max(0.0, min(100.0, soc_pct))
    curve = (
        (0.0, 3.30),
        (5.0, 3.55),
        (20.0, 3.70),
        (50.0, 3.84),
        (85.0, 4.04),
        (100.0, 4.20),
    )
    for (s0, v0), (s1, v1) in zip(curve, curve[1:], strict=False):
        if s <= s1:
            t = (s - s0) / (s1 - s0)
            return v0 + (v1 - v0) * t
    return 4.20


class PowerModel:
    """Realistic multirotor power draw, battery SoH, voltage sag, thermal and CC-CV charging."""

    def __init__(
        self,
        nominal_wh: float,
        endurance_min: float,
        charge_min: float,
        speed_m_s: float,
        climb_m_s: float,
        usage: HardwareUsage = HardwareUsage(),
    ):
        self.nominal_wh = nominal_wh
        self.endurance_min = endurance_min
        self.charge_min = charge_min
        self.speed_m_s = speed_m_s
        self.climb_m_s = climb_m_s
        self.usage = usage

        # Cell count inferred from pack energy (4S < 75 Wh, 6S >= 75 Wh)
        self.cells = 4 if nominal_wh < 75.0 else 6

        # Battery State of Health (80% at rated cycles, floored at 60%)
        self.soh_factor = max(0.60, 1.0 - 0.20 * (usage.battery_cycles / RATED_BATTERY_CYCLES))
        self.soh_pct = self.soh_factor * 100.0

        # Ambient temperature derating on usable electrochemical capacity
        cold_drop = max(0.0, 18.0 - usage.ambient_c) * 0.0075
        hot_drop = max(0.0, usage.ambient_c - 35.0) * 0.0025
        self.temp_capacity_factor = max(0.65, 1.0 - cold_drop - hot_drop)
        self.effective_capacity_wh = nominal_wh * self.soh_factor * self.temp_capacity_factor

        # Pack internal resistance (mOhm) grows with cycle wear and cold temperatures
        self.base_resistance_mohm = max(12.0, min(45.0, 1600.0 / nominal_wh))
        age_mult = 1.0 + 1.25 * (1.0 - self.soh_factor) / 0.20
        cold_mult = 1.0 + max(0.0, 18.0 - usage.ambient_c) * 0.025
        self.internal_resistance_mohm = self.base_resistance_mohm * age_mult * cold_mult

        # Mechanical and electrical efficiency penalties from real component wear
        self.motor_penalty = min(0.08, 0.05 * (usage.flight_hours / RATED_MOTOR_HOURS))
        self.prop_penalty = min(0.06, 0.04 * (usage.propeller_hours / RATED_PROPELLER_HOURS))
        self.ohmic_penalty = min(0.12, 0.05 * max(0.0, age_mult * cold_mult - 1.0))
        self.wear_multiplier = 1.0 + self.motor_penalty + self.prop_penalty + self.ohmic_penalty

        # Base nominal hover power calibrated to manufacturer endurance rating
        self.nominal_hover_w = nominal_wh * 60.0 / endurance_min

    @property
    def hover_w(self) -> float:
        return self.nominal_hover_w * self.wear_multiplier

    @property
    def cruise_w(self) -> float:
        v_ratio = self.speed_m_s / 1.4
        factor = min(1.85, 0.96 + 0.04 * (v_ratio**2))
        return self.nominal_hover_w * factor * self.wear_multiplier

    @property
    def climb_w(self) -> float:
        factor = 1.0 + 0.42 * min(2.0, self.climb_m_s / 0.6)
        return self.nominal_hover_w * factor * self.wear_multiplier

    @property
    def descent_w(self) -> float:
        factor = max(0.78, 0.90 - 0.06 * min(1.5, self.climb_m_s / 0.6))
        return self.nominal_hover_w * factor * self.wear_multiplier

    @property
    def sensor_extra_w(self) -> float:
        return 0.08 * self.nominal_hover_w

    @property
    def compute_extra_w(self) -> float:
        return 0.04 * self.nominal_hover_w

    @property
    def autonomy_impact_pct(self) -> float:
        """Net percentage change in effective flight endurance vs a factory-new drone at 22 C."""
        effective_ratio = (self.soh_factor * self.temp_capacity_factor) / self.wear_multiplier
        return (effective_ratio - 1.0) * 100.0

    def leg_energy(
        self,
        start: tuple[float, float, float],
        end: tuple[float, float, float],
        duration_s: float,
        activity: str = "",
    ) -> tuple[float, float, dict[str, float]]:
        """Return (total_wh, avg_power_w, breakdown_wh) for a flight segment or hover dwell."""
        if duration_s <= 0:
            return (
                0.0,
                0.0,
                {"cruise": 0.0, "climb": 0.0, "descent": 0.0, "hover": 0.0, "sensors": 0.0},
            )
        horiz = dist(start[:2], end[:2])
        dz = end[2] - start[2]
        t_h = horiz / self.speed_m_s if horiz > 0 else 0.0
        t_v = abs(dz) / self.climb_m_s if abs(dz) > 0 else 0.0
        t_hover = max(0.0, duration_s - t_h - t_v)

        cruise_wh = self.cruise_w * t_h / 3600.0
        climb_wh = (self.climb_w * t_v / 3600.0) if dz > 0 else 0.0
        descent_wh = (self.descent_w * t_v / 3600.0) if dz < 0 else 0.0
        hover_wh = self.hover_w * t_hover / 3600.0

        extra_w = 0.0
        if activity in ("scanning", "inspecting", "verifying"):
            extra_w = self.sensor_extra_w
        elif activity in ("processing", "patrolling"):
            extra_w = self.compute_extra_w
        sensor_wh = extra_w * duration_s / 3600.0

        total_wh = cruise_wh + climb_wh + descent_wh + hover_wh + sensor_wh
        avg_w = total_wh * 3600.0 / duration_s
        return (
            total_wh,
            avg_w,
            {
                "cruise": cruise_wh,
                "climb": climb_wh,
                "descent": descent_wh,
                "hover": hover_wh,
                "sensors": sensor_wh,
            },
        )

    def pack_electrical(self, soc_pct: float, power_w: float) -> tuple[float, float]:
        """Compute loaded pack voltage (V) and draw current (A) including internal resistance sag."""
        v_ocv = self.cells * cell_ocv_v(soc_pct)
        if power_w <= 0:
            return v_ocv, 0.0
        r_ohm = self.internal_resistance_mohm / 1000.0
        disc = v_ocv * v_ocv - 4.0 * power_w * r_ohm
        min_v = self.cells * 3.10
        v_load = max(min_v, 0.5 * (v_ocv + sqrt(max(0.0, disc))))
        current_a = power_w / v_load
        return v_load, current_a

    def next_temperature(
        self, current_c: float, duration_s: float, power_w: float, charging: bool = False
    ) -> float:
        """First-order lumped thermal model for battery & ESC heat rise and cooling."""
        if duration_s <= 0:
            return current_c
        r_ratio = self.internal_resistance_mohm / self.base_resistance_mohm
        if charging:
            delta_eq = 9.0 * (0.7 + 0.3 * r_ratio)
        elif power_w > 0:
            delta_eq = 14.5 * (power_w / self.nominal_hover_w) * (0.65 + 0.35 * r_ratio)
        else:
            delta_eq = 0.0
        target_c = min(68.0, self.usage.ambient_c + delta_eq)
        tau_s = 180.0
        return target_c + (current_c - target_c) * exp(-duration_s / tau_s)

    def cc_cv_charge_seconds(self, start_soc_pct: float) -> float:
        """Realistic CC-CV charging duration: fast linear to 80% SoC, slower CV taper 80->100%."""
        u = max(0.0, min(1.0, start_soc_pct / 100.0))
        if u >= 1.0:
            return 0.0
        # Piecewise integral normalized so 0% -> 100% equals 1.00 * charge_min for a fresh pack.
        cc_part = max(0.0, 0.80 - u) * 0.85
        cv_part = (1.0 - max(0.80, u)) * 1.60
        cv_aging_tail = 1.0 + 0.12 * (1.0 - self.soh_factor) / 0.20
        return self.charge_min * 60.0 * (cc_part + cv_part * cv_aging_tail) * self.soh_factor


def build_health_report(
    model: PowerModel,
    flight_s: float,
    climb_s: float,
    scan_s: float,
    takeoffs: int,
    landings: int,
    captures: int,
    consumed_wh: float,
    charged_wh: float,
    grid_charged_wh: float,
    peak_temp_c: float,
    min_voltage_v: float,
    energy_breakdown: dict[str, float],
) -> dict:
    """Produce a traceable component degradation and hardware health report after a run."""
    u = model.usage
    flight_h_delta = flight_s / 3600.0
    scan_h_delta = scan_s / 3600.0
    # Equivalent full charge cycle delta (weighted by thermal stress if battery ran hot)
    thermal_age_mult = 1.0 + max(0.0, peak_temp_c - 40.0) * 0.04
    cycle_delta = (
        (consumed_wh / model.effective_capacity_wh) * thermal_age_mult
        if model.effective_capacity_wh > 0
        else 0.0
    )

    cycles_after = u.battery_cycles + cycle_delta
    soh_after = max(60.0, 100.0 - 20.0 * (cycles_after / RATED_BATTERY_CYCLES))
    bat_remaining_cycles = max(0.0, RATED_BATTERY_CYCLES - cycles_after)

    # Motors: flight hours + extra bearing/winding stress during climbs
    motor_eff_h_delta = flight_h_delta + (climb_s / 3600.0) * 0.45
    motor_h_after = u.flight_hours + motor_eff_h_delta
    motor_health = max(15.0, 100.0 * (1.0 - 0.80 * motor_h_after / RATED_MOTOR_HOURS))
    motor_rem_h = max(0.0, RATED_MOTOR_HOURS - motor_h_after)

    # Propellers: flight hours + takeoff/landing fatigue
    prop_h_after = u.propeller_hours + flight_h_delta + takeoffs * 0.015
    prop_health = max(10.0, 100.0 * (1.0 - 0.85 * prop_h_after / RATED_PROPELLER_HOURS))
    prop_rem_h = max(0.0, RATED_PROPELLER_HOURS - prop_h_after)

    # ESC & power electronics: flight hours + thermal load
    esc_h_after = u.flight_hours + flight_h_delta * thermal_age_mult
    esc_health = max(20.0, 100.0 * (1.0 - 0.75 * esc_h_after / RATED_ESC_HOURS))
    esc_rem_h = max(0.0, RATED_ESC_HOURS - esc_h_after)

    # Optical camera / barcode scanner / gimbal
    optics_h_after = u.sensor_hours + scan_h_delta + captures * 0.002
    optics_health = max(20.0, 100.0 * (1.0 - 0.75 * optics_h_after / RATED_OPTICS_HOURS))
    optics_rem_h = max(0.0, RATED_OPTICS_HOURS - optics_h_after)

    # Airframe & landing gear
    airframe_h_after = u.flight_hours + flight_h_delta + landings * 0.02
    airframe_health = max(20.0, 100.0 * (1.0 - 0.75 * airframe_h_after / RATED_AIRFRAME_HOURS))
    airframe_rem_h = max(0.0, RATED_AIRFRAME_HOURS - airframe_h_after)

    components = [
        dict(
            id="battery",
            health_pct=round(soh_after, 2),
            status=classify_health(soh_after),
            used=round(cycles_after, 2),
            delta=round(cycle_delta, 4),
            rated=int(RATED_BATTERY_CYCLES),
            remaining=round(bat_remaining_cycles, 1),
            unit="cycles",
            note_value=round(model.internal_resistance_mohm, 1),
        ),
        dict(
            id="motors",
            health_pct=round(motor_health, 2),
            status=classify_health(motor_health),
            used=round(motor_h_after, 2),
            delta=round(motor_eff_h_delta, 4),
            rated=int(RATED_MOTOR_HOURS),
            remaining=round(motor_rem_h, 1),
            unit="hours",
            note_value=round(model.motor_penalty * 100.0, 2),
        ),
        dict(
            id="propellers",
            health_pct=round(prop_health, 2),
            status=classify_health(prop_health),
            used=round(prop_h_after, 2),
            delta=round(prop_h_after - u.propeller_hours, 4),
            rated=int(RATED_PROPELLER_HOURS),
            remaining=round(prop_rem_h, 1),
            unit="hours",
            note_value=round(model.prop_penalty * 100.0, 2),
        ),
        dict(
            id="esc",
            health_pct=round(esc_health, 2),
            status=classify_health(esc_health),
            used=round(esc_h_after, 2),
            delta=round(flight_h_delta * thermal_age_mult, 4),
            rated=int(RATED_ESC_HOURS),
            remaining=round(esc_rem_h, 1),
            unit="hours",
            note_value=round(peak_temp_c, 1),
        ),
        dict(
            id="optics",
            health_pct=round(optics_health, 2),
            status=classify_health(optics_health),
            used=round(optics_h_after, 2),
            delta=round(optics_h_after - u.sensor_hours, 4),
            rated=int(RATED_OPTICS_HOURS),
            remaining=round(optics_rem_h, 1),
            unit="hours",
            note_value=captures,
        ),
        dict(
            id="airframe",
            health_pct=round(airframe_health, 2),
            status=classify_health(airframe_health),
            used=round(airframe_h_after, 2),
            delta=round(airframe_h_after - u.flight_hours, 4),
            rated=int(RATED_AIRFRAME_HOURS),
            remaining=round(airframe_rem_h, 1),
            unit="hours",
            note_value=landings,
        ),
    ]

    min_health = min(c["health_pct"] for c in components)
    avg_health = sum(c["health_pct"] for c in components) / len(components)
    overall_pct = round(0.6 * min_health + 0.4 * avg_health, 1)

    if peak_temp_c >= 50.0:
        recommendation = "thermal_caution"
    elif soh_after < 75.0:
        recommendation = "replace_battery"
    elif prop_health < 65.0:
        recommendation = "inspect_props"
    elif motor_health < 70.0:
        recommendation = "service_motors"
    elif optics_health < 70.0:
        recommendation = "calibrate_optics"
    else:
        recommendation = "none"

    return dict(
        overall_pct=overall_pct,
        status=classify_health(overall_pct),
        soh_pct=round(soh_after, 2),
        nominal_wh=round(model.nominal_wh, 2),
        effective_wh=round(model.effective_capacity_wh, 2),
        internal_resistance_mohm=round(model.internal_resistance_mohm, 1),
        cells=model.cells,
        ambient_c=round(u.ambient_c, 1),
        peak_temp_c=round(peak_temp_c, 1),
        min_voltage_v=round(min_voltage_v, 2),
        autonomy_impact_pct=round(model.autonomy_impact_pct, 2),
        grid_charged_wh=round(grid_charged_wh, 4),
        charger_efficiency=CHARGER_EFFICIENCY,
        recommendation=recommendation,
        power_profile_w=dict(
            hover=round(model.hover_w, 1),
            cruise=round(model.cruise_w, 1),
            climb=round(model.climb_w, 1),
            descent=round(model.descent_w, 1),
            sensor_extra=round(model.sensor_extra_w, 1),
        ),
        energy_breakdown_wh={k: round(v, 4) for k, v in energy_breakdown.items()},
        components=components,
    )
