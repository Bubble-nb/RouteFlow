import base64
import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.services.parsers.markdown import parse_markdown


@pytest.fixture(autouse=True)
def disable_ai_for_tests(monkeypatch):
    # Keep the suite deterministic; live AI calls are a separate smoke test.
    from app.api import extract as extract_module

    settings = extract_module.get_settings().model_copy(update={"ai_api_key": ""})
    monkeypatch.setattr(extract_module, "get_settings", lambda: settings)

SAMPLE = """# 西安三日游

目的地：西安
日期：2026-11-28

## Day 1 · 城墙以内
- 09:00 钟楼（游览 1 小时，必去）
- 步行 15 分钟到回民街
- 09:40 回民街（停留 60 分钟）
- 11:00 西安城墙永宁门（游览 90 分钟）

## Day 2 · 雁塔以南
1. 09:30 陕西历史博物馆
2. 11:30 大雁塔
3. 14:00 大唐芙蓉园
"""


def test_markdown_parser_preserves_days_order_times_and_transport() -> None:
    plan = parse_markdown(SAMPLE, city="西安")

    assert plan.title == "西安三日游"
    assert plan.cities == ["西安"]
    assert plan.start_date == "2026-11-28"
    assert plan.end_date == "2026-11-29"
    assert [day.day_number for day in plan.days] == [1, 2]
    assert plan.days[0].title == "城墙以内"
    assert [stop.name for stop in plan.days[0].stops] == [
        "钟楼",
        "回民街",
        "西安城墙永宁门",
    ]
    assert plan.days[0].stops[0].arrival_time == "09:00"
    assert plan.days[0].stops[0].stay_minutes == 60
    assert plan.days[0].stops[0].transport_to_next.value == "walking"
    assert plan.days[0].stops[0].required is True


def test_parser_never_emits_coordinates_or_poi_ids() -> None:
    plan = parse_markdown(SAMPLE, city="西安")
    payload = plan.model_dump(by_alias=True, mode="json")

    assert "longitude" not in str(payload)
    assert "latitude" not in str(payload)
    assert "poiId" not in str(payload)
    assert all(stop["name"] for day in payload["days"] for stop in day["stops"])


def test_parser_handles_arrow_routes_and_unassigned_places() -> None:
    plan = parse_markdown(
        """西安两日
Day 1
钟楼 -> 回民街 -> 城墙
Day 2
- 大雁塔
""",
        city="西安",
    )

    assert [stop.name for stop in plan.days[0].stops] == ["钟楼", "回民街", "城墙"]
    assert [stop.name for stop in plan.days[1].stops] == ["大雁塔"]


def test_parser_reads_markdown_tables() -> None:
    plan = parse_markdown(
        """Day 1
| 时间 | 地点 | 停留 | 交通 |
| --- | --- | --- | --- |
| 09:00 | 钟楼 | 60分钟 | 步行 |
| 10:30 | 回民街 | 45分钟 | 步行 |
""",
        city="西安",
    )

    assert [stop.name for stop in plan.days[0].stops] == ["钟楼", "回民街"]
    assert plan.days[0].stops[0].arrival_time == "09:00"
    assert plan.days[0].stops[0].stay_minutes == 60


def test_extract_api_returns_structured_plan_without_coordinates() -> None:
    with TestClient(app) as client:
        response = client.post(
            "/api/v1/extract",
            data={"text": SAMPLE, "city": "西安"},
        )

    assert response.status_code == 200
    payload = response.json()
    assert payload["success"] is True
    data = payload["data"]
    assert data["source"] == "local"
    assert data["title"] == "西安三日游"
    assert len(data["days"]) == 2
    assert "poiId" not in str(data)
    assert "longitude" not in str(data)


def test_extract_api_rejects_empty_input() -> None:
    with TestClient(app) as client:
        response = client.post("/api/v1/extract", data={"text": "   "})

    assert response.status_code == 422
    assert response.json()["error"]["code"] == "EXTRACT_EMPTY"


def test_extract_api_accepts_freemind_without_ai() -> None:
    freemind = """<map><node TEXT="西安两日">
      <node TEXT="Day 1"><node TEXT="钟楼"/><node TEXT="回民街"/></node>
      <node TEXT="Day 2"><node TEXT="大雁塔"/></node>
    </node></map>""".encode("utf-8")

    with TestClient(app) as client:
        response = client.post(
            "/api/v1/extract",
            data={"city": "西安"},
            files=[("files", ("西安.mm", freemind, "application/xml"))],
        )

    assert response.status_code == 200
    data = response.json()["data"]
    assert data["documents"][0]["type"] == "freemind"
    assert [stop["name"] for stop in data["days"][0]["stops"]] == ["钟楼", "回民街"]


