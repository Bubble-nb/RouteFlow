from app.schemas.common import TransportMode
from app.schemas.poi import PoiCandidate
from app.schemas.routing import RouteSegmentRequest, RouteSegmentResponse


def test_route_request_parses_camel_case() -> None:
    request = RouteSegmentRequest.model_validate(
        {
            "origin": {"longitude": 108.9, "latitude": 34.2},
            "destination": {"longitude": 108.95, "latitude": 34.25},
            "mode": "walking",
            "city": "西安",
        }
    )
    assert request.mode is TransportMode.walking
    assert request.origin.coordinate_system == "GCJ-02"


def test_route_response_uses_camel_case() -> None:
    response = RouteSegmentResponse(
        distance_meters=1200,
        duration_seconds=900,
        polyline=[{"longitude": 108.9, "latitude": 34.2}],
        mode=TransportMode.walking,
        calculated_at="2026-11-29T10:00:00Z",
    )
    data = response.model_dump(by_alias=True, mode="json")
    assert data["distanceMeters"] == 1200
    assert data["durationSeconds"] == 900
    assert data["polyline"][0]["coordinateSystem"] == "GCJ-02"
    assert data["calculatedAt"] == "2026-11-29T10:00:00Z"


def test_route_rejects_non_gcj_or_out_of_range_coordinates() -> None:
    import pytest
    from pydantic import ValidationError

    with pytest.raises(ValidationError):
        RouteSegmentRequest(
            origin={"longitude": 200, "latitude": 34.2},
            destination={"longitude": 108.9, "latitude": 34.2},
            mode=TransportMode.walking,
        )
    with pytest.raises(ValidationError):
        RouteSegmentRequest(
            origin={
                "longitude": 108.9,
                "latitude": 34.2,
                "coordinateSystem": "WGS84",
            },
            destination={"longitude": 109.0, "latitude": 34.3},
            mode=TransportMode.walking,
        )


def test_poi_candidate_uses_poi_id_alias() -> None:
    candidate = PoiCandidate(poi_id="B0FF", name="钟楼")
    assert candidate.model_dump(by_alias=True, mode="json")["poiId"] == "B0FF"
