from datetime import datetime, timezone
from typing import Any

from fastapi import APIRouter, Request

from app.schemas.routing import RouteSegmentRequest, RouteSegmentResponse
from app.services.amap.routing import plan_segment
from app.utils.response import ok

router = APIRouter(tags=["routing"])


@router.post("/routing/segment")
async def route_segment(payload: RouteSegmentRequest, request: Request) -> dict[str, Any]:
    client = request.app.state.amap
    result = await plan_segment(client, payload)

    response = RouteSegmentResponse(
        distance_meters=result["distance_meters"],
        duration_seconds=result["duration_seconds"],
        polyline=result["polyline"],
        mode=payload.mode,
        status="ready",
        transit_segments=result.get("transit_segments"),
        calculated_at=datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"),
    )
    return ok(response.model_dump(by_alias=True, mode="json"))
