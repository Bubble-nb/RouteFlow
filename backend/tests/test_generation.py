import json

import pytest


def _payload(extra: dict | None = None) -> dict:
    data = {
        "requestId": "req-guide-1",
        "style": "xiaohongshu",
        "language": "zh-CN",
        "targetLength": 500,
        "customInstruction": None,
        "facts": [
            {
                "ref": "F001",
                "day": "Day 1",
                "place": "北山街",
                "text": "从湖边走到旧巷。",
                "sourceKind": "user_note",
            }
        ],
        "warnings": [],
    }
    if extra:
        data.update(extra)
    return data


def test_guide_endpoint_returns_structured_result(monkeypatch) -> None:
    from fastapi.testclient import TestClient

    from app.api import generation as generation_module
    from app.main import app
    from app.schemas.generation import GuideResult

    async def fake_generate(self, request):
        assert request.request_id == "req-guide-1"
        return GuideResult.model_validate(
            {
                "title": "湖边慢慢走",
                "intro": "一段真实的杭州记录。",
                "sections": [
                    {
                        "heading": "Day 1",
                        "paragraphs": [
                            {
                                "text": "从湖边走到旧巷，桂花落在石阶上。",
                                "kind": "recorded",
                                "factRefs": ["F001"],
                            }
                        ],
                    }
                ],
                "hashtags": ["#杭州散步"],
                "warnings": [],
            }
        )

    monkeypatch.setattr(
        generation_module.AiExtractionClient,
        "generate_guide",
        fake_generate,
    )
    with TestClient(app) as client:
        response = client.post("/api/v1/generation/guide", json=_payload())
    assert response.status_code == 200
    body = response.json()
    assert body["success"] is True
    assert body["data"]["title"] == "湖边慢慢走"
    assert body["data"]["sections"][0]["paragraphs"][0]["factRefs"] == ["F001"]


def test_guide_request_rejects_unknown_fields_and_duplicate_refs() -> None:
    from pydantic import ValidationError

    from app.schemas.generation import GuideRequest

    with pytest.raises(ValidationError):
        GuideRequest.model_validate(_payload({"unexpected": True}))
    duplicate = _payload()
    duplicate["facts"].append(dict(duplicate["facts"][0]))
    with pytest.raises(ValidationError):
        GuideRequest.model_validate(duplicate)


def test_guide_client_rejects_unknown_fact_reference(monkeypatch) -> None:
    from app.config import get_settings
    from app.services.ai.client import AiExtractionClient
    from app.schemas.generation import GuideRequest

    settings = get_settings().model_copy(
        update={"ai_api_key": "test-key", "ai_provider": "openai"}
    )
    client = AiExtractionClient(settings)

    async def fake_completion(*args, **kwargs):
        return json.dumps(
            {
                "title": "标题",
                "intro": "",
                "sections": [
                    {
                        "heading": "Day 1",
                        "paragraphs": [
                            {
                                "text": "没有依据的内容",
                                "kind": "recorded",
                                "factRefs": ["F999"],
                            }
                        ],
                    }
                ],
                "hashtags": [],
                "warnings": [],
            },
            ensure_ascii=False,
        )

    monkeypatch.setattr(client, "_openai_compatible", fake_completion)
    with pytest.raises(ValueError):
        import asyncio

        asyncio.run(client.generate_guide(GuideRequest.model_validate(_payload())))


def test_amap_capabilities_keep_unverified_mcp_disabled() -> None:
    from fastapi.testclient import TestClient

    from app.main import app

    with TestClient(app) as client:
        response = client.get("/api/v1/amap/capabilities")
        disabled = client.post("/api/v1/amap/personal-map", json={})

    assert response.status_code == 200
    data = response.json()["data"]
    assert data["uriNavigation"] is True
    assert data["personalMapLink"] is False
    assert data["cityRoadbookTemplate"] is False
    assert disabled.status_code == 503
    assert disabled.json()["error"]["code"] == "CAPABILITY_DISABLED"
