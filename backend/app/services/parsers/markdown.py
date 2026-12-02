"""Deterministic Markdown / plain-text itinerary parsing.

This is intentionally conservative: it only extracts places, dates, times and
explicit transport words from the source. Coordinates and POI ids are never
produced here — those come from AMap POI matching afterwards.

The parser also acts as the fallback when no AI key is configured, or when the
AI response cannot be validated.
"""

from __future__ import annotations

import re
from datetime import date, timedelta
from typing import Any, Iterable

from app.schemas.common import TransportMode
from app.schemas.extraction import (
    ExtractDay,
    ExtractDocument,
    ExtractPlan,
    ExtractStop,
    InformationSource,
)

_LIST_RE = re.compile(r"^\s*(?:[-*+]|(?:\d{1,2})[.)、]|[①-⑳])\s+(.+)$")
_HEADING_RE = re.compile(r"^\s{0,3}(#{1,6})\s+(.+?)\s*#*\s*$")
_DAY_RE = re.compile(
    r"(?:\bday\s*(\d{1,2})\b|\bD\s*(\d{1,2})\b|第\s*([0-9一二三四五六七八九十百]+)\s*[天日])",
    re.IGNORECASE,
)
_DATE_RE = re.compile(r"(?<!\d)(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?!\d)")
_DATE_CN_RE = re.compile(r"(?<!\d)(\d{1,2})\s*月\s*(\d{1,2})\s*日?")
_TIME_RANGE_RE = re.compile(
    r"(?<!\d)((?:[01]?\d|2[0-3])[:：][0-5]\d)\s*[-–—~至到]\s*((?:[01]?\d|2[0-3])[:：][0-5]\d)"
)
_TIME_RE = re.compile(
    r"(上午|下午|中午|晚上|早上|凌晨)?\s*((?:[01]?\d|2[0-3]))\s*(?:[:：]\s*([0-5]\d)|点\s*([0-5]?\d)?\s*分?)"
)
_DURATION_RE = re.compile(r"(\d+(?:\.\d+)?)\s*(小时|钟头|h|hr|分钟|min|分)", re.IGNORECASE)
_TRANSPORT_WORD = (
    r"步行|走路|徒步|骑行|单车|自行车|驾车|自驾|开车|打车|出租|滴滴|公交|地铁|巴士|大巴|火车|高铁|动车|轮渡|"
    r"walk|cycling|bike|drive|transit|bus|subway|metro"
)
_TRANSPORT_RE = re.compile(rf"({_TRANSPORT_WORD})", re.IGNORECASE)
_TRANSPORT_PREFIX_RE = re.compile(
    rf"^({_TRANSPORT_WORD})(?=\s|前往|到|去|至|[:：])\s*(?:前往|到|去|至)?\s*[:：]?\s*",
    re.IGNORECASE,
)
_TRANSPORT_ACTION_RE = re.compile(
    rf"^({_TRANSPORT_WORD})\s*(?:\d+(?:\.\d+)?\s*(?:分钟|小时|钟头|h|hr|km|公里))?"
    rf"\s*(?:前往|到|去|至)\s*(.+)$",
    re.IGNORECASE,
)
_LABEL_RE = re.compile(
    r"^(?:景点|地点|目的地|游览|参观|入住|酒店|前往|到达|出发|早餐|午餐|晚餐|宵夜|"
    r"交通|地址|名称)\s*[:：]\s*"
)
_ARROW_RE = re.compile(r"\s*(?:→|->|=>|➡|➔|—>|–>)\s*")
_TABLE_SEPARATOR_RE = re.compile(r"^\s*\|?[\s:|-]+\|?\s*$")
_META_RE = re.compile(
    r"^(?:注意|提示|建议|备注|预算|门票|开放时间|天气|穿衣|小贴士|tips?|温馨提示|费用|"
    r"预约|行程说明|交通说明)\b",
    re.IGNORECASE,
)
_META_PREFIXES = ("注意", "提示", "建议", "备注", "预算", "门票", "开放时间", "天气", "穿衣")
# "地点/位置" lines are usually stops or addresses, not the destination city.
# Treating a full address as a city used to overflow ExtractStop.city and 500.
_CITY_RE = re.compile(r"^(?:目的地城市|目的地|游玩城市|城市)\s*[:：]\s*(.+)$")
_DATE_LABEL_RE = re.compile(r"^(?:日期|出发日期|旅行日期|行程日期)\s*[:：]\s*(.+)$")
_REQUIRED_RE = re.compile(r"必去|必打卡|一定要|不可错过|预约")
_OPTIONAL_RE = re.compile(r"备选|可选|如果时间|时间充裕|有余力")

