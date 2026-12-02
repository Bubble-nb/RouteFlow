from enum import Enum
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field
from pydantic.alias_generators import to_camel


class CamelModel(BaseModel):
    """Camel-case JSON on the wire, snake_case in Python."""

    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True)


class TransportMode(str, Enum):
    walking = "walking"
    cycling = "cycling"
    driving = "driving"
    transit = "transit"
    unknown = "unknown"


class Coordinate(CamelModel):
    longitude: float = Field(ge=-180, le=180)
    latitude: float = Field(ge=-90, le=90)
    coordinate_system: Literal["GCJ-02"] = "GCJ-02"
