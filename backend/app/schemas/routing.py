from pydantic import Field

from app.schemas.common import CamelModel, Coordinate, TransportMode


class RouteSegmentRequest(CamelModel):
    origin: Coordinate
    destination: Coordinate
    mode: TransportMode
    city: str | None = Field(default=None, max_length=50)


class TransitSegment(CamelModel):
    type: str
    line_name: str | None = None
    distance_meters: int | None = None
    duration_seconds: int | None = None


class RouteSegmentResponse(CamelModel):
    distance_meters: int
    duration_seconds: int
    polyline: list[Coordinate]
    mode: TransportMode
    status: str = "ready"
    transit_segments: list[TransitSegment] | None = None
    calculated_at: str
