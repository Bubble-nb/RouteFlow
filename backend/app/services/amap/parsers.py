from __future__ import annotations

from typing import Any

from app.utils.errors import AppError


def _to_int(value: Any) -> int:
    try:
        return int(float(value or 0))
    except (TypeError, ValueError):
        return 0


def parse_polyline(raw: Any) -> list[dict[str, float]]:
    """Parse AMap's "lng,lat;lng,lat" string into GCJ-02 points.

    Malformed pairs and the (0, 0) placeholder are dropped. No coordinates are
    ever invented when the upstream string is missing.
    """

    if not isinstance(raw, str) or not raw:
        return []

    points: list[dict[str, float]] = []
    for pair in raw.split(";"):
        parts = pair.split(",")
        if len(parts) < 2:
            continue
        try:
            longitude = float(parts[0])
            latitude = float(parts[1])
        except ValueError:
            continue
        if longitude == 0 and latitude == 0:
            continue
        points.append({"longitude": longitude, "latitude": latitude})
    return points


def dedupe_points(points: list[dict[str, float]]) -> list[dict[str, float]]:
    result: list[dict[str, float]] = []
    for point in points:
        if not result or point != result[-1]:
            result.append(point)
    return result


def parse_v3_path(data: dict[str, Any]) -> dict[str, Any]:
    paths = (data.get("route") or {}).get("paths") or []
    if not paths:
        raise AppError("ROUTE_NOT_FOUND", "未找到可用路线", status_code=404)

    path = paths[0]
    polyline: list[dict[str, float]] = []
    for step in path.get("steps") or []:
        polyline.extend(parse_polyline(step.get("polyline")))

    return {
        "distance_meters": _to_int(path.get("distance")),
        "duration_seconds": _to_int(path.get("duration")),
        "polyline": dedupe_points(polyline),
    }


def parse_bicycling(data: dict[str, Any]) -> dict[str, Any]:
    if str(data.get("errcode")) != "0":
        raise AppError(
            "ROUTE_NOT_FOUND",
            f"未找到可用骑行路线（{data.get('errmsg') or '高德未返回路线'}）",
            status_code=404,
        )

    paths = (data.get("data") or {}).get("paths") or []
    if not paths:
        raise AppError("ROUTE_NOT_FOUND", "未找到可用骑行路线", status_code=404)

    path = paths[0]
    polyline: list[dict[str, float]] = []
    for step in path.get("steps") or []:
        polyline.extend(parse_polyline(step.get("polyline")))

    return {
        "distance_meters": _to_int(path.get("distance")),
        "duration_seconds": _to_int(path.get("duration")),
        "polyline": dedupe_points(polyline),
    }


def parse_transit(data: dict[str, Any]) -> dict[str, Any]:
    transits = (data.get("route") or {}).get("transits") or []
    if not transits:
        raise AppError("ROUTE_NOT_FOUND", "未找到可用公交路线", status_code=404)

    transit = transits[0]
    polyline: list[dict[str, float]] = []
    segments: list[dict[str, Any]] = []
    distance = 0

    for segment in transit.get("segments") or []:
        walking = segment.get("walking") or {}
        walk_steps = walking.get("steps") or []
        walk_distance = _to_int(walking.get("distance")) or sum(
            _to_int(step.get("distance")) for step in walk_steps
        )
        walk_duration = _to_int(walking.get("duration")) or sum(
            _to_int(step.get("duration")) for step in walk_steps
        )
        for step in walk_steps:
            polyline.extend(parse_polyline(step.get("polyline")))
        if walk_distance:
            distance += walk_distance
            segments.append(
                {
                    "type": "walk",
                    "line_name": None,
                    "distance_meters": walk_distance,
                    "duration_seconds": walk_duration or None,
                }
            )

        bus = segment.get("bus") or {}
        buslines = bus.get("buslines") or []
        if buslines:
            line = buslines[0]
            line_distance = _to_int(line.get("distance"))
            distance += line_distance
            polyline.extend(parse_polyline(line.get("polyline")))
            segments.append(
                {
                    "type": "bus",
                    "line_name": line.get("name"),
                    "distance_meters": line_distance,
                    "duration_seconds": _to_int(line.get("duration")) or None,
                }
            )

        railway = segment.get("railway") or {}
        if railway:
            railway_distance = _to_int(railway.get("distance"))
            distance += railway_distance
            segments.append(
                {
                    "type": "railway",
                    "line_name": railway.get("name"),
                    "distance_meters": railway_distance,
                    "duration_seconds": None,
                }
            )

    return {
        "distance_meters": distance,
        "duration_seconds": _to_int(transit.get("duration")),
        "polyline": dedupe_points(polyline),
        "transit_segments": segments,
    }
