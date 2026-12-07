from __future__ import annotations

import re
from datetime import date, timedelta
from pathlib import Path
from typing import Any

from fastapi import APIRouter, File, Form, UploadFile

from app.config import get_settings
from app.schemas.extraction import ExtractDocument, ExtractPlan, InformationSource
from app.schemas.common import TransportMode
from app.services.ai.client import AiExtractionClient, AiImage
from app.services.parsers.markdown import parse_markdown
from app.services.parsers.mindmap import parse_mindmap_file
from app.services.parsers.merge import merge_plans
from app.utils.errors import AppError
from app.utils.response import ok

router = APIRouter(tags=["extract"])

_TEXT_SUFFIXES = {".md", ".markdown", ".txt"}
_MINDMAP_SUFFIXES = {".xmind", ".mm", ".opml"}
_IMAGE_SUFFIXES = {".jpg", ".jpeg", ".png", ".webp"}
_MAX_TEXT_CHARS = 200_000
_TIME_RE = re.compile(r"^([01]\d|2[0-3]):[0-5]\d$")


def _iso_date(value: str | None) -> str | None:
    if not value:
        return None
    match = re.search(r"(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})", value)
    if not match:
        return None
    try:
        return date(int(match.group(1)), int(match.group(2)), int(match.group(3))).isoformat()
    except ValueError:
        return None


def _normalize_plan(plan: ExtractPlan) -> ExtractPlan:
    """Normalize AI/local output before it reaches the confirmation page."""

    plan.title = (plan.title or "").strip() or "我的行程"
    plan.start_date = _iso_date(plan.start_date)
    plan.end_date = _iso_date(plan.end_date)

    for day in plan.days:
        day.date = _iso_date(day.date)

    if not plan.start_date:
        first_with_date = next(
            ((index, day.date) for index, day in enumerate(plan.days) if day.date),
            None,
        )
        if first_with_date:
            index, first_date = first_with_date
            plan.start_date = (
                date.fromisoformat(first_date) - timedelta(days=index)
            ).isoformat()
    if plan.start_date:
        for index, day in enumerate(plan.days):
            if not day.date:
                day.date = (
                    date.fromisoformat(plan.start_date) + timedelta(days=index)
                ).isoformat()
    if not plan.end_date and plan.days:
        plan.end_date = plan.days[-1].date or plan.start_date

    for day_index, day in enumerate(plan.days, start=1):
        day.day_number = day_index
        day.title = (day.title or "").strip() or f"第 {day_index} 天"
        day.notes = day.notes or ""
        cleaned = []
        for stop in day.stops:
            stop.name = (stop.name or stop.original_name or "").strip()
            stop.original_name = (stop.original_name or stop.name).strip()
            if not stop.name:
                continue
            stop.order = len(cleaned) + 1
            stop.required = bool(stop.required)
            stop.optional = bool(stop.optional)
            stop.notes = stop.notes or ""
            if stop.information_source is None:
                stop.information_source = InformationSource.explicit
            if stop.arrival_time and not _TIME_RE.match(stop.arrival_time):
                stop.arrival_time = None
            if stop.stay_minutes is not None:
                stop.stay_minutes = max(0, min(24 * 60, stop.stay_minutes))
            if not isinstance(stop.transport_to_next, TransportMode):
                stop.transport_to_next = TransportMode.unknown
            cleaned.append(stop)
        day.stops = cleaned

    for index, stop in enumerate(plan.unassigned_stops, start=1):
        stop.order = index
        stop.name = (stop.name or stop.original_name or "").strip()
        stop.original_name = (stop.original_name or stop.name).strip()
        stop.required = bool(stop.required)
        stop.optional = bool(stop.optional)
        stop.notes = stop.notes or ""
        if stop.information_source is None:
            stop.information_source = InformationSource.explicit
        if stop.arrival_time and not _TIME_RE.match(stop.arrival_time):
            stop.arrival_time = None
        if not isinstance(stop.transport_to_next, TransportMode):
            stop.transport_to_next = TransportMode.unknown

    plan.unassigned_stops = [stop for stop in plan.unassigned_stops if stop.name]
    plan.cities = list(dict.fromkeys(city.strip() for city in plan.cities if city and city.strip()))
    return plan


def _image_media_type(raw: bytes) -> str | None:
    if raw.startswith(b"\xff\xd8\xff"):
        return "image/jpeg"
    if raw.startswith(b"\x89PNG\r\n\x1a\n"):
        return "image/png"
    if raw[:4] == b"RIFF" and raw[8:12] == b"WEBP":
        return "image/webp"
    return None


