"""XMind / FreeMind / OPML tree parsing.

The parsers preserve parent-child order, notes and date branches, then convert
the tree into the same ExtractPlan used by Markdown import. No coordinates are
ever produced here.

XML files are rejected if they contain a DOCTYPE/ENTITY declaration; XMind ZIP
archives are read in memory with entry count, uncompressed size and compression
ratio limits. Nothing is extracted to disk.
"""

from __future__ import annotations

import io
import json
import re
import zipfile
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any
from xml.etree import ElementTree as ET

from app.schemas.extraction import ExtractDay, ExtractPlan, ExtractStop
from app.services.parsers.markdown import (
    _parse_day_heading,
    _parse_stop,
    _parse_time,
    _strip_markdown,
)
from app.utils.errors import AppError

_MAX_ZIP_ENTRIES = 256
_MAX_ZIP_ENTRY_BYTES = 30 * 1024 * 1024
_MAX_ZIP_TOTAL_BYTES = 80 * 1024 * 1024
_MAX_XML_BYTES = 20 * 1024 * 1024

_DAY_GROUP_RE = re.compile(
    r"^(?:上午|下午|中午|晚上|早上|凌晨|清晨|Day\s*\d+|第\s*\d+\s*[天日]|"
    r"行程|安排|交通|住宿|酒店|美食|餐饮|早餐|午餐|晚餐|备注|提示|注意|"
    r"推荐|必去|备选|景点|路线|市区|周边)\s*$",
    re.IGNORECASE,
)


@dataclass
class MindNode:
    title: str
    notes: str = ""
    children: list["MindNode"] = field(default_factory=list)


def _local(tag: str) -> str:
    return tag.rsplit("}", 1)[-1].lower()


def _safe_xml(data: bytes) -> ET.Element:
    if len(data) > _MAX_XML_BYTES:
        raise AppError("MINDMAP_TOO_LARGE", "思维导图文件过大", status_code=413)
    lowered = data.lower()
    if b"<!doctype" in lowered or b"<!entity" in lowered:
        raise AppError(
            "UNSAFE_XML",
            "思维导图包含不安全的外部实体声明，已拒绝解析",
            status_code=422,
        )
    try:
        return ET.fromstring(data)
    except ET.ParseError as exc:
        raise AppError(
            "MINDMAP_INVALID",
            "思维导图 XML 无法解析，请确认文件没有损坏",
            status_code=422,
        ) from exc


def _text(element: ET.Element | None) -> str:
    if element is None:
        return ""
    return _strip_markdown("".join(element.itertext()))


# ---------------------------------------------------------------------------
# XMind
# ---------------------------------------------------------------------------


def _xmind_topic_node(topic: dict[str, Any]) -> MindNode:
    title = str(topic.get("title") or "").strip()
    notes = ""
    raw_notes = topic.get("notes")
    if isinstance(raw_notes, dict):
        plain = raw_notes.get("plain")
        if isinstance(plain, dict):
            notes = str(plain.get("content") or "").strip()
        elif isinstance(plain, str):
            notes = plain.strip()
    children_raw = topic.get("children")
    attached: list[Any] = []
    if isinstance(children_raw, dict):
        value = children_raw.get("attached")
        if isinstance(value, list):
            attached = value
    children = [_xmind_topic_node(child) for child in attached if isinstance(child, dict)]
    return MindNode(title=title, notes=notes, children=children)


def _xmind_json_sheets(data: bytes) -> list[tuple[str, MindNode]]:
    try:
        payload = json.loads(data.decode("utf-8-sig"))
    except (UnicodeDecodeError, json.JSONDecodeError) as exc:
        raise AppError("XDATA_INVALID", "XMind content.json 无法解析", status_code=422) from exc

    items: list[Any]
    if isinstance(payload, list):
        items = payload
    elif isinstance(payload, dict) and isinstance(payload.get("sheets"), list):
        items = payload["sheets"]
    elif isinstance(payload, dict):
        items = [payload]
    else:
        items = []

    sheets: list[tuple[str, MindNode]] = []
    for item in items:
        if not isinstance(item, dict):
            continue
        root_topic = item.get("rootTopic") or item.get("root") or item.get("topic")
        if not isinstance(root_topic, dict):
            continue
        sheet_title = str(item.get("title") or "").strip()
        sheets.append((sheet_title, _xmind_topic_node(root_topic)))
    return sheets


