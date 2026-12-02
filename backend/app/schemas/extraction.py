from enum import Enum

from pydantic import Field

from app.schemas.common import CamelModel, TransportMode


class InformationSource(str, Enum):
    explicit = "explicit"
    inferred = "inferred"
    user_confirmed = "user_confirmed"


class ExtractStop(CamelModel):
    """A place mentioned in the source. Coordinates are intentionally absent.

    POI matching happens after extraction, against AMap; the extractor must
    never invent a POI id or coordinate.
    """

    original_name: str = Field(min_length=1, max_length=200)
    name: str = Field(min_length=1, max_length=200)
    city: str | None = Field(default=None, max_length=80)
    address: str | None = Field(default=None, max_length=300)
    arrival_time: str | None = Field(default=None, max_length=10)
    stay_minutes: int | None = Field(default=None, ge=0, le=24 * 60)
    # AI output may use null for unknown fields; normalization fills defaults.
    transport_to_next: TransportMode | None = TransportMode.unknown
    required: bool | None = False
    optional: bool | None = False
    order: int | None = Field(default=0, ge=0)
    information_source: InformationSource | None = InformationSource.explicit
    notes: str | None = ""
    source_text: str | None = None


class ExtractDay(CamelModel):
    day_number: int = Field(ge=1)
    date: str | None = Field(default=None, max_length=10)
    title: str | None = ""
    city: str | None = Field(default=None, max_length=80)
    stops: list[ExtractStop] = Field(default_factory=list)
    notes: str | None = ""


class ExtractDocument(CamelModel):
    name: str
    type: str
    size: int | None = None


class ExtractPlan(CamelModel):
    title: str | None = "我的行程"
    cities: list[str] = Field(default_factory=list)
    start_date: str | None = Field(default=None, max_length=10)
    end_date: str | None = Field(default=None, max_length=10)
    days: list[ExtractDay] = Field(default_factory=list)
    unassigned_stops: list[ExtractStop] = Field(default_factory=list)
    warnings: list[str] = Field(default_factory=list)
    conflicts: list[str] = Field(default_factory=list)
    source: str = "local"
    documents: list[ExtractDocument] = Field(default_factory=list)
