from typing import Literal

from pydantic import Field

from app.schemas.common import CamelModel, TransportMode


class OptimizeStopInput(CamelModel):
    id: str = Field(min_length=1, max_length=100)
    name: str = Field(min_length=1, max_length=200)
    longitude: float
    latitude: float
    arrival_time: str | None = Field(default=None, max_length=10)
    stay_minutes: int | None = Field(default=None, ge=0, le=24 * 60)
    order_locked: bool = False
    time_locked: bool = False
    required: bool = False
    optional: bool = False


class OptimizeRequest(CamelModel):
    stops: list[OptimizeStopInput] = Field(min_length=2, max_length=15)
    mode: TransportMode = TransportMode.walking
    objective: Literal["distance", "time"] = "distance"
    city: str | None = Field(default=None, max_length=50)
    fixed_start: bool = True
    fixed_end: bool = True
    respect_time_constraints: bool = True


class OptimizeOrderStop(CamelModel):
    id: str
    name: str
    position: int = Field(ge=1)


class OptimizeTotals(CamelModel):
    distance_meters: int | None = None
    duration_seconds: int | None = None


class OptimizeConstraint(CamelModel):
    type: str
    stop_id: str | None = None
    satisfied: bool
    message: str


class OptimizeResult(CamelModel):
    objective: Literal["distance", "time"]
    mode: TransportMode
    original_order: list[OptimizeOrderStop]
    optimized_order: list[OptimizeOrderStop]
    original: OptimizeTotals
    optimized: OptimizeTotals
    saved_distance_meters: int | None = None
    saved_duration_seconds: int | None = None
    improved: bool
    feasible: bool
    reason: str | None = None
    constraints: list[OptimizeConstraint] = Field(default_factory=list)
    warnings: list[str] = Field(default_factory=list)
    matrix_source: str = "incomplete"
    algorithm: str = "nearest-neighbor+2-opt"
