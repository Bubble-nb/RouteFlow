from typing import Any

from fastapi import APIRouter

from app.config import get_settings
from app.utils.response import ok

router = APIRouter(tags=["health"])


@router.get("/health")
async def health() -> dict[str, Any]:
    settings = get_settings()
    return ok(
        {
            "status": "ok",
            "version": settings.app_version,
            "amapConfigured": settings.amap_configured,
            "amapSecurityConfigured": settings.amap_security_configured,
            "aiConfigured": settings.ai_configured,
            "aiVisionConfigured": settings.ai_configured and settings.ai_supports_vision,
            "maxFileSizeMb": settings.max_file_size_mb,
            "maxUploadTotalMb": settings.max_upload_total_mb,
            "maxUploadFiles": settings.max_upload_files,
        }
    )
