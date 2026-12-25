import httpx
import pytest

from backend.main import app

pytestmark = pytest.mark.anyio


@pytest.fixture
def anyio_backend():
    return "asyncio"


@pytest.fixture
async def client():
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app), base_url="http://test"
    ) as session:
        yield session


async def test_profiles_and_trial(client):
    catalog = (await client.get("/fleet/profiles")).json()
    assert len(catalog) >= 3 and all(p["source"].startswith("https://") for p in catalog)
    assert all(p["defaults"]["price_usd"] is None for p in catalog)
    assert all(p["defaults"]["scenario_tier"] is None for p in catalog)
    custom = {
        **catalog[0]["defaults"],
        "reserve_pct": 75,
        "price_usd": 2000,
        "scenario_tier": "mid",
    }
    body = {
        "config": {},
        "drones": [{"model_id": "eyesee", "profile": custom}, {"model_id": "eyesee"}],
    }
    r = await client.post("/fleet/simulate", json=body)
    assert r.status_code == 200
    a, b = r.json()["drones"]
    assert a["reason"] == "reserve_reached"
    assert a["stops"] < b["stops"] and a["flight_s"] < b["flight_s"]
    assert (await client.get("/fleet/profiles")).json() == catalog
    assert (await client.post("/fleet/simulate", json=body)).json() == r.json()


@pytest.mark.parametrize(
    "invalid",
    [
        {"drones": []},
        {"config": {"width": 2}},
        {"drones": [{"model_id": "bad"}, {"model_id": "eyesee"}]},
        {"drones": [{"model_id": "logis", "initial_pct": 101}, {"model_id": "logis"}]},
        {"drones": [{"model_id": "logis", "task": "hover"}, {"model_id": "logis"}]},
        {"drones": [{"model_id": "logis", "usage": {"ambient_c": -50}}, {"model_id": "logis"}]},
        {"drones": [{"model_id": "logis", "usage": {"battery_cycles": -1}}, {"model_id": "logis"}]},
        {"physical": {}},
        {"commands": []},
        {"wms": {}},
    ],
)
async def test_reject_invalid_inputs_and_inventory(client, invalid):
    body = {"config": {}, "drones": [{"model_id": "logis"}] * 2, **invalid}
    assert (await client.post("/fleet/simulate", json=body)).status_code == 422


@pytest.mark.parametrize(
    "invalid",
    [
        {"speed_m_s": 0},
        {"energy_wh": -1},
        {"charge_min": 0},
        {"reserve_pct": 100},
        {"price_usd": -1},
        {"scenario_tier": "unknown"},
    ],
)
async def test_invalid_profile(client, invalid):
    profile = (await client.get("/fleet/profiles")).json()[0]["defaults"]
    body = {
        "config": {"drones": 1},
        "drones": [{"model_id": "eyesee", "profile": {**profile, **invalid}}],
    }
    assert (await client.post("/fleet/simulate", json=body)).status_code == 422


async def test_fleet_tasks_via_api(client):
    body = {
        "config": {"drones": 3},
        "drones": [
            {"model_id": "eyesee", "task": "rack_inspection"},
            {"model_id": "matrice4e", "task": "gate_verification"},
            {"model_id": "logis", "task": "aisle_patrol"},
        ],
    }
    r = await client.post("/fleet/simulate", json=body)
    assert r.status_code == 200
    drones = r.json()["drones"]
    assert [d["task"] for d in drones] == ["rack_inspection", "gate_verification", "aisle_patrol"]
    assert 200 <= drones[0]["stops"] <= 240
    assert drones[1]["stops"] == 4 and drones[2]["stops"] == 4
    assert [d["assigned"] for d in drones] == [240, 4, 4]
    assert all(len(d["health"]["components"]) == 6 for d in drones)
    assert (await client.post("/fleet/simulate", json=body)).json() == r.json()


async def test_fleet_hardware_usage_degrades_soh_via_api(client):
    worn = {
        "battery_cycles": 340,
        "flight_hours": 360.0,
        "propeller_hours": 85.0,
        "sensor_hours": 400.0,
        "ambient_c": -5.0,
    }
    body = {
        "config": {"drones": 2},
        "drones": [{"model_id": "eyesee"}, {"model_id": "eyesee", "usage": worn}],
    }
    r = await client.post("/fleet/simulate", json=body)
    assert r.status_code == 200
    fresh_d, worn_d = r.json()["drones"]
    assert worn_d["health"]["soh_pct"] < fresh_d["health"]["soh_pct"]
    assert worn_d["health"]["autonomy_impact_pct"] < -15.0
    assert worn_d["health"]["overall_pct"] < fresh_d["health"]["overall_pct"]


async def test_fleet_omit_level_1_via_api(client):
    body = {
        "config": {"drones": 2},
        "drones": [{"model_id": "eyesee"}, {"model_id": "eyesee"}],
        "include_level_1": False,
    }
    r = await client.post("/fleet/simulate", json=body)
    assert r.status_code == 200
    data = r.json()
    assert data["include_level_1"] is False
    assert [d["assigned"] for d in data["drones"]] == [80, 80]