_CN_DIGITS = {"零": 0, "一": 1, "二": 2, "两": 2, "三": 3, "四": 4, "五": 5, "六": 6, "七": 7, "八": 8, "九": 9}


def _strip_markdown(text: str) -> str:
    text = re.sub(r"!\[[^\]]*]\([^)]*\)", " ", text)
    text = re.sub(r"\[([^\]]+)]\([^)]*\)", r"\1", text)
    text = re.sub(r"<[^>]+>", " ", text)
    text = re.sub(r"[*_`~]+", "", text)
    text = re.sub(r"^\s*>\s?", "", text)
    return re.sub(r"\s+", " ", text).strip()


def _cn_number(value: str) -> int | None:
    if value.isdigit():
        return int(value)
    if not value:
        return None
    if value == "十":
        return 10
    if value.startswith("十"):
        rest = _CN_DIGITS.get(value[1:], 0)
        return 10 + rest
    if "十" in value:
        left, right = value.split("十", 1)
        tens = _CN_DIGITS.get(left, 0)
        ones = _CN_DIGITS.get(right, 0) if right else 0
        return tens * 10 + ones
    return _CN_DIGITS.get(value)


def _valid_date(year: int, month: int, day: int) -> str | None:
    try:
        return date(year, month, day).isoformat()
    except ValueError:
        return None


def _parse_date(text: str, default_year: int | None = None) -> str | None:
    match = _DATE_RE.search(text)
    if match:
        return _valid_date(int(match.group(1)), int(match.group(2)), int(match.group(3)))
    match = _DATE_CN_RE.search(text)
    if match:
        year = default_year or date.today().year
        return _valid_date(year, int(match.group(1)), int(match.group(2)))
    return None


def _add_days(iso: str, days: int) -> str:
    current = date.fromisoformat(iso)
    return (current + timedelta(days=days)).isoformat()


def _parse_day_heading(text: str) -> tuple[int, str | None, str] | None:
    plain = _strip_markdown(text)
    match = _DAY_RE.search(plain)
    if not match:
        return None
    raw_number = next((group for group in match.groups() if group), "")
    number = _cn_number(raw_number)
    if not number or number < 1 or number > 99:
        return None
    parsed_date = _parse_date(plain)
    title = _DAY_RE.sub(" ", plain)
    title = _DATE_RE.sub(" ", title)
    title = _DATE_CN_RE.sub(" ", title)
    title = re.sub(r"^[\s:：·|—–-]+|[\s:：·|—–-]+$", "", title).strip()
    return number, parsed_date, title


def _parse_time(text: str) -> tuple[int, int] | None:
    match = _TIME_RE.search(text)
    if not match:
        return None
    meridiem = match.group(1) or ""
    hour = int(match.group(2))
    minute = int(match.group(3) if match.group(3) is not None else (match.group(4) or 0))
    if meridiem in {"下午", "晚上"} and hour < 12:
        hour += 12
    elif meridiem == "中午" and hour < 11:
        hour += 12
    elif meridiem == "凌晨" and hour == 12:
        hour = 0
    elif meridiem == "上午" and hour == 12:
        hour = 0
    if 0 <= hour <= 23 and 0 <= minute <= 59:
        return hour, minute
    return None


def _format_time(hour: int, minute: int) -> str:
    return f"{hour:02d}:{minute:02d}"


