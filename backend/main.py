import logging
from dataclasses import asdict
from time import perf_counter

from fastapi import FastAPI, HTTPException
from pydantic import BaseModel, ConfigDict, Field, FiniteFloat, field_validator

from backend.application.fleet import DroneSetup, FleetTrial
from backend.application.planner import LayoutPlanner
from backend.application.profiles import CATALOG, MODELS
from backend.application.stock import Scenario, simulate
from backend.domain.fleet import FlightProfile, Tier
from backend.domain.inventory import Action, Movement, StockError
from backend.domain.warehouse import LayoutError, WarehouseConfig

app = FastAPI(title="Warehouse planner", version="0.1.0")
logger = logging.getLogger("uvicorn.error")


class Point(BaseModel):
    model_config = ConfigDict(extra="forbid")
    x: FiniteFloat
    y: FiniteFloat


class PlanRequest(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)
    config: WarehouseConfig
    moves: dict[str, Point] = Field(default_factory=dict, max_length=256)

    @field_validator("config", mode="before")
    @classmethod
    def check_keys(cls, value):
        if isinstance(value, dict) and (
            value.keys() - WarehouseConfig.__dataclass_fields__.keys()
            or any(isinstance(v, bool) for v in value.values())
        ):
            raise ValueError("Unexpected configuration field or boolean")
        return value


@app.get("/health")
def health():
    return {"status": "ok"}


def build_plan(request: PlanRequest):
    try:
        moves = {key: (point.x, point.y) for key, point in request.moves.items()}
        return LayoutPlanner(request.config).generate(moves)
    except LayoutError as exc:
        raise HTTPException(status_code=422, detail=exc.detail) from exc


@app.post("/warehouses")
def generate(request: PlanRequest):
    start = perf_counter()
    plan = build_plan(request)
    logger.info(
        "event=generated racks=%s positions=%s moves=%s duration_ms=%.2f",
        len(plan.racks),
        plan.positions,
        len(request.moves),
        (perf_counter() - start) * 1000,
    )
    return asdict(plan)


class ScenarioInput(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    seed: int = Field(ge=0, le=2_147_483_647)
    occupancy: int = Field(ge=0, le=100)
    discrepancies: int = Field(ge=0, le=50_000)


class MovementInput(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    action: Action
    source: str = Field(max_length=32)
    destination: str = Field(max_length=32)
    post_wms: bool
    sku: str = Field(default="", max_length=32)
    packs: int = Field(default=0, ge=0, le=1000)


class StockRequest(PlanRequest):
    scenario: ScenarioInput
    commands: list[MovementInput] = Field(default_factory=list, max_length=1000)


@app.post("/inventory/simulate")
def inventory(request: StockRequest):
    """Replay a scenario without accepting client-supplied stock or changing shared state."""
    plan = build_plan(request)
    try:
        result = simulate(
            plan,
            Scenario(**request.scenario.model_dump()),
            [Movement(**cmd.model_dump()) for cmd in request.commands],
        )
    except StockError as exc:
        raise HTTPException(
            status_code=422, detail={"code": exc.code, "location": exc.location}
        ) from exc
    logger.info(
        "event=stock_replay seed=%s commands=%s discrepancies=%s",
        request.scenario.seed,
        len(request.commands),
        len(result["differences"]),
    )
    return result


class ProfileInput(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    energy_wh: FiniteFloat = Field(ge=1, le=5000)
    endurance_min: FiniteFloat = Field(ge=1, le=240)
    charge_min: FiniteFloat = Field(ge=1, le=1440)
    speed_m_s: FiniteFloat = Field(ge=0.05, le=20)
    climb_m_s: FiniteFloat = Field(ge=0.05, le=10)
    reserve_pct: FiniteFloat = Field(ge=0, le=95)
    price_usd: FiniteFloat | None = Field(default=None, ge=0, le=10_000_000)
    scenario_tier: Tier | None = None


class UnitInput(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    model_id: str
    profile: ProfileInput | None = None
    initial_pct: FiniteFloat = Field(default=100, ge=0, le=100)
    enabled: bool = True

    @field_validator("model_id")
    @classmethod
    def supported_model(cls, value):
        if value not in MODELS:
            raise ValueError("unknown_model")
        return value

    def setup(self):
        profile = (
            FlightProfile(**self.profile.model_dump())
            if self.profile
            else MODELS[self.model_id].defaults
        )
        return DroneSetup(self.model_id, profile, self.initial_pct, self.enabled)


class FleetRequest(PlanRequest):
    drones: list[UnitInput] = Field(max_length=100)


@app.get("/fleet/profiles")
def fleet_profiles():
    return [asdict(model) for model in CATALOG]


@app.post("/fleet/simulate")
def simulate_fleet(request: FleetRequest):
    if len(request.drones) != request.config.drones:
        raise HTTPException(status_code=422, detail={"code": "fleet_count"})
    plan = build_plan(request)
    result = FleetTrial(plan, [drone.setup() for drone in request.drones]).run()
    logger.info(
        "event=fleet_trial drones=%s stations=%s duration_s=%s",
        len(request.drones),
        len(plan.stations),
        result["duration_s"],
    )
    return result