PNG_1X1 = base64.b64decode(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DxHwAFAAH/iZk9HQAAAABJRU5ErkJggg=="
)

def test_image_only_requires_ai_when_not_configured() -> None:
    with TestClient(app) as client:
        response = client.post(
            "/api/v1/extract",
            data={"city": "西安"},
            files=[("files", ("guide.png", PNG_1X1, "image/png"))],
        )

    assert response.status_code == 503
    assert response.json()["error"]["code"] == "AI_REQUIRED"


def test_image_with_text_falls_back_local_when_ai_missing() -> None:
    with TestClient(app) as client:
        response = client.post(
            "/api/v1/extract",
            data={"text": "Day 1\n钟楼", "city": "西安"},
            files=[("files", ("guide.png", PNG_1X1, "image/png"))],
        )

    assert response.status_code == 200
    data = response.json()["data"]
    assert data["source"] == "local"
    assert data["days"][0]["stops"][0]["name"] == "钟楼"
    assert any("图片" in warning for warning in data["warnings"])


def test_extract_api_merges_text_and_freemind_sources() -> None:
    freemind = """<map><node TEXT="西安两日">
      <node TEXT="Day 1"><node TEXT="回民街"/></node>
      <node TEXT="Day 2"><node TEXT="大雁塔"/></node>
    </node></map>""".encode("utf-8")

    with TestClient(app) as client:
        response = client.post(
            "/api/v1/extract",
            data={"text": "Day 1\n钟楼", "city": "西安"},
            files=[("files", ("西安.mm", freemind, "application/xml"))],
        )

    assert response.status_code == 200
    data = response.json()["data"]
    names = [stop["name"] for day in data["days"] for stop in day["stops"]]
    assert "钟楼" in names and "回民街" in names and "大雁塔" in names
    assert {document["type"] for document in data["documents"]} == {"text", "freemind"}


def test_extract_api_rejects_unsupported_file_type() -> None:
    with TestClient(app) as client:
        response = client.post(
            "/api/v1/extract",
            data={"city": "西安"},
            files=[("files", ("guide.pdf", b"%PDF-1.7", "application/pdf"))],
        )

    assert response.status_code == 415
    assert response.json()["error"]["code"] == "UNSUPPORTED_FILE_TYPE"


def test_extract_api_rejects_invalid_image_bytes() -> None:
    with TestClient(app) as client:
        response = client.post(
            "/api/v1/extract",
            data={"city": "西安"},
            files=[("files", ("not-an-image.png", b"plain text", "image/png"))],
        )

    assert response.status_code == 422
    assert response.json()["error"]["code"] == "IMAGE_INVALID"


def test_extract_api_rejects_too_many_files() -> None:
    files = [
        ("files", (f"day-{index}.md", b"Day 1\n\xe9\x92\x9f\xe6\xa5\xbc", "text/markdown"))
        for index in range(11)
    ]
    with TestClient(app) as client:
        response = client.post("/api/v1/extract", files=files)

    assert response.status_code == 413
    assert response.json()["error"]["code"] == "TOO_MANY_FILES"


def test_ai_text_payload_normalizes_chinese_transport_and_times() -> None:
    from app.schemas.extraction import ExtractPlan
    from app.services.ai.client import _normalize_text_payload

    payload = {
        "title": "西安两日",
        "cities": ["西安"],
        "days": [
            {
                "dayNumber": 1,
                "title": "第一天",
                "stops": [
                    {
                        "name": "钟楼",
                        "arrivalTime": "上午",
                        "transportToNext": "步行",
                        "informationSource": "原文",
                    },
                    {
                        "name": "回民街",
                        "arrivalTime": "10:30",
                        "transportToNext": "地铁",
                        "stayMinutes": "60分钟",
                    },
                ],
            }
        ],
        "unassignedStops": [],
    }
    plan = ExtractPlan.model_validate(_normalize_text_payload(payload, "西安"))
    assert [stop.name for stop in plan.days[0].stops] == ["钟楼", "回民街"]
    assert plan.days[0].stops[0].arrival_time is None
    assert plan.days[0].stops[0].transport_to_next.value == "walking"
    assert plan.days[0].stops[0].information_source.value == "explicit"
    assert plan.days[0].stops[1].arrival_time == "10:30"
    assert plan.days[0].stops[1].transport_to_next.value == "transit"
    assert plan.days[0].stops[1].stay_minutes == 60
