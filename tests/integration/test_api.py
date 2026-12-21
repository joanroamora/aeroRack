import httpx
import pytest

from backend.main import app


@pytest.fixture
def anyio_backend():
    return "asyncio"


@pytest.fixture
async def client():
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app), base_url="http://test"
    ) as session:
        yield session


pytestmark = pytest.mark.anyio


async def test_readiness_and_generation(client):
    assert (await client.get("/health")).json() == {"status": "ok"}
    body = (await client.post("/warehouses", json={"config": {}})).json()
    assert body["positions"] == 240
    assert body["minimum"] == {"width": 24, "depth": 17, "height": 5.4}
    first = body["racks"][0]
    move = {"x": first["rect"]["x"], "y": 5}
    result = await client.post(
        "/warehouses", json={"config": body["config"], "moves": {"R01": move}}
    )
    assert result.status_code == 200
    assert result.json()["racks"][0]["rect"]["y"] == 5


@pytest.mark.parametrize(
    "bad",
    [
        {"width": 10},
        {"height": 2},
        {"receiving": 52},
        {"levels": 0},
        {"aisles": 10},
        {"levels": 64, "columns": 150},
        {"racks": 1.2},
        {"levels": True},
        {"typo": 1},
        {"orientation": "diagonal"},
        {"columns": -1},
        {"pallet_depth": 0},
    ],
)
async def test_invalid_inputs(client, bad):
    assert (await client.post("/warehouses", json={"config": bad})).status_code == 422
