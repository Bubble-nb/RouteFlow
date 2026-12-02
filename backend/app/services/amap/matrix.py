"""Mode-specific real road cost matrix for route optimization.

04 §14.5–14.7 requires the candidate order to be optimized against real road
costs for the selected transport mode. Driving uses AMap's batched
``/v3/distance`` screening matrix; walking, cycling and transit use the same
real direction APIs as the visible route book. Missing cells are *not* filled
with straight-line distances — an incomplete matrix makes optimization
infeasible and the original route is preserved.
"""

from __future__ import annotations

import asyncio
import logging
import time
from dataclasses import dataclass, field
from typing import Any

from app.schemas.common import Coordinate, TransportMode
from app.schemas.routing import RouteSegmentRequest
from app.services.amap.client import AmapClient
from app.services.amap.routing import plan_segment
from app.utils.errors import AppError

logger = logging.getLogger(__name__)

_MAX_ROUTE_CONCURRENCY = 2
_MATRIX_MIN_INTERVAL = 0.42
_MATRIX_CACHE_TTL = 900.0
_MATRIX_CACHE: dict[tuple[Any, ...], tuple[float, "RoadMatrix"]] = {}
_MATRIX_LOCK = asyncio.Lock()
_LAST_MATRIX_CALL = 0.0


async def _matrix_get(
    client: AmapClient,
    path: str,
    params: dict[str, Any],
    *,
    check_status: bool = True,
) -> dict[str, Any]:
    """Serialize real-road matrix calls and absorb AMap QPS bursts.

    A 5-stop driving matrix can otherwise fire dozens of requests at once and
    make AMap answer CUQPS_HAS_EXCEEDED_THE_LIMIT; the whole matrix is then
    marked incomplete and optimization silently keeps the original order.
    """
    global _LAST_MATRIX_CALL
    for attempt in range(4):
        async with _MATRIX_LOCK:
            wait = _MATRIX_MIN_INTERVAL - (time.monotonic() - _LAST_MATRIX_CALL)
            if wait > 0:
                await asyncio.sleep(wait)
            _LAST_MATRIX_CALL = time.monotonic()
            try:
                return await client.get(path, params, check_status=check_status)
            except AppError as error:
                if error.code != "AMAP_RATE_LIMITED" or attempt >= 3:
                    raise
                logger.info("amap matrix rate limited; retrying attempt %s", attempt + 1)
        await asyncio.sleep(0.9 * (attempt + 1))
    raise AppError("AMAP_RATE_LIMITED", "路线服务有点忙，请稍后再试", retryable=True, status_code=429)


class _ThrottledMatrixAmap:
    """Duck-typed AmapClient used only inside plan_segment for the matrix."""

    def __init__(self, client: AmapClient) -> None:
        self._client = client

    async def get(
        self,
        path: str,
        params: dict[str, Any],
        *,
        check_status: bool = True,
    ) -> dict[str, Any]:
        return await _matrix_get(self._client, path, params, check_status=check_status)


@dataclass
class RoadMatrix:
    distances: list[list[float]]
    durations: list[list[float]]
    source: str
    warnings: list[str] = field(default_factory=list)

    @property
    def complete(self) -> bool:
        return self.source == "road"


def _to_float(value: object) -> float | None:
    try:
        return float(value)  # type: ignore[arg-type]
    except (TypeError, ValueError):
        return None


async def _pair_route(
    client: AmapClient,
    origin: tuple[float, float],
    destination: tuple[float, float],
    mode: TransportMode,
    city: str | None,
) -> tuple[float, float]:
    result = await plan_segment(
        _ThrottledMatrixAmap(client),  # type: ignore[arg-type]
        RouteSegmentRequest(
            origin=Coordinate(longitude=origin[0], latitude=origin[1]),
            destination=Coordinate(
                longitude=destination[0],
                latitude=destination[1],
            ),
            mode=mode,
            city=city,
        ),
    )
    distance = float(result["distance_meters"])
    duration = float(result["duration_seconds"])
    if distance <= 0 or duration <= 0:
        raise ValueError("route returned non-positive cost")
    return distance, duration


