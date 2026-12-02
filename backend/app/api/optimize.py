from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Request

from app.schemas.common import Coordinate, TransportMode
from app.schemas.optimize import (
    OptimizeConstraint,
    OptimizeOrderStop,
    OptimizeRequest,
    OptimizeResult,
    OptimizeTotals,
)
from app.schemas.routing import RouteSegmentRequest
from app.services.amap.matrix import RoadMatrix, build_road_matrix
from app.services.amap.routing import plan_segment
from app.services.optimizer.route import optimize_order
from app.utils.errors import AppError
from app.utils.response import ok

router = APIRouter(tags=["optimize"])

def _minutes(value: str | None) -> float | None:
    if not value:
        return None
    try:
        hour, minute = value.strip().split(":", 1)
        return int(hour) * 60 + int(minute)
    except (TypeError, ValueError):
        return None


def _time_violations(
    payload: OptimizeRequest,
    order: list[int],
    matrix: RoadMatrix,
) -> list[str]:
    """Check explicit arrival times against the optimized travel timeline.

    The first explicit arrival time in the order is the anchor. Later explicit
    arrivals may wait if the optimized route is early, but cannot be scheduled
    after their stated appointment. Missing times are never invented.
    """

    anchor = next(
        (
            index
            for index, stop_index in enumerate(order)
            if _minutes(payload.stops[stop_index].arrival_time) is not None
        ),
        None,
    )
    if anchor is None:
        return []
    anchor_stop_index = order[anchor]
    current = _minutes(payload.stops[anchor_stop_index].arrival_time) or 0.0
    violations: list[str] = []
    for position in range(anchor + 1, len(order)):
        previous_index = order[position - 1]
        current_index = order[position]
        previous = payload.stops[previous_index]
        current += float(matrix.durations[previous_index][current_index]) / 60.0
        current += float(previous.stay_minutes or 0)
        stated = _minutes(payload.stops[current_index].arrival_time)
        if stated is not None:
            if current > stated + 1.0:
                violations.append(
                    f"按真实路线到达「{payload.stops[current_index].name}」约需 "
                    f"{int(current // 60):02d}:{int(current % 60):02d}，晚于原定 "
                    f"{payload.stops[current_index].arrival_time}。"
                )
            else:
                # An early arrival waits for the stated appointment.
                current = stated
    return violations


def _order_stops(payload: OptimizeRequest, order: list[int]) -> list[OptimizeOrderStop]:
    return [
        OptimizeOrderStop(
            id=payload.stops[index].id,
            name=payload.stops[index].name,
            position=position + 1,
        )
        for position, index in enumerate(order)
    ]


def _screening_cost(
    matrix: RoadMatrix,
    objective: str,
) -> list[list[float]]:
    return matrix.distances if objective == "distance" else matrix.durations


async def _route_totals(
    request: Request,
    payload: OptimizeRequest,
    order: list[int],
    matrix: RoadMatrix,
    *,
    use_matrix: bool,
) -> tuple[OptimizeTotals | None, str | None]:
    if use_matrix:
        return (
            OptimizeTotals(
                distance_meters=round(
                    sum(matrix.distances[a][b] for a, b in zip(order, order[1:]))
                ),
                duration_seconds=round(
                    sum(matrix.durations[a][b] for a, b in zip(order, order[1:]))
                ),
            ),
            None,
        )

    client = request.app.state.amap
    cache: dict[tuple[int, int], tuple[int, int]] = {}
    total_distance = 0
    total_duration = 0
    for from_index, to_index in zip(order, order[1:]):
        key = (from_index, to_index)
        if key not in cache:
            origin = payload.stops[from_index]
            destination = payload.stops[to_index]
            try:
                result = await plan_segment(
                    client,
                    RouteSegmentRequest(
                        origin=Coordinate(
                            longitude=origin.longitude,
                            latitude=origin.latitude,
                        ),
                        destination=Coordinate(
                            longitude=destination.longitude,
                            latitude=destination.latitude,
                        ),
                        mode=payload.mode,
                        city=payload.city,
                    ),
                )
            except Exception:  # noqa: BLE001 - caller keeps original route
                return None, "部分区间暂时无法规划真实路线，已保留原始顺序。"
            cache[key] = (
                int(result["distance_meters"]),
                int(result["duration_seconds"]),
            )
        distance, duration = cache[key]
        total_distance += distance
        total_duration += duration
    return (
        OptimizeTotals(
            distance_meters=total_distance,
            duration_seconds=total_duration,
        ),
        None,
    )


