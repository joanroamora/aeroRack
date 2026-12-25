import logging
from dataclasses import asdict
from time import perf_counter
from typing import Literal

from fastapi import FastAPI, HTTPException
from pydantic import BaseModel, ConfigDict, Field, FiniteFloat, field_validator

from backend.application.fleet import DroneSetup, FleetTrial
from backend.application.mission import Economics, approve, inspect
from backend.application.planner import LayoutPlanner
from backend.application.profiles import CATALOG, MODELS
from backend.application.stock import Adjustment, Scenario, replay, simulate, snapshot
from backend.domain.command import (
    AisleSection,
    Intervention,
    InterventionAction,
    Obstacle3D,
    ObstacleKind,
)
from backend.domain.fleet import FlightProfile, TaskType, Tier
from backend.domain.hardware import HardwareUsage
from backend.domain.inspection import SensorSettings
from backend.domain.inventory import Action, Movement, StockError, WMSRecord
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


class RecordInput(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    id: str = Field(pattern=r"^PL-[0-9]{6,7}$")
    sku: str = Field(max_length=32)
    barcode: str = Field(pattern=r"^[0-9]{13}$")
    packs: int = Field(ge=1, le=1000)


class AdjustmentInput(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    after: int = Field(ge=0, le=1000)
    revision: int = Field(ge=0)
    approved: bool
    changes: dict[str, RecordInput | None] = Field(min_length=1, max_length=5000)

    def command(self):
        return Adjustment(
            self.after,
            self.revision,
            self.approved,
            {k: WMSRecord(**v.model_dump()) if v else None for k, v in self.changes.items()},
        )


class StockRequest(PlanRequest):
    scenario: ScenarioInput
    commands: list[MovementInput] = Field(default_factory=list, max_length=1000)
    adjustments: list[AdjustmentInput] = Field(default_factory=list, max_length=1000)


@app.post("/inventory/simulate")
def inventory(request: StockRequest):
    """Replay a scenario without accepting client-supplied stock or changing shared state."""
    plan = build_plan(request)
    try:
        result = simulate(
            plan,
            Scenario(**request.scenario.model_dump()),
            [Movement(**cmd.model_dump()) for cmd in request.commands],
            [adj.command() for adj in request.adjustments],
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


class UsageInput(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    battery_cycles: int = Field(default=0, ge=0, le=2000)
    flight_hours: FiniteFloat = Field(default=0.0, ge=0, le=10000)
    propeller_hours: FiniteFloat = Field(default=0.0, ge=0, le=2000)
    sensor_hours: FiniteFloat = Field(default=0.0, ge=0, le=10000)
    ambient_c: FiniteFloat = Field(default=22.0, ge=-10, le=50)


class UnitInput(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    model_id: str
    profile: ProfileInput | None = None
    initial_pct: FiniteFloat = Field(default=100, ge=0, le=100)
    enabled: bool = True
    task: TaskType = "rack_inspection"
    usage: UsageInput | None = None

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
        usage = HardwareUsage(**self.usage.model_dump()) if self.usage else HardwareUsage()
        return DroneSetup(self.model_id, profile, self.initial_pct, self.enabled, self.task, usage)


class FleetRequest(PlanRequest):
    drones: list[UnitInput] = Field(max_length=100)
    include_level_1: bool = Field(default=True, strict=True)


class SensorInput(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    unreadable_pct: FiniteFloat = Field(default=2, ge=0, le=100)
    error_pct: FiniteFloat = Field(default=1, ge=0, le=100)
    margin_pct: FiniteFloat = Field(default=5, ge=0, le=50)


class CostInput(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    manual_hour: FiniteFloat = Field(default=10, ge=0, le=1000000)
    positions_hour: FiniteFloat = Field(default=60, ge=0.01, le=1000000)
    operator_hour: FiniteFloat = Field(default=15, ge=0, le=1000000)
    electricity_kwh: FiniteFloat = Field(default=0.2, ge=0, le=1000000)
    fixed: FiniteFloat = Field(default=0, ge=0, le=10000000)
    tariff: FiniteFloat = Field(default=1, ge=0, le=1000000)
    missions_year: int = Field(default=100, ge=1, le=100000)
    life_years: int = Field(default=3, ge=1, le=100)


class ObstacleInput(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    id: str = Field(min_length=1, max_length=32)
    aisle: int = Field(ge=1, le=64)
    kind: ObstacleKind
    section: AisleSection = "all"
    blocked_levels: list[int] | None = Field(default=None, max_length=64)
    start_s: FiniteFloat = Field(default=0.0, ge=0, le=86400)
    end_s: FiniteFloat | None = Field(default=None, gt=0, le=86400)


class InterventionInput(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    at_s: FiniteFloat = Field(ge=0, le=86400)
    action: InterventionAction
    drone: str = Field(pattern=r"^D[0-9]{2,3}$")


class MissionRequest(StockRequest):
    drones: list[UnitInput] = Field(min_length=1, max_length=100)
    locations: list[str] = Field(min_length=1, max_length=5000)
    rechecks: list[str] = Field(default_factory=list, max_length=1000)
    sensor: SensorInput = Field(default_factory=SensorInput)
    costs: CostInput = Field(default_factory=CostInput)
    mode: Literal["auto", "review", "debug"] = "auto"
    include_gates: bool = False
    include_patrol: bool = False
    include_level_1: bool = Field(default=True, strict=True)
    obstacles: list[ObstacleInput] = Field(default_factory=list, max_length=64)
    interventions: list[InterventionInput] = Field(default_factory=list, max_length=64)


class ApprovalRequest(MissionRequest):
    confirmed: bool = Field(strict=True)
    revision: int = Field(ge=0, strict=True)
    selected: list[str] = Field(min_length=1, max_length=5000)


def execute_mission(request: MissionRequest):
    if len(request.drones) != request.config.drones:
        raise HTTPException(status_code=422, detail={"code": "fleet_count"})
    plan = build_plan(request)
    scenario = Scenario(**request.scenario.model_dump())
    adjustments = [a.command() for a in request.adjustments]
    try:
        seen_obs: set[str] = set()
        obstacles = []
        for item in request.obstacles:
            if item.id in seen_obs:
                raise StockError("obstacle", item.id)
            seen_obs.add(item.id)
            obstacles.append(
                Obstacle3D.create(
                    obstacle_id=item.id,
                    aisle=item.aisle,
                    kind=item.kind,
                    config=plan.config,
                    section=item.section,
                    blocked_levels=item.blocked_levels,
                    start_s=item.start_s,
                    end_s=item.end_s,
                )
            )
        interventions = [
            Intervention.create(at_s=cmd.at_s, action=cmd.action, drone=cmd.drone)
            for cmd in request.interventions
        ]
        ledger = replay(
            plan, scenario, [Movement(**c.model_dump()) for c in request.commands], adjustments
        )
        result = inspect(
            plan,
            ledger,
            [d.setup() for d in request.drones],
            request.locations,
            request.rechecks,
            scenario.seed,
            SensorSettings(**request.sensor.model_dump()),
            Economics(**request.costs.model_dump()),
            request.include_gates,
            request.include_patrol,
            obstacles,
            interventions,
            request.include_level_1,
        )
        logger.info(
            "event=mission mode=%s positions=%d readings=%d simulated_s=%.2f",
            request.mode,
            len(request.locations),
            len(result["observations"]),
            result["report"]["duration_s"],
        )
        if isinstance(request, ApprovalRequest):
            if (
                not request.confirmed
                or request.revision != ledger.wms.revision
                or len(adjustments) >= 1000
            ):
                raise StockError("stale")
            adjustments.append(approve(ledger, result, request.selected))
            return snapshot(ledger, scenario, adjustments)
        return result
    except StockError as exc:
        raise HTTPException(
            status_code=422, detail={"code": exc.code, "location": exc.location}
        ) from exc


@app.post("/missions/simulate")
def simulate_mission(request: MissionRequest):
    return execute_mission(request)


@app.post("/missions/approve")
def approve_mission(request: ApprovalRequest):
    return execute_mission(request)


@app.get("/fleet/profiles")
def fleet_profiles():
    return [asdict(model) for model in CATALOG]


@app.post("/fleet/simulate")
def simulate_fleet(request: FleetRequest):
    if len(request.drones) != request.config.drones:
        raise HTTPException(status_code=422, detail={"code": "fleet_count"})
    plan = build_plan(request)
    result = FleetTrial(
        plan,
        [drone.setup() for drone in request.drones],
        include_level_1=request.include_level_1,
    ).run()
    logger.info(
        "event=fleet_trial drones=%s stations=%s duration_s=%s",
        len(request.drones),
        len(plan.stations),
        result["duration_s"],
    )
    return result
