import httpx
import pytest

from backend.main import app

pytestmark = pytest.mark.anyio
URL = "/missions/simulate"
POST = "/missions/approve"
SLOTS = [
    "R01-L01-B01-S01",
    "R01-L01-B01-S02",
    "R01-L02-B01-S01",
    "R01-L02-B01-S02",
    "R03-L01-B01-S01",
    "R03-L01-B01-S02",
    "R03-L02-B01-S01",
    "R03-L02-B01-S02",
]
BODY = dict(
    config=dict(racks=4, aisles=2, levels=2, bays=1),
    drones=[{"model_id": "eyesee"}, {"model_id": "logis"}],
    scenario=dict(seed=45, occupancy=75, discrepancies=16),
    locations=SLOTS,
    sensor=dict(unreadable_pct=0, error_pct=0, margin_pct=0),
)


@pytest.fixture
def anyio_backend():
    return "asyncio"


@pytest.fixture
async def client():
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app), base_url="http://test"
    ) as session:
        yield session


async def test_mission_replay_and_scores(client):
    r = await client.post(URL, json=BODY)
    assert r.status_code == 200
    result = r.json()
    assert (await client.post(URL, json={**BODY, "mode": "debug"})).json() == result
    assert "physical" not in result
    assert len(result["observations"]) == 8
    events = result["events"]
    assert [e["at_s"] for e in events] == sorted(e["at_s"] for e in events)
    assert [e["seq"] for e in events] == list(range(1, len(events) + 1))
    for i, row in enumerate(result["observations"]):
        assert events[row["seq"] - 1]["reading"] == i and row["evidence"]["simulated"]
        assert row["level"] == events[row["seq"] - 1]["target_level"]
        assert f"-L{row['level']:02}-" in row["location"]
        assert row["finding"] in ("missing", "quantity", "product", "extra")
    report = result["report"]
    assert (
        report["detected"] == report["tp"] == 8 and report["precision"] == report["accuracy"] == 1
    )
    assert report["roi_year1"] is None
    replay = (await client.post(URL, json={**BODY, "rechecks": [SLOTS[1]]})).json()
    assert replay["events"][: len(events)] == events
    assert [d["assigned"] for d in replay["report"]["drones"]] == [4, 4]
    assert sum(d["visits"] for d in replay["report"]["drones"]) == 9
    assert len(replay["observations"]) == 9 and replay["observations"][-1]["attempt"] == 2
    assert (
        replay["report"]["positions"] == 8 and replay["report"]["duration_s"] > report["duration_s"]
    )


async def test_approval_only_changes_wms_and_can_be_replayed(client):
    body = {**BODY, "selected": SLOTS, "revision": 0}
    for override in [
        {"confirmed": False},
        {"confirmed": True, "revision": 1},
        {"confirmed": True, "selected": ["bad"]},
    ]:
        assert (await client.post(POST, json={**body, **override})).status_code == 422
    before = (
        await client.post(
            "/inventory/simulate", json=dict(config=BODY["config"], scenario=BODY["scenario"])
        )
    ).json()
    stock = (await client.post(POST, json={**body, "confirmed": True})).json()
    assert stock["physical"] == before["physical"] and stock["wms"]["revision"] == 1
    assert len(stock["differences"]) == 8
    updated = {**BODY, "adjustments": stock["adjustments"]}
    repeat = (await client.post(URL, json=updated)).json()
    assert repeat["report"]["detected"] == 0
    loc = next(k for k in SLOTS if k in stock["physical"]["slots"])
    command = dict(action="dispatch", source=loc, destination="OUT01", post_wms=True)
    after = await client.post(
        "/inventory/simulate",
        json=dict(
            config=BODY["config"],
            scenario=BODY["scenario"],
            adjustments=stock["adjustments"],
            commands=[command],
        ),
    )
    assert after.json()["wms"]["revision"] == 2
    assert loc not in after.json()["wms"]["slots"]


async def test_occluded_evidence_is_never_a_correction(client):
    body = {**BODY, "sensor": {"unreadable_pct": 100}}
    result = (await client.post(URL, json=body)).json()
    assert all(
        r["observed"] is None and r["finding"] == "unreadable" for r in result["observations"]
    )
    assert result["report"]["fn"] == 8 and result["report"]["accuracy"] == 0
    assert (
        await client.post(POST, json={**body, "confirmed": True, "revision": 0, "selected": SLOTS})
    ).status_code == 422


