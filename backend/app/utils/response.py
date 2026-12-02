from typing import Any

from fastapi.responses import JSONResponse

from app.utils.request_context import request_id_var


def _request_id() -> str:
    return request_id_var.get() or "unknown"


def ok(data: Any) -> dict[str, Any]:
    return {"success": True, "data": data, "requestId": _request_id()}


def fail(
    code: str,
    message: str,
    retryable: bool = False,
    status_code: int = 400,
) -> JSONResponse:
    return JSONResponse(
        status_code=status_code,
        content={
            "success": False,
            "error": {"code": code, "message": message, "retryable": retryable},
            "requestId": _request_id(),
        },
    )
