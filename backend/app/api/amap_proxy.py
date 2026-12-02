from __future__ import annotations

from typing import Any

import httpx
from fastapi import APIRouter, Request, Response

from app.config import get_settings
from app.utils.errors import AppError

router = APIRouter(tags=["amap-proxy"])

# Only AMap REST paths used by the JS API 2.0 are proxied. This is not an
# open proxy: anything outside these prefixes is rejected.
ALLOWED_PREFIXES = ("v3/", "v4/", "v5/")


@router.api_route("/_AmapService/{path:path}", methods=["GET", "POST"])
async def amap_service_proxy(path: str, request: Request) -> Response:
    settings = get_settings()

    if not settings.amap_security_js_code:
        raise AppError(
            "AMAP_SECURITY_NOT_CONFIGURED",
            "未配置高德 JS API 安全密钥",
            status_code=503,
        )

    if path.startswith("v4/map/styles"):
        upstream_url = f"{settings.amap_js_base}/{path}"
    elif path.startswith(ALLOWED_PREFIXES):
        upstream_url = f"{settings.amap_web_service_base}/{path}"
    else:
        raise AppError(
            "AMAP_PROXY_PATH_DENIED",
            "不允许的代理路径",
            status_code=403,
        )

    params: dict[str, Any] = dict(request.query_params)
    params["jscode"] = settings.amap_security_js_code

    headers: dict[str, str] = {}
    content_type = request.headers.get("content-type")
    if content_type:
        headers["content-type"] = content_type

    body = await request.body() if request.method == "POST" else None

    try:
        async with httpx.AsyncClient(
            timeout=settings.amap_timeout_seconds,
            trust_env=False,
        ) as client:
            upstream = await client.request(
                request.method,
                upstream_url,
                params=params,
                content=body,
                headers=headers,
            )
    except httpx.HTTPError as exc:
        raise AppError(
            "AMAP_PROXY_FAILED",
            "高德代理请求失败",
            retryable=True,
            status_code=502,
        ) from exc

    return Response(
        content=upstream.content,
        status_code=upstream.status_code,
        media_type=upstream.headers.get("content-type"),
    )
