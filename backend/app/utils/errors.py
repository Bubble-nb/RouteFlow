from __future__ import annotations

import logging

logger = logging.getLogger(__name__)


class AppError(Exception):
    """An error that can be safely shown to the client."""

    def __init__(
        self,
        code: str,
        message: str,
        *,
        retryable: bool = False,
        status_code: int = 400,
    ) -> None:
        super().__init__(message)
        self.code = code
        self.message = message
        self.retryable = retryable
        self.status_code = status_code


# AMap v3 error codes worth translating explicitly.
AMAP_STATUS_ERRORS: dict[str, tuple[str, str, bool, int]] = {
    "10001": ("AMAP_KEY_INVALID", "高德 Key 无效", False, 502),
    "10002": ("AMAP_SERVICE_UNAVAILABLE", "高德服务暂不可用", True, 503),
    "10003": ("AMAP_QUOTA_EXCEEDED", "高德接口配额已用尽", False, 429),
    "10004": ("AMAP_RATE_LIMITED", "高德接口调用过于频繁", True, 429),
    "10009": ("AMAP_PERMISSION_DENIED", "高德 Key 平台不匹配", False, 403),
    "10012": ("AMAP_PERMISSION_DENIED", "高德 Key 无此接口权限", False, 403),
    "10020": ("ROUTE_NOT_FOUND", "高德未找到可用路线", False, 404),
    "10021": ("ROUTE_NOT_FOUND", "高德未找到可用路线", False, 404),
    "10026": ("ROUTE_NOT_FOUND", "高德未找到可用路线", False, 404),
    "10027": ("ROUTE_NOT_FOUND", "高德未找到可用路线", False, 404),
    "10028": ("ROUTE_NOT_FOUND", "高德未找到可用路线", False, 404),
    "10029": ("ROUTE_NOT_FOUND", "高德未找到可用路线", False, 404),
    "10030": ("ROUTE_NOT_FOUND", "高德未找到可用路线", False, 404),
}


def map_amap_error(data: dict) -> AppError:
    infocode = str(data.get("infocode") or "")
    info = str(data.get("info") or "")
    logger.warning("amap error infocode=%s info=%s", infocode, info)

    # AMap reports QPS bursts with a vendor-specific info string. Never expose
    # the raw vendor text to the product UI.
    if "QPS" in info.upper():
        return AppError(
            "AMAP_RATE_LIMITED",
            "路线服务有点忙，请稍后再试",
            retryable=True,
            status_code=429,
        )

    entry = AMAP_STATUS_ERRORS.get(infocode)
    if entry:
        code, message, retryable, status = entry
        return AppError(
            code=code,
            message=message,
            retryable=retryable,
            status_code=status,
        )

    return AppError(
        "AMAP_REQUEST_FAILED",
        "路线服务暂时没完成这次请求，请稍后再试",
        retryable=True,
        status_code=502,
    )