async def test_bad_readings_are_visible_and_ground_truth_is_untouched(client):
    body = {
        **BODY,
        "scenario": dict(seed=6, occupancy=100, discrepancies=0),
        "sensor": {"error_pct": 100, "unreadable_pct": 0},
    }
    result = (await client.post(URL, json=body)).json()
    assert result["report"]["fp"] == 8 and result["report"]["accuracy"] == 0
    assert (await client.post(URL, json={**body, "physical": {}})).status_code == 422
    assert (await client.post(URL, json={**body, "observations": []})).status_code == 422


async def test_displaced_pallet_needs_both_sides_of_adjustment(client):
    scenario = dict(seed=31, occupancy=50, discrepancies=0)
    stock = (
        await client.post(
            "/inventory/simulate", json=dict(config=BODY["config"], scenario=scenario)
        )
    ).json()
    source = next(iter(stock["physical"]["slots"]))
    dest = next(k for k in SLOTS if k not in stock["physical"]["slots"])
    body = {
        **BODY,
        "scenario": scenario,
        "locations": [source, dest],
        "commands": [dict(action="transfer", source=source, destination=dest, post_wms=False)],
    }
    result = (await client.post(URL, json=body)).json()
    assert {r["finding"] for r in result["observations"]} == {"missing", "displaced"}
    review = {**body, "revision": 0, "confirmed": True}
    assert (await client.post(POST, json={**review, "selected": [dest]})).status_code == 422
    assert (await client.post(POST, json={**review, "selected": [dest, source]})).json()[
        "differences"
    ] == {}


async def test_finance_and_evidence_math(client):
    profiles = (await client.get("/fleet/profiles")).json()
    drone = {"model_id": "eyesee", "profile": {**profiles[0]["defaults"], "price_usd": 1200}}
    costs = dict(
        manual_hour=12,
        positions_hour=4,
        operator_hour=0,
        electricity_kwh=0,
        fixed=2,
        tariff=2,
        life_years=2,
        missions_year=100,
    )
    body = {**BODY, "drones": [drone, drone], "costs": costs}
    result = (await client.post(URL, json=body)).json()
    report = result["report"]
    assert report["manual_s"] == 7200 and report["manual_usd"] == 24
    assert report["operating_usd"] == 2 and report["full_cost_usd"] == 14
    assert report["break_even_usd"] == 1.75 and report["manual_unit_usd"] == 3
    assert report["unit_usd"] == 0.25 and report["roi_year1"] == pytest.approx(-1000 / 2400)
    assert report["annual_margin_usd"] == 1400 and report["capex_usd"] == 2400
    stock = (
        await client.post(
            "/inventory/simulate", json=dict(config=BODY["config"], scenario=BODY["scenario"])
        )
    ).json()
    for r in result["observations"]:
        read = r["observed"]
        if read:
            sku = stock["catalog"][read["sku"]]
            assert r["evidence"]["volume_m3"] == pytest.approx(
                sku["width"] * sku["depth"] * sku["height"] * read["packs"]
            )


@pytest.mark.parametrize(
    "override",
    [
        {"drones": []},
        {"locations": []},
        {"locations": ["IN01"]},
        {"sensor": {"error_pct": 101}},
        {"costs": {"positions_hour": 0}},
        {"rechecks": ["fake"]},
        {"mode": "other"},
    ],
)
async def test_invalid_missions(client, override):
    assert (await client.post(URL, json={**BODY, **override})).status_code == 422


async def test_mission_with_gates_and_patrol_tasks(client):
    body = {**BODY, "include_gates": True, "include_patrol": True}
    r = await client.post(URL, json=body)
    assert r.status_code == 200
    result = r.json()
    assert (await client.post(URL, json=body)).json() == result
    assert len(result["observations"]) == 8
    assert result["report"]["gate_checks"] == 4
    assert result["report"]["aisle_patrols"] == 2
    assert len(result["task_checks"]) == 6
    assert {c["location"] for c in result["task_checks"]} == {
        "IN01",
        "IN02",
        "OUT01",
        "OUT02",
        "AISLE-01",
        "AISLE-02",
    }
    # Rack observations remain approvable cleanly even when zone checks are enabled.
    approved = await client.post(
        POST, json={**body, "confirmed": True, "revision": 0, "selected": SLOTS}
    )
    assert approved.status_code == 200
    assert approved.json()["wms"]["revision"] == 1


