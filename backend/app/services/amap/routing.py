from __future__ import annotations

from typing import Any

from app.schemas.common import TransportMode
from app.schemas.routing import RouteSegmentRequest
from app.services.amap.client import AmapClient
from app.services.amap.parsers import parse_bicycling, parse_transit, parse_v3_path
from app.utils.errors import AppError


def _coord(longitude: float, latitude: float) -> str:
    return f"{longitude:.6f},{latitude:.6f}"


async def plan_segment(
    client: AmapClient,
    payload: RouteSegmentRequest,
) -> dict[str, Any]:
    origin = _coord(payload.origin.longitude, payload.origin.latitude)
    destination = _coord(payload.destination.longitude, payload.destination.latitude)

    if payload.mode == TransportMode.walking:
        data = await client.get(
            "/v3/direction/walking",
            {"origin": origin, "destination": destination},
        )
        return parse_v3_path(data)

    if payload.mode == TransportMode.driving:
        data = await client.get(
            "/v3/direction/driving",
            {
                "origin": origin,
                "destination": destination,
                "extensions": "all",
                "strategy": "0",
            },
        )
        return parse_v3_path(data)

    if payload.mode == TransportMode.cycling:
        data = await client.get(
            "/v4/direction/bicycling",
            {"origin": origin, "destination": destination},
            check_status=False,
        )
        return parse_bicycling(data)

    if payload.mode == TransportMode.transit:
        if not payload.city:
            raise AppError(
                "ROUTE_CITY_REQUIRED",
                "公交路径规划需要城市",
                status_code=400,
            )
        data = await client.get(
            "/v3/direction/transit/integrated",
            {
                "origin": origin,
                "destination": destination,
                "city": payload.city,
                "extensions": "all",
                "strategy": "0",
            },
        )
        return parse_transit(data)

    raise AppError("INVALID_MODE", "不支持的交通方式", status_code=400)
