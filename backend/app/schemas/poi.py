from typing import Literal

from pydantic import Field

from app.schemas.common import CamelModel


class PoiSearchRequest(CamelModel):
    keyword: str = Field(min_length=1, max_length=100)
    city: str | None = Field(default=None, max_length=50)
    limit: int = Field(default=5, ge=1, le=20)


class PoiCandidate(CamelModel):
    poi_id: str
    name: str
    address: str | None = None
    city: str | None = None
    longitude: float | None = None
    latitude: float | None = None
    category: str | None = None


class PoiSearchResponse(CamelModel):
    candidates: list[PoiCandidate]


class ReverseGeocodeRequest(CamelModel):
    longitude: float = Field(ge=-180, le=180)
    latitude: float = Field(ge=-90, le=90)
    coordinate_system: Literal["GCJ-02"] = "GCJ-02"


class ReverseGeocodeResponse(CamelModel):
    place_name: str
    address: str | None = None
    city: str | None = None
    district: str | None = None