def _decode(raw: bytes) -> str:
    for encoding in ("utf-8-sig", "utf-8", "gb18030"):
        try:
            return raw.decode(encoding)
        except UnicodeDecodeError:
            continue
    raise AppError(
        "FILE_ENCODING_UNSUPPORTED",
        "文件编码无法识别，请另存为 UTF-8 后重试",
        status_code=422,
    )


@router.post("/extract")
async def extract_itinerary(
    text: str | None = Form(default=None),
    city: str | None = Form(default=None),
    files: list[UploadFile] | None = File(default=None),
) -> dict[str, Any]:
    """Extract an itinerary from text, Markdown/TXT, mind maps and images.

    Images are sent to the configured multimodal AI. Mind maps are parsed
    locally with safe ZIP/XML handling. Multiple sources are merged with
    conflict warnings; coordinates still only come from later AMap matching.
    """

    settings = get_settings()
    uploads = files or []
    if len(uploads) > settings.max_upload_files:
        raise AppError(
            "TOO_MANY_FILES",
            f"一次最多上传 {settings.max_upload_files} 个文件",
            status_code=413,
        )

    max_file_bytes = settings.max_file_size_mb * 1024 * 1024
    max_total_bytes = settings.max_upload_total_mb * 1024 * 1024
    total_bytes = 0
    text_chunks: list[str] = []
    text_documents: list[ExtractDocument] = []
    mindmap_plans: list[ExtractPlan] = []
    mindmap_documents: list[ExtractDocument] = []
    images: list[AiImage] = []
    image_documents: list[ExtractDocument] = []
    all_documents: list[ExtractDocument] = []

    pasted = (text or "").strip()
    if pasted:
        if len(pasted) > _MAX_TEXT_CHARS:
            raise AppError("EXTRACT_TOO_LARGE", "粘贴的文字过长，请拆分后再试", status_code=413)
        text_chunks.append(pasted)
        document = ExtractDocument(
            name="粘贴文字",
            type="text",
            size=len(pasted.encode("utf-8")),
        )
        text_documents.append(document)
        all_documents.append(document)

    for upload in uploads:
        name = upload.filename or "untitled"
        suffix = Path(name).suffix.lower()
        if suffix not in _TEXT_SUFFIXES | _MINDMAP_SUFFIXES | _IMAGE_SUFFIXES:
            raise AppError(
                "UNSUPPORTED_FILE_TYPE",
                "支持 Markdown/TXT、XMind/FreeMind/OPML 和 JPG/PNG/WebP",
                status_code=415,
            )

        raw = await upload.read(max_file_bytes + 1)
        if len(raw) > max_file_bytes:
            raise AppError(
                "FILE_TOO_LARGE",
                f"单个文件不能超过 {settings.max_file_size_mb} MB",
                status_code=413,
            )
        total_bytes += len(raw)
        if total_bytes > max_total_bytes:
            raise AppError(
                "UPLOAD_TOO_LARGE",
                f"本次上传总大小不能超过 {settings.max_upload_total_mb} MB",
                status_code=413,
            )

        if suffix in _TEXT_SUFFIXES:
            content = _decode(raw)
            text_chunks.append(content)
            document = ExtractDocument(
                name=name,
                type="markdown" if suffix in {".md", ".markdown"} else "text",
                size=len(raw),
            )
            text_documents.append(document)
            all_documents.append(document)
        elif suffix in _MINDMAP_SUFFIXES:
            plans = parse_mindmap_file(suffix, raw, file_name=name, city=city)
            mindmap_plans.extend(plans)
            document = ExtractDocument(
                name=name,
                type={
                    ".xmind": "xmind",
                    ".mm": "freemind",
                    ".opml": "opml",
                }.get(suffix, "text"),
                size=len(raw),
            )
            mindmap_documents.append(document)
            all_documents.append(document)
        else:
            media_type = _image_media_type(raw)
            if not media_type:
                raise AppError(
                    "IMAGE_INVALID",
                    f"{name} 不是有效的 JPG / PNG / WebP 图片",
                    status_code=422,
                )
            images.append(AiImage(name=name, media_type=media_type, data=raw))
            document = ExtractDocument(name=name, type="image", size=len(raw))
            image_documents.append(document)
            all_documents.append(document)

    combined = "\n\n---\n\n".join(chunk for chunk in text_chunks if chunk.strip())
    if len(combined) > _MAX_TEXT_CHARS:
        raise AppError("EXTRACT_TOO_LARGE", "导入内容过长，请拆分后再试", status_code=413)

    local_plans: list[ExtractPlan] = []
    for content, document in zip(text_chunks, text_documents):
        if not content.strip():
            continue
        hint = None if document.name == "粘贴文字" else Path(document.name).stem
        local_plans.append(
            parse_markdown(
                content,
                city=city,
                title_hint=hint,
                documents=[document],
            )
        )
    local_plans.extend(mindmap_plans)

    vision_enabled = settings.ai_configured and settings.ai_supports_vision
    if images and not local_plans and not combined.strip():
        if not settings.ai_configured:
            raise AppError(
                "AI_REQUIRED",
                "图片识别需要配置 AI Key；也可以先粘贴文字或上传思维导图",
                status_code=503,
            )
        if not vision_enabled:
            raise AppError(
                "AI_VISION_REQUIRED",
                "当前 AI 模型是文本模型，图片识别需要支持视觉的模型；也可以先粘贴文字或上传思维导图",
                status_code=503,
            )

    ai_plan: ExtractPlan | None = None
    ai_warning: str | None = None
    ai_images = images if vision_enabled else []
    if settings.ai_configured and (combined.strip() or ai_images):
        try:
            ai_plan, ai_warning = await AiExtractionClient().extract(combined, city, ai_images)
        except Exception:  # noqa: BLE001 - AI must never block local extraction
            ai_warning = "AI 识别暂时不可用，已改用本地解析。"

    if ai_plan and not any(day.stops for day in ai_plan.days) and not ai_plan.unassigned_stops:
        ai_plan = None

    # A vision provider may reject one image while the text is still valuable.
    # Retry once without images so the AI text path can still be used.
    ai_text_only_fallback = False
    if (
        ai_plan is None
        and vision_enabled
        and images
        and combined.strip()
        and settings.ai_configured
    ):
        try:
            ai_plan, _ = await AiExtractionClient().extract(combined, city, [])
            if ai_plan and ai_plan.days:
                ai_text_only_fallback = True
            else:
                ai_plan = None
        except Exception:  # noqa: BLE001
            ai_plan = None

    if images and not vision_enabled:
        if not settings.ai_configured:
            if not local_plans and not ai_plan:
                raise AppError(
                    "AI_REQUIRED",
                    "图片识别需要配置 AI Key；也可以先粘贴文字或上传思维导图",
                    status_code=503,
                )
            ai_warning = f"未配置 AI Key，已跳过 {len(images)} 张图片。"
        elif not local_plans and not ai_plan:
            raise AppError(
                "AI_VISION_REQUIRED",
                "当前 AI 模型是文本模型，图片识别需要支持视觉的模型",
                status_code=503,
            )
        else:
            ai_warning = f"当前 AI 模型不支持图片，已跳过 {len(images)} 张图片。"
    elif images and not ai_plan:
        if not local_plans:
            raise AppError(
                "IMAGE_RECOGNITION_FAILED",
                "图片识别没有成功，请重试或补充文字 / 思维导图",
                retryable=True,
                status_code=502,
            )
        ai_warning = "图片识别没有成功，已使用文字 / 思维导图结果。"
    elif images and ai_text_only_fallback:
        ai_warning = f"图片识别没有成功，已使用文字识别结果，并跳过 {len(images)} 张图片。"

    if not local_plans and not ai_plan:
        raise AppError(
            "EXTRACT_EMPTY",
            "请粘贴文字、上传 Markdown / 思维导图，或配置 AI 后上传图片",
            status_code=422,
        )

    if ai_plan:
        plans_to_merge = [ai_plan, *mindmap_plans]
    else:
        plans_to_merge = local_plans
    try:
        plan = merge_plans(plans_to_merge, all_documents)
    except ValueError as exc:
        raise AppError(
            "EXTRACT_NO_PLACES",
            "没有识别到地点，请检查文件内容后重试",
            status_code=422,
        ) from exc

    plan = _normalize_plan(plan)
    plan.documents = all_documents
    if city and city not in plan.cities:
        plan.cities.insert(0, city)
    if not plan.cities and city:
        plan.cities = [city]
    if ai_warning and ai_warning not in plan.warnings:
        plan.warnings.append(ai_warning)

    has_stops = any(day.stops for day in plan.days) or bool(plan.unassigned_stops)
    if not has_stops:
        raise AppError(
            "EXTRACT_NO_PLACES",
            "没有识别到地点，请检查文件内容或补充文字后重试",
            status_code=422,
        )

    return ok(plan.model_dump(by_alias=True, mode="json"))
