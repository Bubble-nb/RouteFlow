import pytest

from app.services.amap.parsers import (
    parse_bicycling,
    parse_polyline,
    parse_transit,
    parse_v3_path,
)
from app.utils.errors import AppError


def test_parse_polyline_drops_bad_pairs() -> None:
    raw = "108.9,34.2;bad;0,0;108.95,34.25;"
    assert parse_polyline(raw) == [
        {"longitude": 108.9, "latitude": 34.2},
        {"longitude": 108.95, "latitude": 34.25},
    ]


def test_parse_polyline_handles_missing() -> None:
    assert parse_polyline(None) == []
    assert parse_polyline("") == []


def test_parse_v3_path() -> None:
    data = {
        "route": {
            "paths": [
                {
                    "distance": "1200",
                    "duration": "900",
                    "steps": [{"polyline": "108.9,34.2;108.95,34.25"}],
                }
            ]
        }
    }
    result = parse_v3_path(data)
    assert result["distance_meters"] == 1200
    assert result["duration_seconds"] == 900
    assert len(result["polyline"]) == 2


def test_parse_v3_path_without_route() -> None:
    with pytest.raises(AppError) as exc:
        parse_v3_path({"route": {"paths": []}})
    assert exc.value.code == "ROUTE_NOT_FOUND"


def test_parse_bicycling_uses_data_paths() -> None:
    data = {
        "errcode": 0,
        "errmsg": "OK",
        "data": {
            "paths": [
                {
                    "distance": 2400,
                    "duration": 600,
                    "steps": [{"polyline": "108.9,34.2;108.91,34.21"}],
                }
            ]
        },
    }
    result = parse_bicycling(data)
    assert result["distance_meters"] == 2400
    assert result["duration_seconds"] == 600


def test_parse_transit_segments() -> None:
    data = {
        "route": {
            "transits": [
                {
                    "duration": "1800",
                    "segments": [
                        {
                            "walking": {
                                "distance": "300",
                                "duration": "240",
                                "steps": [{"polyline": "108.9,34.2;108.91,34.21"}],
                            }
                        },
                        {
                            "bus": {
                                "buslines": [
                                    {
                                        "name": "地铁2号线",
                                        "distance": "5000",
                                        "duration": "900",
                                        "polyline": "108.91,34.21;108.95,34.25",
                                    }
                                ]
                            }
                        },
                    ],
                }
            ]
        }
    }
    result = parse_transit(data)
    assert result["distance_meters"] == 5300
    assert result["duration_seconds"] == 1800
    assert len(result["transit_segments"]) == 2
    assert result["transit_segments"][1]["line_name"] == "地铁2号线"


def test_parse_transit_without_route() -> None:
    with pytest.raises(AppError) as exc:
        parse_transit({"route": {"transits": []}})
    assert exc.value.code == "ROUTE_NOT_FOUND"


def test_long_location_label_does_not_become_the_city() -> None:
    from app.services.parsers.markdown import parse_markdown

    long_location = "地点：" + "地铁站旁的清代皇家寺院，" * 12
    plan = parse_markdown(f"Day 1\n{long_location}\n09:00 雍和宫\n")
    assert plan.cities == []
    for day in plan.days:
        assert day.city is None
        for stop in day.stops:
            assert stop.city is None

    explicit = parse_markdown("目的地城市：北京\nDay 1\n09:00 雍和宫\n")
    assert explicit.cities == ["北京"]
    assert explicit.days[0].stops[0].city == "北京"