async def _fill_missing_pairs(
    client: AmapClient,
    coordinates: list[tuple[float, float]],
    mode: TransportMode,
    city: str | None,
    distances: list[list[float | None]],
    durations: list[list[float | None]],
) -> int:
    """Request every unknown ordered pair with the selected real mode."""

    n = len(coordinates)
    semaphore = asyncio.Semaphore(_MAX_ROUTE_CONCURRENCY)
    failed = 0

    async def worker(i: int, j: int) -> None:
        nonlocal failed
        async with semaphore:
            try:
                distance, duration = await _pair_route(
                    client, coordinates[i], coordinates[j], mode, city
                )
            except Exception:  # noqa: BLE001 - incomplete matrix is surfaced
                failed += 1
                return
            distances[i][j] = distance
            durations[i][j] = duration

    jobs = [
        worker(i, j)
        for i in range(n)
        for j in range(n)
        if i != j and (distances[i][j] is None or durations[i][j] is None)
    ]
    if jobs:
        await asyncio.gather(*jobs)
    return failed


async def _driving_screening(
    client: AmapClient,
    coordinates: list[tuple[float, float]],
    distances: list[list[float | None]],
    durations: list[list[float | None]],
) -> int:
    """Fill driving cells with the batched distance API where possible."""

    n = len(coordinates)
    failed = 0
    for destination_index, (longitude, latitude) in enumerate(coordinates):
        origins = "|".join(f"{lon:.6f},{lat:.6f}" for lon, lat in coordinates)
        try:
            data = await _matrix_get(
                client,
                "/v3/distance",
                {
                    "origins": origins,
                    "destination": f"{longitude:.6f},{latitude:.6f}",
                    "type": "1",
                },
            )
            results = data.get("results") or []
            for result in results:
                if not isinstance(result, dict):
                    continue
                try:
                    origin_index = int(result.get("origin_id")) - 1
                except (TypeError, ValueError):
                    continue
                if (
                    origin_index < 0
                    or origin_index >= n
                    or origin_index == destination_index
                ):
                    continue
                distance = _to_float(result.get("distance"))
                duration = _to_float(result.get("duration"))
                if distance is None or duration is None:
                    failed += 1
                    continue
                if distance <= 0 or duration <= 0:
                    failed += 1
                    continue
                distances[origin_index][destination_index] = distance
                durations[origin_index][destination_index] = duration
        except Exception:  # noqa: BLE001 - pairs can still use directions
            logger.warning(
                "driving matrix destination %s failed", destination_index, exc_info=False
            )
            failed += 1
    return failed


async def build_road_matrix(
    client: AmapClient,
    coordinates: list[tuple[float, float]],
    mode: TransportMode = TransportMode.driving,
    city: str | None = None,
) -> RoadMatrix:
    rounded = tuple((round(lon, 6), round(lat, 6)) for lon, lat in coordinates)
    cache_key = (mode.value, city or "", rounded)
    now = time.monotonic()
    cached = _MATRIX_CACHE.get(cache_key)
    if cached and now - cached[0] < _MATRIX_CACHE_TTL:
        return cached[1]

    n = len(coordinates)
    distances: list[list[float | None]] = [[None] * n for _ in range(n)]
    durations: list[list[float | None]] = [[None] * n for _ in range(n)]
    warnings: list[str] = []
    failed = 0

    if mode == TransportMode.driving:
        failed += await _driving_screening(client, coordinates, distances, durations)

    failed += await _fill_missing_pairs(
        client,
        coordinates,
        mode,
        city,
        distances,
        durations,
    )

    missing = 0
    for i in range(n):
        for j in range(n):
            if i == j:
                distances[i][j] = 0.0
                durations[i][j] = 0.0
            elif distances[i][j] is None or durations[i][j] is None:
                # Never substitute a straight-line distance here. A missing
                # real cost makes the whole optimization infeasible.
                distances[i][j] = 0.0
                durations[i][j] = 0.0
                missing += 1

    source = "road" if missing == 0 else "incomplete"
    if missing:
        warnings.append(
            "有区间暂时无法获得当前交通方式的真实道路成本，未使用直线距离代替；已保留原始路线。"
        )
    if failed:
        warnings.append(f"{failed} 个真实道路成本请求失败或返回异常。")
    if mode != TransportMode.driving:
        warnings.append(
            "候选顺序使用当前交通方式的真实高德路线成本；未使用直线或固定速度推算。"
        )

    result = RoadMatrix(
        distances=[[float(value or 0) for value in row] for row in distances],
        durations=[[float(value or 0) for value in row] for row in durations],
        source=source,
        warnings=warnings,
    )
    if source == "road":
        _MATRIX_CACHE[cache_key] = (time.monotonic(), result)
        if len(_MATRIX_CACHE) > 64:
            oldest = min(_MATRIX_CACHE, key=lambda key: _MATRIX_CACHE[key][0])
            _MATRIX_CACHE.pop(oldest, None)
    return result
