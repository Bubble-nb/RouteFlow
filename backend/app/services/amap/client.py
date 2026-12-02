from __future__ import annotations

import asyncio
import logging
from typing import Any

import httpx

from app.config import get_settings
from app.utils.errors import AppError, map_amap_error

logger = logging.getLogger(__name__)


class AmapClient:
    """Thin async wrapper around the AMap Web Service API.

    The key is only ever sent from the backend. Request parameters are not
    logged; only the path, status and infocode are.
    """

    def __init__(self) -> None:
        settings = get_settings()
        self.settings = settings
        # AMap is reached directly. Do not inherit HTTP(S)_PROXY from the
        # shell: a local proxy that is not running makes every POI/route call
        # fail with AMAP_UNREACHABLE even though the AMap service is healthy.
        self._client = httpx.AsyncClient(
            base_url=settings.amap_web_service_base,
            timeout=settings.amap_timeout_seconds,
            trust_env=False,
        )
        self._semaphore = asyncio.Semaphore(settings.amap_max_concurrency)

    async def close(self) -> None:
        await self._client.aclose()

    async def get(
        self,
        path: str,
        params: dict[str, Any],
        *,
        check_status: bool = True,
    ) -> dict[str, Any]:
        if not self.settings.amap_web_service_key:
            raise AppError(
                "AMAP_KEY_MISSING",
                "未配置高德 Web 服务 Key",
                status_code=503,
            )

        query = {
            **params,
            "key": self.settings.amap_web_service_key,
            "output": "JSON",
        }
        try:
            async with self._semaphore:
                response = await self._client.get(path, params=query)
        except httpx.TimeoutException as exc:
            logger.warning("amap timeout path=%s type=%s", path, type(exc).__name__)
            raise AppError(
                "AMAP_TIMEOUT",
                "高德接口超时",
                retryable=True,
                status_code=504,
            ) from exc
        except httpx.HTTPError as exc:
            logger.warning("amap transport error path=%s type=%s", path, type(exc).__name__)
            raise AppError(
                "AMAP_UNREACHABLE",
                "无法连接高德接口",
                retryable=True,
                status_code=502,
            ) from exc

        if response.status_code >= 500:
            raise AppError(
                "AMAP_UPSTREAM_ERROR",
                f"高德接口返回 {response.status_code}",
                retryable=True,
                status_code=502,
            )

        try:
            data: dict[str, Any] = response.json()
        except ValueError as exc:
            raise AppError(
                "AMAP_BAD_RESPONSE",
                "高德接口返回了无法解析的内容",
                retryable=True,
                status_code=502,
            ) from exc

        if check_status and str(data.get("status")) != "1":
            raise map_amap_error(data)

        logger.info(
            "amap path=%s status=%s infocode=%s",
            path,
            data.get("status", data.get("errcode", "")),
            data.get("infocode", ""),
        )
        return data