def _parse_stay_minutes(text: str) -> int | None:
    matches = list(_DURATION_RE.finditer(text))
    if not matches:
        return None
    total = 0.0
    for match in matches:
        value = float(match.group(1))
        unit = match.group(2).lower()
        total += value * 60 if unit in {"小时", "钟头", "h", "hr"} else value
    if total <= 0:
        return None
    return min(24 * 60, int(round(total)))


def _parse_transport(text: str) -> TransportMode:
    match = _TRANSPORT_RE.search(text)
    if not match:
        return TransportMode.unknown
    word = match.group(1).lower()
    if word in {"步行", "走路", "徒步", "walk"}:
        return TransportMode.walking
    if word in {"骑行", "单车", "自行车", "cycling", "bike"}:
        return TransportMode.cycling
    if word in {"驾车", "自驾", "开车", "打车", "出租", "滴滴", "drive"}:
        return TransportMode.driving
    return TransportMode.transit


def _extract_address(text: str) -> tuple[str, str | None]:
    for pattern in (r"[（(]([^）)]*(?:路|街|巷|号|区|景区|门|镇|村)[^）)]*)[）)]",
                    r"[,，]\s*([^,，]*(?:路|街|巷|号|区|市)[^,，]*)$"):
        match = re.search(pattern, text)
        if match:
            return (text[: match.start()] + " " + text[match.end() :]).strip(), match.group(1).strip()
    return text, None


def _strip_note_parentheticals(text: str) -> str:
    def replace(match: re.Match[str]) -> str:
        inner = match.group(1)
        if re.search(
            r"游览|停留|参观|约|大约|小时|分钟|步行|车程|门票|预约|必去|可选|午餐|晚餐|早餐|公里|km",
            inner,
            re.IGNORECASE,
        ):
            return " "
        return match.group(0)

    return re.sub(r"[（(]([^）)]*)[）)]", replace, text)


def _clean_place_name(raw: str) -> tuple[str, str | None]:
    text = _strip_markdown(raw)
    text = _ARROW_RE.sub(" ", text)
    text = re.sub(r"^\s*(?:[-*+]|\d{1,2}[.)、]|[①-⑳])\s*", "", text)
    text, address = _extract_address(text)
    text = _strip_note_parentheticals(text)
    text = _TIME_RANGE_RE.sub(" ", text)
    text = _TIME_RE.sub(" ", text)
    text = _DURATION_RE.sub(" ", text)
    text = _TRANSPORT_PREFIX_RE.sub("", text)
    text = _LABEL_RE.sub("", text)
    text = re.sub(r"^(?:上午|下午|中午|晚上|早上|凌晨)\s*", "", text)
    text = re.sub(r"^\s*(?:游览|参观|前往|到达|入住|早餐|午餐|晚餐)\s+", "", text)
    text = re.sub(r"[（(]\s*[）)]", "", text)
    text = re.sub(r"^[\s:：·|—–,，.。;；-]+|[\s:：·|—–,，.。;；-]+$", "", text)
    text = re.sub(r"\s+", " ", text)
    return text.strip(), address


def _looks_like_note(text: str) -> bool:
    return bool(_META_RE.match(text.strip()))


