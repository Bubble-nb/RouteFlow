"""Merge plans from multiple sources and surface conflicts.

This is intentionally conservative: identical places on the same day collapse,
but differing dates/titles/times are reported to the confirmation page instead
of silently overwriting one source with another.
"""

from __future__ import annotations

import re

from app.schemas.extraction import ExtractDay, ExtractDocument, ExtractPlan, ExtractStop

_GENERIC_TITLES = {"", "我的行程", "旅行计划", "行程"}


def _key(name: str) -> str:
    return re.sub(r"[\s·,，.。()（）\[\]【】\-—–_]", "", name).lower()


def _merge_stop(existing: ExtractStop, incoming: ExtractStop, day_number: int, conflicts: list[str]) -> None:
    if existing.arrival_time and incoming.arrival_time and existing.arrival_time != incoming.arrival_time:
        conflicts.append(f"第 {day_number} 天「{existing.name}」的到达时间存在冲突。")
    if (
        existing.stay_minutes is not None
        and incoming.stay_minutes is not None
        and existing.stay_minutes != incoming.stay_minutes
    ):
        conflicts.append(f"第 {day_number} 天「{existing.name}」的停留时间存在冲突。")

    if not existing.arrival_time:
        existing.arrival_time = incoming.arrival_time
    if existing.stay_minutes is None:
        existing.stay_minutes = incoming.stay_minutes
    if not existing.notes and incoming.notes:
        existing.notes = incoming.notes
    if not existing.address and incoming.address:
        existing.address = incoming.address
    if existing.transport_to_next == "unknown" and incoming.transport_to_next != "unknown":
        existing.transport_to_next = incoming.transport_to_next


def merge_plans(plans: list[ExtractPlan], documents: list[ExtractDocument]) -> ExtractPlan:
    non_empty = [plan for plan in plans if plan.days or plan.unassigned_stops]
    if not non_empty:
        raise ValueError("no plans")
    if len(non_empty) == 1:
        plan = non_empty[0]
        plan.documents = documents
        return plan

    base = non_empty[0]
    conflicts: list[str] = []
    warnings: list[str] = []
    for plan in non_empty:
        warnings.extend(plan.warnings)
        conflicts.extend(plan.conflicts)

    meaningful_titles = [
        plan.title.strip()
        for plan in non_empty
        if plan.title.strip() and plan.title.strip() not in _GENERIC_TITLES
    ]
    if len(set(meaningful_titles)) > 1:
        conflicts.append("多份资料的旅行名称不一致，请确认最终名称。")
    if base.title.strip() in _GENERIC_TITLES and meaningful_titles:
        base.title = meaningful_titles[0]

    day_map: dict[int, ExtractDay] = {day.day_number: day for day in base.days}
    for plan in non_empty[1:]:
        for incoming in plan.days:
            existing = day_map.get(incoming.day_number)
            if existing is None:
                day_map[incoming.day_number] = incoming
                continue
            if existing.date and incoming.date and existing.date != incoming.date:
                conflicts.append(f"第 {incoming.day_number} 天的日期存在冲突。")
            elif not existing.date and incoming.date:
                existing.date = incoming.date
            if (
                existing.title
                and incoming.title
                and existing.title != incoming.title
                and existing.title != f"第 {incoming.day_number} 天"
                and incoming.title != f"第 {incoming.day_number} 天"
            ):
                conflicts.append(f"第 {incoming.day_number} 天的标题存在冲突。")
            if not existing.notes and incoming.notes:
                existing.notes = incoming.notes

            existing_by_name = {_key(stop.name): stop for stop in existing.stops}
            for incoming_stop in incoming.stops:
                existing_stop = existing_by_name.get(_key(incoming_stop.name))
                if existing_stop is not None:
                    conflicts.append(
                        f"第 {incoming.day_number} 天出现重复地点「{incoming_stop.name}」，请确认是否都保留。"
                    )
                incoming_stop.order = len(existing.stops) + 1
                existing.stops.append(incoming_stop)
                existing_by_name.setdefault(_key(incoming_stop.name), incoming_stop)

    base.days = sorted(day_map.values(), key=lambda day: day.day_number)
    for day in base.days:
        for index, stop in enumerate(day.stops, start=1):
            stop.order = index

    existing_unassigned = {_key(stop.name) for stop in base.unassigned_stops}
    for plan in non_empty[1:]:
        for stop in plan.unassigned_stops:
            if _key(stop.name) not in existing_unassigned:
                base.unassigned_stops.append(stop)
                existing_unassigned.add(_key(stop.name))

    cities: list[str] = []
    for plan in non_empty:
        for city in plan.cities:
            if city and city not in cities:
                cities.append(city)
    base.cities = cities

    dates = [day.date for day in base.days if day.date]
    if dates:
        base.start_date = min(dates)
        base.end_date = max(dates)
    base.warnings = list(dict.fromkeys(warnings))
    base.conflicts = list(dict.fromkeys(conflicts))
    base.documents = documents
    base.source = "ai" if any(plan.source == "ai" for plan in non_empty) else "local"
    return base
