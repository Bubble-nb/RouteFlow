from typing import Any

import httpx
from fastapi import APIRouter

from app.schemas.generation import GuideRequest
from app.services.ai.client import AiExtractionClient
from app.utils.errors import AppError
from app.utils.response import ok

router = APIRouter(tags=["generation"])


@router.post("/generation/guide")
async def generate_guide(payload: GuideRequest) -> dict[str, Any]:
    client = AiExtractionClient()
    try:
        result = await client.generate_guide(payload)
    except httpx.TimeoutException as exc:
        raise AppError(
            "GUIDE_TIMEOUT",
            "AI 写作服务超时，草稿和日志仍保存在本机。",
            status_code=504,
            retryable=True,
        ) from exc
    except httpx.HTTPStatusError as exc:
        status = exc.response.status_code
        if status == 429:
            raise AppError(
                "GUIDE_RATE_LIMITED",
                "AI 写作服务请求过多，请稍后再试。",
                status_code=429,
                retryable=True,
            ) from exc
        raise AppError(
            "GUIDE_PROVIDER_UNAVAILABLE",
            "AI 写作服务暂时不可用，原日志未改动。",
            status_code=503,
            retryable=True,
        ) from exc
    except (httpx.HTTPError, ValueError, TypeError, KeyError) as exc:
        raise AppError(
            "GUIDE_OUTPUT_INVALID",
            "生成结果未通过来源引用校验，没有覆盖任何已有内容。",
            status_code=502,
            retryable=True,
        ) from exc

    if result is None:
        raise AppError(
            "GUIDE_PROVIDER_UNAVAILABLE",
            "AI 写作服务尚未配置；仍可手工编辑和生成本地封面。",
            status_code=503,
        )
    return ok(result.model_dump(by_alias=True, mode="json"))