def _parse_stop(raw: str, city: str | None, default_transport: TransportMode = TransportMode.unknown) -> ExtractStop | None:
    plain = _strip_markdown(raw)
    if not plain or _looks_like_note(plain):
        return None

    # A line that is only a bridge ("步行 15 分钟") is not a place.
    no_transport_time = _DURATION_RE.sub("", _TIME_RE.sub("", _ARROW_RE.sub("", plain)))
    if _TRANSPORT_RE.search(plain) and not _clean_place_name(no_transport_time)[0]:
        return None

    arrival = None
    stay = _parse_stay_minutes(plain)
    range_match = _TIME_RANGE_RE.search(plain)
    if range_match:
        start = _parse_time(range_match.group(1))
        end = _parse_time(range_match.group(2))
        if start:
            arrival = _format_time(*start)
        if start and end and stay is None:
            minutes = (end[0] * 60 + end[1]) - (start[0] * 60 + start[1])
            if minutes > 0:
                stay = minutes
    else:
        parsed_time = _parse_time(plain)
        if parsed_time:
            arrival = _format_time(*parsed_time)

    name, address = _clean_place_name(plain)
    if not name or len(name) > 120:
        return None

    if re.search(r"\b(?:day|第\s*[一二三四五六七八九十\d]+\s*[天日])\b", name, re.IGNORECASE):
        return None

    required = bool(_REQUIRED_RE.search(plain))
    optional = bool(_OPTIONAL_RE.search(plain))
    notes = ""
    if any(word in plain for word in ("预约", "门票", "备注", "提示", "推荐", "必去", "可选")):
        notes = plain

    safe_city = city.strip()[:80] if city and city.strip() else None
    return ExtractStop(
        original_name=name,
        name=name,
        city=safe_city,
        address=address,
        arrival_time=arrival,
        stay_minutes=stay,
        transport_to_next=default_transport,
        required=required,
        optional=optional,
        information_source=InformationSource.explicit,
        notes=notes,
        source_text=plain,
    )


def _table_cells(line: str) -> list[str]:
    return [cell.strip() for cell in line.strip().strip("|").split("|")]


def _table_index(headers: list[str], names: Iterable[str]) -> int | None:
    normalized = [header.replace(" ", "") for header in headers]
    for index, header in enumerate(normalized):
        if any(name in header for name in names):
            return index
    return None


def _table_stops(headers: list[str], rows: list[list[str]], city: str | None) -> list[ExtractStop]:
    name_index = _table_index(headers, ("地点", "景点", "名称", "安排", "行程", "目的地"))
    time_index = _table_index(headers, ("时间", "到达", "出发"))
    stay_index = _table_index(headers, ("停留", "游览", "时长"))
    transport_index = _table_index(headers, ("交通", "方式"))
    note_index = _table_index(headers, ("备注", "说明", "提示"))
    stops: list[ExtractStop] = []
    for row in rows:
        if not row or all(not cell for cell in row):
            continue
        name_cell = row[name_index] if name_index is not None and name_index < len(row) else ""
        if not name_cell:
            name_cell = next((cell for cell in row if cell and _parse_time(cell) is None), "")
        if not name_cell:
            continue
        parts = [name_cell]
        if time_index is not None and time_index < len(row):
            parts.append(row[time_index])
        if stay_index is not None and stay_index < len(row):
            parts.append(row[stay_index])
        stop = _parse_stop(" ".join(parts), city)
        if stop:
            transport_cell = ""
            if transport_index is not None and transport_index < len(row):
                transport_cell = row[transport_index]
                stop.transport_to_next = _parse_transport(transport_cell)
            if note_index is not None and note_index < len(row):
                stop.notes = row[note_index]
            stop.source_text = " | ".join(row)
            stops.append(stop)
    return stops


def _normalize_name(value: str) -> str:
    return re.sub(r"[\s·,，.。()（）\[\]【】-]+", "", value).lower()


def _merge_adjacent_duplicates(stops: list[ExtractStop]) -> list[ExtractStop]:
    """Collapse parser artefacts ("步行到回民街" followed by "回民街").

    Explicit revisits with two different arrival times are kept.
    """

    result: list[ExtractStop] = []
    for stop in stops:
        if not result:
            result.append(stop)
            continue
        previous = result[-1]
        if _normalize_name(previous.name) != _normalize_name(stop.name):
            result.append(stop)
            continue
        if previous.arrival_time and stop.arrival_time and previous.arrival_time != stop.arrival_time:
            result.append(stop)
            continue

        base, other = (stop, previous) if (stop.arrival_time or stop.stay_minutes) else (previous, stop)
        updates: dict[str, Any] = {}
        for field in ("arrival_time", "stay_minutes", "address", "notes", "source_text"):
            if getattr(base, field) in (None, "") and getattr(other, field):
                updates[field] = getattr(other, field)
        if base.transport_to_next == TransportMode.unknown and other.transport_to_next != TransportMode.unknown:
            updates["transport_to_next"] = other.transport_to_next
        if other.required:
            updates["required"] = True
        if other.optional:
            updates["optional"] = True
        result[-1] = base.model_copy(update=updates)
    return result


