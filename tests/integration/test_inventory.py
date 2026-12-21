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


SCENARIO = {"seed": 459, "occupancy": 50, "discrepancies": 5}
URL = "/inventory/simulate"


async def test_replay_and_manual_geometry(client):
    body = {"config": {}, "scenario": SCENARIO}
    response = await client.post(URL, json=body)
    assert response.status_code == 200
    stock = response.json()
    assert len(stock["physical"]["slots"]) == 120
    assert len(stock["differences"]) == 5
    shifted = {**body, "moves": {"R01": {"x": 3.6, "y": 5}}}
    assert (await client.post(URL, json=shifted)).json() == stock
    cmd = {
        "action": "receive",
        "source": "",
        "destination": "IN01",
        "sku": "SKU-001",
        "packs": 2,
        "post_wms": False,
    }
    after = (await client.post(URL, json={**body, "commands": [cmd]})).json()
    assert after["wms"] == stock["wms"]
    assert after["events"][0]["time_s"] == 60
    assert (await client.post(URL, json=body)).json() == stock


@pytest.mark.parametrize(
    "payload",
    [
        {"scenario": {**SCENARIO, "occupancy": 101}},
        {"scenario": {**SCENARIO, "discrepancies": 241}},
        {"scenario": {**SCENARIO, "seed": -1}},
        {"config": {"width": 1}},
        {"physical": {}},
        {"wms": {}},
        {"commands": [{"action": "receive", "source": "", "destination": "IN01"}]},
        {
            "commands": [
                {"action": "transfer", "source": "A", "destination": "B", "post_wms": "false"}
            ]
        },
        {
            "config": {"receiving": 0},
            "commands": [
                {
                    "action": "receive",
                    "source": "",
                    "destination": "IN01",
                    "post_wms": True,
                    "sku": "SKU-001",
                    "packs": 1,
                }
            ],
        },
    ],
)
async def test_bad_requests(client, payload):
    response = await client.post(URL, json={"config": {}, "scenario": SCENARIO, **payload})
    assert response.status_code == 422