async def test_mission_command_center_obstacles_and_rth_api(client):
    slots_3lvl = [
        "R01-L01-B01-S01",
        "R01-L02-B01-S01",
        "R01-L03-B01-S01",
        "R03-L01-B01-S01",
        "R03-L02-B01-S01",
        "R03-L03-B01-S01",
    ]
    body = dict(
        config=dict(racks=4, aisles=2, levels=3, bays=1),
        drones=[{"model_id": "eyesee"}, {"model_id": "logis"}],
        scenario=dict(seed=45, occupancy=75, discrepancies=12),
        locations=slots_3lvl,
        sensor=dict(unreadable_pct=0, error_pct=0, margin_pct=0),
        obstacles=[
            dict(id="OBS-01", aisle=2, kind="forklift", section="all"),
        ],
        interventions=[
            dict(at_s=5.0, action="rth", drone="D01"),
        ],
    )
    r = await client.post(URL, json=body)
    assert r.status_code == 200
    result = r.json()
    assert (await client.post(URL, json=body)).json() == result
    # Aisle 2 L01 & L02 blocked by forklift; Aisle 2 L03 + all Aisle 1 slots inspected!
    assert result["report"]["requested"] == 6
    assert result["report"]["blocked"] == 2
    assert result["report"]["positions"] == 4
    assert result["report"]["rth_count"] == 1
    assert {b["location"] for b in result["blocked_locations"]} == {
        "R03-L01-B01-S01",
        "R03-L02-B01-S01",
    }
    observed = {o["location"] for o in result["observations"]}
    assert observed == {
        "R01-L01-B01-S01",
        "R01-L02-B01-S01",
        "R01-L03-B01-S01",
        "R03-L03-B01-S01",
    }
    assert all(o["bay"] == 1 and o["slot"] == 1 for o in result["observations"])
    assert len(result["obstacles"]) == 1 and result["obstacles"][0]["forbid_overflight"] is False
    assert any(a["code"] == "rth_reassigned" for a in result["alerts"])
    # Blocked slots cannot be approved into WMS, while readable discrepancies still approve cleanly.
    bad_approve = await client.post(
        POST, json={**body, "confirmed": True, "revision": 0, "selected": ["R03-L01-B01-S01"]}
    )
    assert bad_approve.status_code == 422
    discrepant = [
        o["location"] for o in result["observations"] if o["finding"] not in ("match", "unreadable")
    ]
    if discrepant:
        ok_approve = await client.post(
            POST, json={**body, "confirmed": True, "revision": 0, "selected": discrepant}
        )
        assert ok_approve.status_code == 200

    # Verify include_level_1=False omits L01 cleanly at API level.
    l1_off = await client.post(URL, json={**BODY, "include_level_1": False})
    assert l1_off.status_code == 200
    l1_data = l1_off.json()
    assert l1_data["report"]["include_level_1"] is False
    assert l1_data["report"]["omitted_level_1"] == 4
    assert l1_data["report"]["positions"] == 4
    assert all(o["level"] == 2 for o in l1_data["observations"])


@pytest.mark.parametrize(
    "override",
    [
        {"obstacles": [{"id": "O1", "aisle": 9, "kind": "human"}]},
        {"obstacles": [{"id": "O1", "aisle": 1, "kind": "forklift", "start_s": 50, "end_s": 10}]},
        {"obstacles": [{"id": "O1", "aisle": 1, "kind": "forklift", "blocked_levels": [9]}]},
        {
            "obstacles": [
                {"id": "DUP", "aisle": 1, "kind": "human"},
                {"id": "DUP", "aisle": 2, "kind": "human"},
            ]
        },
        {"interventions": [{"at_s": 5, "action": "rth", "drone": "D99"}]},
    ],
)
async def test_invalid_command_center_payloads_rejected(client, override):
    assert (await client.post(URL, json={**BODY, **override})).status_code == 422
