from typing import Any

from fastapi import APIRouter

from app.utils.errors import AppError
from app.utils.response import ok

router = APIRouter(tags=["amap-integration"])


@router.get("/amap/capabilities")
async def capabilities() -> dict[str, Any]:
    """Non-sensitive capability report.

    MCP personal-map / city-roadbook creation remains disabled until the real
    tool contract, key authorization and App evidence are verified.
    """
    return ok(
        {
            "uriNavigation": True,
            "uriMultiMarker": False,
            "personalMapLink": False,
            "cityRoadbookTemplate": False,
            "externalMapUpdate": False,
            "externalMapReadback": False,
            "verification": {
                "uriNavigation": "documented_manual_required",
                "personalMapLink": "blocked_unverified_contract",
                "cityRoadbookTemplate": "unknown",
            },
        }
    )


@router.post("/amap/personal-map")
async def personal_map_disabled() -> dict[str, Any]:
    raise AppError(
        "CAPABILITY_DISABLED",
        "高德专属地图导入尚未通过真实工具契约、授权与真机验收，当前保持关闭。",
        status_code=503,
    )
