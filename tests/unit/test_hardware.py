import pytest

from backend.application.fleet import DroneSetup, FleetTrial
from backend.application.planner import LayoutPlanner
from backend.application.profiles import CATALOG
from backend.domain.hardware import HardwareUsage, PowerModel, cell_ocv_v
from backend.domain.warehouse import WarehouseConfig


def test_maneuver_power_physics_and_lipo_voltage_curve():
    fresh = PowerModel(60.0, 18.0, 90.0, 1.2, 0.5, HardwareUsage())
    assert fresh.climb_w > fresh.hover_w > fresh.descent_w
    assert fresh.sensor_extra_w > 0

    climb_wh, climb_w, br_climb = fresh.leg_energy((0, 0, 0), (0, 0, 3.0), 6.0, "transit")
    desc_wh, desc_w, br_desc = fresh.leg_energy((0, 0, 3.0), (0, 0, 0), 6.0, "transit")
    scan_wh, scan_w, br_scan = fresh.leg_energy((0, 0, 1.0), (0, 0, 1.0), 6.0, "inspecting")
    hover_wh, hover_w, _ = fresh.leg_energy((0, 0, 1.0), (0, 0, 1.0), 6.0, "")

    assert climb_wh > desc_wh and climb_w > desc_w
    assert br_climb["climb"] > 0 and br_desc["descent"] > 0
    assert scan_wh > hover_wh and scan_w > hover_w and br_scan["sensors"] > 0

    # LiPo OCV decreases monotonically with SoC and sags under load.
    assert cell_ocv_v(100) > cell_ocv_v(50) > cell_ocv_v(20) > cell_ocv_v(0)
    v_idle, i_idle = fresh.pack_electrical(80.0, 0.0)
    v_load, i_load = fresh.pack_electrical(80.0, fresh.climb_w)
    assert i_idle == 0.0 and i_load > 0.0
    assert v_load < v_idle


def test_cc_cv_charging_taper_calibration():
    fresh = PowerModel(60.0, 18.0, 90.0, 1.2, 0.5, HardwareUsage())
    assert fresh.cc_cv_charge_seconds(0.0) == pytest.approx(90.0 * 60.0)
    assert fresh.cc_cv_charge_seconds(100.0) == 0.0
    # Final 20% CV taper (80->100%) takes longer than a 20% CC band (20->40%).
    cv_top_20 = fresh.cc_cv_charge_seconds(80.0)
    cc_mid_20 = fresh.cc_cv_charge_seconds(20.0) - fresh.cc_cv_charge_seconds(40.0)
    assert cv_top_20 > cc_mid_20


def test_wear_and_cold_storage_degrade_autonomy_and_flag_maintenance():
    plan = LayoutPlanner(WarehouseConfig(drones=1)).generate()
    fresh_unit = DroneSetup("eyesee", CATALOG[0].defaults, usage=HardwareUsage())
    worn_usage = HardwareUsage(
        battery_cycles=360,
        flight_hours=380.0,
        propeller_hours=90.0,
        sensor_hours=450.0,
        ambient_c=-5.0,
    )
    worn_unit = DroneSetup("eyesee", CATALOG[0].defaults, usage=worn_usage)

    fresh_res = FleetTrial(plan, [fresh_unit]).run()["drones"][0]
    worn_res = FleetTrial(plan, [worn_unit]).run()["drones"][0]

    fh = fresh_res["health"]
    wh = worn_res["health"]
    assert len(fh["components"]) == 6
    assert wh["soh_pct"] < fh["soh_pct"]
    assert wh["effective_wh"] < fh["effective_wh"]
    assert wh["internal_resistance_mohm"] > fh["internal_resistance_mohm"]
    assert wh["power_profile_w"]["hover"] > fh["power_profile_w"]["hover"]
    assert wh["autonomy_impact_pct"] < -20.0
    assert wh["overall_pct"] < fh["overall_pct"]
    assert wh["recommendation"] != "none"
    assert worn_res["reason"] == "reserve_reached"
    assert worn_res["stops"] < fresh_res["stops"]