def _append_stop(day: dict, stop: ExtractStop) -> None:
    stop.order = len(day["stops"]) + 1
    day["stops"].append(stop)


def _new_day(number: int, day_date: str | None, title: str, city: str | None) -> dict:
    return {"day_number": number, "date": day_date, "title": title, "city": city, "stops": [], "notes": ""}


def parse_markdown(
    text: str,
    *,
    city: str | None = None,
    title_hint: str | None = None,
    documents: list[ExtractDocument] | None = None,
) -> ExtractPlan:
    raw = text.replace("\r\n", "\n").replace("\r", "\n").replace("﻿", "")
    lines = raw.split("\n")
    warnings: list[str] = []
    conflicts: list[str] = []
    title: str | None = None
    parsed_city = city.strip() if city else None
    start_date: str | None = None
    days: list[dict] = []
    current_day: dict | None = None
    unassigned: list[ExtractStop] = []
    pending_lines: list[str] = []

    def ensure_city(value: str) -> None:
        nonlocal parsed_city
        cleaned = value.strip(" 。.;；,，：:")
        # A city label must be short. Long lines here are addresses or notes;
        # ignoring them prevents a malformed page from becoming the whole city.
        if not cleaned or len(cleaned) > 40:
            return
        if any(marker in cleaned for marker in ("，", ",", "。", "；", ";")):
            return
        parsed_city = cleaned

    index = 0
    in_front_matter = False
    if lines and lines[0].strip() == "---":
        for front_index in range(1, min(len(lines), 40)):
            if lines[front_index].strip() == "---":
                in_front_matter = True
                for meta_line in lines[1:front_index]:
                    key_value = re.match(r"^([^:：]+)\s*[:：]\s*(.+)$", meta_line)
                    if not key_value:
                        continue
                    key = key_value.group(1).strip().lower()
                    value = key_value.group(2).strip()
                    if key in {"title", "name", "标题", "行程名称"} and not title:
                        title = value
                    elif key in {"city", "城市", "目的地"}:
                        ensure_city(value)
                    elif key in {"date", "日期", "start", "startdate"}:
                        start_date = _parse_date(value) or start_date
                index = front_index + 1
                break

    pending_transport_dest: tuple[dict, str] | None = None

    while index < len(lines):
        line = lines[index]
        stripped = line.strip()
        if not stripped:
            index += 1
            continue
        if stripped == "---" or re.fullmatch(r"[-*_]{3,}", stripped):
            index += 1
            continue

        heading_match = _HEADING_RE.match(line)
        plain_line = _strip_markdown(heading_match.group(2) if heading_match else stripped)
        day_info = _parse_day_heading(plain_line)
        is_standalone_date = bool(_DATE_RE.fullmatch(plain_line) or _DATE_CN_RE.fullmatch(plain_line))

        if day_info or (heading_match and is_standalone_date):
            if day_info:
                day_number, day_date, day_title = day_info
            else:
                day_number = len(days) + 1
                day_date = _parse_date(plain_line)
                day_title = ""
            current_day = _new_day(day_number, day_date, day_title, parsed_city)
            days.append(current_day)
            pending_transport_dest = None
            index += 1
            continue

        if heading_match and not day_info:
            level = len(heading_match.group(1))
            if not title and level == 1:
                title = plain_line
            elif current_day and level >= 2 and not _looks_like_note(plain_line):
                stop = _parse_stop(plain_line, current_day["city"])
                if stop:
                    _append_stop(current_day, stop)
            index += 1
            continue

        # Markdown table under the current day.
        if "|" in stripped and index + 1 < len(lines) and _TABLE_SEPARATOR_RE.match(lines[index + 1]):
            headers = _table_cells(stripped)
            rows: list[list[str]] = []
            index += 2
            while index < len(lines) and "|" in lines[index].strip():
                rows.append(_table_cells(lines[index]))
                index += 1
            parsed_rows = _table_stops(headers, rows, current_day["city"] if current_day else parsed_city)
            if current_day:
                for stop in parsed_rows:
                    _append_stop(current_day, stop)
            else:
                unassigned.extend(parsed_rows)
            continue

        city_match = _CITY_RE.match(plain_line)
        if city_match:
            ensure_city(city_match.group(1))
            if current_day:
                current_day["city"] = parsed_city
            index += 1
            continue

        date_label_match = _DATE_LABEL_RE.match(plain_line)
        if date_label_match:
            found = _parse_date(date_label_match.group(1))
            if found:
                if current_day:
                    current_day["date"] = found
                else:
                    start_date = found
            index += 1
            continue

        list_match = _LIST_RE.match(line)
        list_text = list_match.group(1) if list_match else None

        # Arrow route: A -> B -> C.
        arrow_source = list_text or plain_line
        arrow_parts = [part for part in _ARROW_RE.split(arrow_source) if part.strip()]
        if len(arrow_parts) > 1 and not _looks_like_note(arrow_source):
            for part in arrow_parts:
                stop = _parse_stop(part, current_day["city"] if current_day else parsed_city)
                if not stop:
                    continue
                if current_day:
                    _append_stop(current_day, stop)
                else:
                    unassigned.append(stop)
            index += 1
            continue

        if list_text is not None:
            # "步行 15 分钟到回民街" describes the bridge plus its destination.
            action = _TRANSPORT_ACTION_RE.match(list_text)
            if action:
                mode = _parse_transport(action.group(1))
                if current_day and current_day["stops"]:
                    current_day["stops"][-1].transport_to_next = mode
                destination = action.group(2).strip()
                stop = _parse_stop(destination, current_day["city"] if current_day else parsed_city)
                if stop:
                    if current_day:
                        _append_stop(current_day, stop)
                        pending_transport_dest = (
                            current_day,
                            _normalize_name(stop.name),
                        )
                    else:
                        pending_lines.append(destination)
                index += 1
                continue

            # A transport-only bullet ("步行 15 分钟") belongs to the previous stop.
            mode = _parse_transport(list_text)
            without_mode = _TRANSPORT_RE.sub("", list_text, count=1)
            if mode != TransportMode.unknown and not _clean_place_name(without_mode)[0]:
                if current_day and current_day["stops"]:
                    current_day["stops"][-1].transport_to_next = mode
                index += 1
                continue

            stop = _parse_stop(list_text, current_day["city"] if current_day else parsed_city)
            if stop:
                if (
                    current_day
                    and pending_transport_dest
                    and pending_transport_dest[0] is current_day
                    and pending_transport_dest[1] == _normalize_name(stop.name)
                    and current_day["stops"]
                ):
                    # The previous bullet was the bridge's destination
                    # ("步行到回民街"); this explicit bullet is the same place
                    # with real visit metadata. Fold only this parser artefact,
                    # never two independently written duplicate places.
                    previous = current_day["stops"][-1]
                    stop.order = previous.order
                    if (
                        stop.transport_to_next == TransportMode.unknown
                        and previous.transport_to_next != TransportMode.unknown
                    ):
                        stop.transport_to_next = previous.transport_to_next
                    current_day["stops"][-1] = stop
                elif current_day:
                    _append_stop(current_day, stop)
                else:
                    pending_lines.append(list_text)
                pending_transport_dest = None
            index += 1
            continue

        if _looks_like_note(plain_line):
            index += 1
            continue

        # Non-list body line under a day: keep only lines that contain a time
        # or an arrow-like route. This avoids treating prose paragraphs as POIs.
        if current_day and (arrival := _parse_time(plain_line)) is not None:
            stop = _parse_stop(plain_line, current_day["city"])
            if stop:
                _append_stop(current_day, stop)
        elif current_day and not _TRANSPORT_RE.search(plain_line):
            # A short standalone line under a heading may be a place heading.
            if 2 <= len(plain_line) <= 40 and not plain_line.endswith(("。", "！", "？")):
                stop = _parse_stop(plain_line, current_day["city"])
                if stop:
                    _append_stop(current_day, stop)
        elif not current_day:
            if not title and 2 <= len(plain_line) <= 80 and not _looks_like_note(plain_line):
                title = plain_line
            elif _parse_time(plain_line):
                stop = _parse_stop(plain_line, parsed_city)
                if stop:
                    pending_lines.append(plain_line)
                    unassigned.append(stop)
        index += 1

    # No explicit Day markers: make one day from the pending body lines.
    if not days:
        stops = []
        for line in pending_lines:
            stop = _parse_stop(line, parsed_city)
            if stop:
                stops.append(stop)
        if unassigned:
            stops.extend(unassigned)
            unassigned = []
        if stops or raw.strip():
            days.append(_new_day(1, None, "", parsed_city))
            days[0]["stops"] = stops
            warnings.append("未识别到 Day 标记，已归入第 1 天。")
    else:
        for line in pending_lines:
            stop = _parse_stop(line, parsed_city)
            if stop:
                unassigned.append(stop)
        if unassigned:
            warnings.append(f"有 {len(unassigned)} 个地点无法判断日期，已放入未分配地点。")

    for day in days:
        # 04 §4.9 / §7.4: duplicate names are real user data. Keep every
        # parsed stop and let the confirmation page surface duplicates.
        for order, stop in enumerate(day["stops"], start=1):
            stop.order = order
        if not day["title"]:
            day["title"] = f"第 {day['day_number']} 天"
        if not day["stops"]:
            warnings.append(f"第 {day['day_number']} 天没有识别到地点。")

    # A missing date on the first day may be recovered from any day date.
    if not start_date:
        first_index = next((offset for offset, day in enumerate(days) if day["date"]), None)
        if first_index is not None:
            first_date = date.fromisoformat(days[first_index]["date"])
            start_date = (first_date - timedelta(days=first_index)).isoformat()
    if start_date:
        for offset, day in enumerate(days):
            if not day["date"]:
                day["date"] = _add_days(start_date, offset)
    else:
        warnings.append("未识别到明确日期，请在确认页设置出发日期。")

    if not parsed_city:
        parsed_city = next((day["city"] for day in days if day["city"]), None)
    if not parsed_city:
        warnings.append("未识别到目的地城市，请在确认页补充。")

    cities: list[str] = []
    if parsed_city:
        cities.append(parsed_city)
    for day in days:
        if day["city"] and day["city"] not in cities:
            cities.append(day["city"])

    if not title:
        title = (title_hint or "").strip() or (f"{parsed_city}行程" if parsed_city else "我的行程")
    title = re.sub(r"\.(?:md|markdown|txt)$", "", title, flags=re.IGNORECASE).strip() or "我的行程"

    if len(documents or []) > 1:
        warnings.append(f"已合并 {len(documents)} 份资料，请检查顺序与内容冲突。")

    plan_days = [
        ExtractDay(
            day_number=day["day_number"],
            date=day["date"],
            title=day["title"],
            city=day["city"],
            stops=day["stops"],
            notes=day["notes"],
        )
        for day in days
    ]
    end_date = plan_days[-1].date if plan_days and plan_days[-1].date else (
        _add_days(start_date, len(plan_days) - 1) if start_date and plan_days else None
    )

    return ExtractPlan(
        title=title,
        cities=cities,
        start_date=start_date,
        end_date=end_date,
        days=plan_days,
        unassigned_stops=unassigned,
        warnings=warnings,
        conflicts=conflicts,
        source="local",
        documents=documents or [],
    )