def _xmind_xml_topic(topic: ET.Element) -> MindNode:
    title = ""
    notes = ""
    children: list[MindNode] = []
    for child in list(topic):
        name = _local(child.tag)
        if name == "title":
            title = _text(child)
        elif name == "notes":
            notes = _text(child)
        elif name == "children":
            for topics in list(child):
                if _local(topics.tag) != "topics":
                    continue
                if str(topics.get("type") or "attached").lower() not in {"attached", ""}:
                    continue
                for nested in list(topics):
                    if _local(nested.tag) == "topic":
                        children.append(_xmind_xml_topic(nested))
    return MindNode(title=title, notes=notes, children=children)


def _xmind_xml_sheets(data: bytes) -> list[tuple[str, MindNode]]:
    root = _safe_xml(data)
    sheets: list[tuple[str, MindNode]] = []
    for element in root.iter():
        if _local(element.tag) != "sheet":
            continue
        sheet_title = ""
        root_topic: ET.Element | None = None
        for child in list(element):
            name = _local(child.tag)
            if name == "title":
                sheet_title = _text(child)
            elif name == "topic" and root_topic is None:
                root_topic = child
        if root_topic is None:
            for candidate in element.iter():
                if _local(candidate.tag) == "topic":
                    root_topic = candidate
                    break
        if root_topic is not None:
            sheets.append((sheet_title, _xmind_xml_topic(root_topic)))
    return sheets


def _safe_zip_read(data: bytes) -> bytes:
    try:
        archive = zipfile.ZipFile(io.BytesIO(data))
    except zipfile.BadZipFile as exc:
        raise AppError("XMINDS_INVALID", "XMind 文件不是有效的压缩包", status_code=422) from exc

    with archive:
        infos = archive.infolist()
        if len(infos) > _MAX_ZIP_ENTRIES:
            raise AppError("XMINDS_UNSAFE", "XMind 文件条目过多，已拒绝解析", status_code=422)
        total = 0
        names: dict[str, str] = {}
        for info in infos:
            parts = Path(info.filename).parts
            if info.filename.startswith("/") or ".." in parts:
                raise AppError("XMINDS_UNSAFE", "XMind 文件包含不安全路径", status_code=422)
            if info.flag_bits & 0x1:
                raise AppError("XMINDS_UNSAFE", "不支持加密的 XMind 文件", status_code=422)
            if info.file_size > _MAX_ZIP_ENTRY_BYTES:
                raise AppError("XMINDS_UNSAFE", "XMind 解压后单文件过大", status_code=413)
            total += info.file_size
            if total > _MAX_ZIP_TOTAL_BYTES:
                raise AppError("XMINDS_UNSAFE", "XMind 解压后总大小过大", status_code=413)
            if info.compress_size and info.file_size / info.compress_size > 1000:
                raise AppError("XMINDS_UNSAFE", "XMind 压缩比异常，已拒绝解析", status_code=422)
            names[info.filename.lstrip("./")] = info.filename

        for candidate in ("content.json", "content.xml"):
            if candidate in names:
                return archive.read(names[candidate])
        for normalized_name, actual_name in names.items():
            if normalized_name.endswith("/content.json") or normalized_name.endswith("/content.xml"):
                return archive.read(actual_name)
    raise AppError("XMINDS_INVALID", "XMind 文件缺少 content.json / content.xml", status_code=422)