@router.post("/optimize")
@router.post("/optimization/route")
async def optimize_day(payload: OptimizeRequest, request: Request) -> dict[str, Any]:
    if payload.mode == TransportMode.unknown:
        raise AppError("INVALID_MODE", "请先选择交通方式再优化路线", status_code=400)
    if payload.mode == TransportMode.transit and not payload.city:
        raise AppError("ROUTE_CITY_REQUIRED", "公交路线优化需要城市", status_code=400)

    coordinates = [(stop.longitude, stop.latitude) for stop in payload.stops]
    matrix = await build_road_matrix(
        request.app.state.amap,
        coordinates,
        mode=payload.mode,
        city=payload.city,
    )
    original = list(range(len(payload.stops)))
    if not matrix.complete:
        result = OptimizeResult(
            objective=payload.objective,
            mode=payload.mode,
            original_order=_order_stops(payload, original),
            optimized_order=_order_stops(payload, original),
            original=OptimizeTotals(),
            optimized=OptimizeTotals(),
            improved=False,
            feasible=False,
            reason="无法获得当前交通方式的完整真实道路成本，已保留原始顺序。",
            warnings=list(dict.fromkeys(matrix.warnings)),
            matrix_source=matrix.source,
            algorithm="none (incomplete real-road matrix)",
        )
        return ok(result.model_dump(by_alias=True, mode="json"))

    cost = _screening_cost(matrix, payload.objective)

    pinned = [stop.order_locked or stop.time_locked for stop in payload.stops]
    if payload.fixed_start:
        pinned[0] = True
    if payload.fixed_end:
        pinned[-1] = True

    optimized = optimize_order(cost, pinned)

    # The matrix now contains the selected mode's real road cost for every
    # ordered pair, so both candidate order and displayed totals use it.
    original_totals, original_error = await _route_totals(
        request, payload, original, matrix, use_matrix=True
    )
    optimized_totals, optimized_error = await _route_totals(
        request, payload, optimized, matrix, use_matrix=True
    )

    warnings = list(matrix.warnings)
    if any(stop.time_locked for stop in payload.stops):
        warnings.append("预约时间点的位置已固定，并按真实行程时间检查是否仍能到达。")
    warnings.append("景点开放时间未由系统补全，营业时间和未填写的停留时间不会被虚构。")
    if original_error:
        warnings.append(original_error)
    if optimized_error:
        warnings.append(optimized_error)

    time_violations = (
        _time_violations(payload, optimized, matrix)
        if payload.respect_time_constraints
        else []
    )
    has_explicit_time = any(
        _minutes(stop.arrival_time) is not None for stop in payload.stops
    )
    if time_violations:
        warnings.extend(time_violations)

    constraints: list[OptimizeConstraint] = []
    if payload.fixed_start:
        constraints.append(
            OptimizeConstraint(
                type="fixedStart",
                stop_id=payload.stops[0].id,
                satisfied=optimized[0] == 0,
                message="起点保持原位置。",
            )
        )
    if payload.fixed_end:
        constraints.append(
            OptimizeConstraint(
                type="fixedEnd",
                stop_id=payload.stops[-1].id,
                satisfied=optimized[-1] == len(payload.stops) - 1,
                message="终点保持原位置。",
            )
        )
    for index, stop in enumerate(payload.stops):
        if stop.order_locked:
            constraints.append(
                OptimizeConstraint(
                    type="orderLocked",
                    stop_id=stop.id,
                    satisfied=optimized[index] == index,
                    message="已保持该地点的锁定位置。",
                )
            )
        if stop.time_locked:
            constraints.append(
                OptimizeConstraint(
                    type="timeLocked",
                    stop_id=stop.id,
                    satisfied=optimized[index] == index,
                    message="预约时间点保持原位置。",
                )
            )

    if has_explicit_time and payload.respect_time_constraints:
        constraints.append(
            OptimizeConstraint(
                type="timeWindow",
                satisfied=not time_violations,
                message=(
                    "所有明确到达时间仍可满足。"
                    if not time_violations
                    else "优化顺序无法满足明确到达时间。"
                ),
            )
        )

    constraints_ok = (
        all(constraint.satisfied for constraint in constraints)
        and not time_violations
    )
    feasible = (
        original_totals is not None
        and optimized_totals is not None
        and constraints_ok
    )
    reason: str | None = None
    improved = False
    saved_distance: int | None = None
    saved_duration: int | None = None

    if original_totals is None or optimized_totals is None:
        reason = original_error or optimized_error or "无法获得完整的真实路线成本。"
    elif time_violations:
        reason = "没有找到满足预约到达时间的可行顺序，保留原始路线。"
    elif not constraints_ok:
        reason = "没有找到满足锁定约束的可行顺序，保留原始路线。"
    else:
        saved_distance = (
            original_totals.distance_meters - optimized_totals.distance_meters
            if original_totals.distance_meters is not None
            and optimized_totals.distance_meters is not None
            else None
        )
        saved_duration = (
            original_totals.duration_seconds - optimized_totals.duration_seconds
            if original_totals.duration_seconds is not None
            and optimized_totals.duration_seconds is not None
            else None
        )
        if payload.objective == "distance":
            improved = bool(saved_distance is not None and saved_distance > 0)
        else:
            improved = bool(saved_duration is not None and saved_duration > 0)
        if not improved:
            reason = "当前顺序已经更优，没有找到更短的可行顺序。"

    if not improved:
        optimized = original
        optimized_totals = original_totals
        if reason is None:
            reason = "没有找到可应用的优化顺序。"

    result = OptimizeResult(
        objective=payload.objective,
        mode=payload.mode,
        original_order=_order_stops(payload, original),
        optimized_order=_order_stops(payload, optimized),
        original=original_totals or OptimizeTotals(),
        optimized=optimized_totals or OptimizeTotals(),
        saved_distance_meters=saved_distance,
        saved_duration_seconds=saved_duration,
        improved=improved,
        feasible=feasible,
        reason=reason,
        constraints=constraints,
        warnings=list(dict.fromkeys(warnings)),
        matrix_source=matrix.source,
        algorithm=(
            "exact-dp (small n)"
            if len(payload.stops) <= 12
            else "nearest-neighbor+2-opt"
        ),
    )
    return ok(result.model_dump(by_alias=True, mode="json"))
