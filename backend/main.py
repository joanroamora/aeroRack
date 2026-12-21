import logging
from dataclasses import asdict
from time import perf_counter

from fastapi import FastAPI, HTTPException
from pydantic import BaseModel, ConfigDict, Field, FiniteFloat, field_validator

from backend.application.planner import LayoutPlanner
from backend.application.stock import Scenario, simulate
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