# ---------------------------------------------------------------------------
# FreeMind / OPML
# ---------------------------------------------------------------------------


def _xml_note(element: ET.Element) -> str:
    notes = element.get("_note") or element.get("NOTE") or ""
    for child in element.iter():
        if _local(child.tag) == "richcontent" and str(child.get("TYPE", "")).upper() == "NOTE":
            notes = _text(child)
            break
    return notes


def _freemind_node(element: ET.Element) -> MindNode:
    title = (element.get("TEXT") or element.get("text") or "").strip()
    children = [
        _freemind_node(child)
        for child in list(element)
        if _local(child.tag) == "node"
    ]
    return MindNode(title=_strip_markdown(title), notes=_xml_note(element), children=children)


def _opml_node(element: ET.Element) -> MindNode:
    title = (element.get("text") or element.get("title") or element.get("TEXT") or "").strip()
    note = element.get("_note") or element.get("note") or ""
    children = [
        _opml_node(child)
        for child in list(element)
        if _local(child.tag) == "outline"
    ]
    return MindNode(title=_strip_markdown(title), notes=note.strip(), children=children)


# ---------------------------------------------------------------------------
# Tree -> ExtractPlan
# ---------------------------------------------------------------------------


def _find_day_nodes(root: MindNode) -> list[MindNode]:
    direct = [child for child in root.children if _parse_day_heading(child.title)]
    if direct:
        return direct
    found: list[MindNode] = []

    def walk(node: MindNode) -> None:
        for child in node.children:
            if _parse_day_heading(child.title):
                found.append(child)
            else:
                walk(child)

    walk(root)
    return found


def _collect_stops(
    node: MindNode,
    *,
    city: str | None,
    path: list[str] | None = None,
    include_self: bool = False,
    max_depth: int = 20,
) -> list[ExtractStop]:
    if max_depth <= 0:
        return []
    parent_path = list(path or [])
    stops: list[ExtractStop] = []

    if include_self and node.title:
        stop = _parse_stop(node.title, city)
        if stop:
            _apply_node_notes(stop, node, parent_path)
            stops.append(stop)

    for child in node.children:
        if not child.title:
            continue
        if _parse_day_heading(child.title):
            continue

        is_group = bool(_DAY_GROUP_RE.match(child.title.strip()))
        has_children = bool(child.children)
        timed = bool(_parse_time(child.title))

        if is_group and not has_children:
            continue

        if has_children and not timed:
            next_path = parent_path + ([child.title] if not is_group else [])
            stops.extend(
                _collect_stops(
                    child,
                    city=city,
                    path=next_path,
                    include_self=False,
                    max_depth=max_depth - 1,
                )
            )
            continue

        stop = _parse_stop(child.title, city)
        if stop:
            _apply_node_notes(stop, child, parent_path)
            stops.append(stop)
        if has_children:
            stops.extend(
                _collect_stops(
                    child,
                    city=city,
                    path=parent_path,
                    include_self=False,
                    max_depth=max_depth - 1,
                )
            )
    return stops


def _apply_node_notes(stop: ExtractStop, node: MindNode, path: list[str]) -> None:
    parts = [*path, node.notes] if path else [node.notes]
    note = " · ".join(part for part in parts if part)
    if note:
        stop.notes = note[:500]


