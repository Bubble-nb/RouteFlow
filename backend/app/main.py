from __future__ import annotations

import logging
from contextlib import asynccontextmanager
from typing import Any, AsyncIterator
from uuid import uuid4

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from app.api import (
    amap_integration,
    amap_proxy,
    cloud,
    extract,
    generation,
    health,
    optimize,
    poi,
    routing,
    trace,
)
from app.config import get_settings
from app.services.amap.client import AmapClient
from app.utils.errors import AppError
from app.utils.rate_limit import SlidingWindowLimiter
from app.utils.request_context import request_id_var
from app.utils.response import fail, ok

logger = logging.getLogger(__name__)
settings = get_settings()
rate_limiter = SlidingWindowLimiter(settings.rate_limit_per_minute, 60)


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncIterator[None]:
    app.state.amap = AmapClient()
    try:
        yield
    finally:
        await app.state.amap.close()


app = FastAPI(
    title=settings.app_name,
    version=settings.app_version,
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list,
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.middleware("http")
async def add_request_id(request: Request, call_next: Any) -> Any:
    request_id = request.headers.get("X-Request-ID") or uuid4().hex[:12]
    request.state.request_id = request_id
    token = request_id_var.set(request_id)
    try:
        if request.url.path.startswith(settings.api_prefix) and not request.url.path.endswith(
            "/health"
        ):
            key = request.client.host if request.client else "unknown"
            allowed, retry_after = rate_limiter.allow(key)
            if not allowed:
                response = fail(
                    "RATE_LIMITED",
                    "请求有点频繁，请稍后再试",
                    retryable=True,
                    status_code=429,
                )
                response.headers["Retry-After"] = str(retry_after)
            else:
                response = await call_next(request)
        else:
            response = await call_next(request)
    finally:
        request_id_var.reset(token)
    response.headers["X-Request-ID"] = request_id
    return response


app.include_router(health.router, prefix=settings.api_prefix)
app.include_router(poi.router, prefix=settings.api_prefix)
app.include_router(routing.router, prefix=settings.api_prefix)
app.include_router(extract.router, prefix=settings.api_prefix)
app.include_router(optimize.router, prefix=settings.api_prefix)
app.include_router(generation.router, prefix=settings.api_prefix)
app.include_router(amap_integration.router, prefix=settings.api_prefix)
app.include_router(trace.router, prefix=settings.api_prefix)
app.include_router(cloud.router, prefix=settings.api_prefix)
app.include_router(amap_proxy.router)


@app.get("/")
async def root() -> dict[str, Any]:
    return ok({"name": settings.app_name, "version": settings.app_version})


@app.exception_handler(AppError)
async def handle_app_error(request: Request, exc: AppError) -> JSONResponse:
    return fail(exc.code, exc.message, exc.retryable, exc.status_code)


@app.exception_handler(RequestValidationError)
async def handle_validation_error(request: Request, exc: RequestValidationError) -> JSONResponse:
    return fail("INVALID_REQUEST", "请求参数不合法", False, 422)


@app.exception_handler(Exception)
async def handle_unexpected_error(request: Request, exc: Exception) -> JSONResponse:
    logger.exception("unhandled exception: %s", exc)
    return fail("INTERNAL_ERROR", "服务器内部错误", True, 500)
