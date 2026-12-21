import logging
from dataclasses import asdict
from time import perf_counter

from fastapi import FastAPI, HTTPException
from pydantic import BaseModel, ConfigDict, Field, FiniteFloat, field_validator

from backend.application.planner import LayoutPlanner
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


@app.post("/warehouses")
def generate(request: PlanRequest):
    start = perf_counter()
    try:
        moves = {key: (point.x, point.y) for key, point in request.moves.items()}
        plan = LayoutPlanner(request.config).generate(moves)
    except LayoutError as exc:
        raise HTTPException(status_code=422, detail=exc.detail) from exc
    logger.info(
        "event=generated racks=%s positions=%s moves=%s duration_ms=%.2f",
        len(plan.racks),
        plan.positions,
        len(moves),
        (perf_counter() - start) * 1000,
    )
    return asdict(plan)