def _tree_to_plan(
    root: MindNode,
    *,
    sheet_title: str,
    file_name: str,
    city: str | None,
) -> ExtractPlan:
    title = root.title.strip()
    if not title or title.lower().startswith("sheet"):
        title = sheet_title.strip() or Path(file_name).stem or "我的行程"
    if not title:
        title = "我的行程"

    day_nodes = _find_day_nodes(root)
    warnings: list[str] = []
    days: list[ExtractDay] = []
    unassigned: list[ExtractStop] = []

    if day_nodes:
        for index, node in enumerate(day_nodes, start=1):
            info = _parse_day_heading(node.title)
            if not info:
                continue
            number, day_date, day_title = info
            stops = _collect_stops(node, city=city)
            days.append(
                ExtractDay(
                    day_number=number or index,
                    date=day_date,
                    title=day_title or f"第 {number or index} 天",
                    city=city,
                    stops=stops,
                    notes=node.notes,
                )
            )
        day_ids = {id(node) for node in day_nodes}
        for child in root.children:
            if id(child) in day_ids or _parse_day_heading(child.title):
                continue
            leaves = _collect_stops(child, city=city)
            unassigned.extend(leaves)
        if unassigned:
            warnings.append(f"有 {len(unassigned)} 个节点不在 Day 分支下，已放入未分配地点。")
    else:
        stops = _collect_stops(root, city=city)
        days.append(ExtractDay(day_number=1, date=None, title=root.title or "第 1 天", city=city, stops=stops))
        warnings.append("思维导图未识别到 Day 分支，已归入第 1 天。")

    for index, day in enumerate(days, start=1):
        day.day_number = index
        day.title = day.title.strip() or f"第 {index} 天"
        for order, stop in enumerate(day.stops, start=1):
            stop.order = order
        if not day.stops:
            warnings.append(f"第 {index} 天没有识别到地点。")

    start_date = next((day.date for day in days if day.date), None)
    if start_date:
        for offset, day in enumerate(days):
            if not day.date:
                from datetime import date, timedelta

                day.date = (date.fromisoformat(start_date) + timedelta(days=offset)).isoformat()
    else:
        warnings.append("未识别到明确日期，请在确认页设置出发日期。")

    if not city:
        warnings.append("未识别到目的地城市，请在确认页补充。")

    return ExtractPlan(
        title=title,
        cities=[city] if city else [],
        start_date=start_date,
        end_date=days[-1].date if days else None,
        days=days,
        unassigned_stops=unassigned,
        warnings=warnings,
        source="local",
    )


# ---------------------------------------------------------------------------
# Public entry
# ---------------------------------------------------------------------------


def parse_mindmap_file(
    suffix: str,
    data: bytes,
    *,
    file_name: str,
    city: str | None = None,
) -> list[ExtractPlan]:
    suffix = suffix.lower()
    if suffix == ".xmind":
        if zipfile.is_zipfile(io.BytesIO(data)):
            content = _safe_zip_read(data)
            if content.lstrip().startswith((b"{", b"[")):
                sheets = _xmind_json_sheets(content)
            else:
                sheets = _xmind_xml_sheets(content)
        elif data.lstrip().startswith((b"{", b"[")):
            sheets = _xmind_json_sheets(data)
        else:
            sheets = _xmind_xml_sheets(data)
        if not sheets:
            raise AppError("XMINDS_INVALID", "XMind 中没有找到可读的思维导图", status_code=422)
        return [
            _tree_to_plan(root, sheet_title=sheet_title, file_name=file_name, city=city)
            for sheet_title, root in sheets
        ]

    if suffix == ".mm":
        root_element = _safe_xml(data)
        node_element = None
        for element in root_element.iter():
            if _local(element.tag) == "node":
                node_element = element
                break
        if node_element is None:
            raise AppError("MINDMAP_INVALID", "FreeMind 中没有找到节点", status_code=422)
        root = _freemind_node(node_element)
        return [_tree_to_plan(root, sheet_title="", file_name=file_name, city=city)]

    if suffix == ".opml":
        root_element = _safe_xml(data)
        outline = None
        for element in root_element.iter():
            if _local(element.tag) == "outline":
                outline = element
                break
        if outline is None:
            raise AppError("MINDMAP_INVALID", "OPML 中没有找到 outline 节点", status_code=422)
        root = _opml_node(outline)
        return [_tree_to_plan(root, sheet_title="", file_name=file_name, city=city)]

    raise AppError("UNSUPPORTED_FILE_TYPE", "不支持的思维导图格式", status_code=415)
