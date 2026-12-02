from fastapi.testclient import TestClient

from app.main import app


def test_health_envelope() -> None:
    with TestClient(app) as client:
        response = client.get("/api/v1/health")

    assert response.status_code == 200
    body = response.json()
    assert body["success"] is True
    assert body["data"]["status"] == "ok"
    assert body["requestId"]
    assert response.headers["x-request-id"] == body["requestId"]


def test_unknown_route_returns_404() -> None:
    with TestClient(app) as client:
        response = client.get("/api/v1/does-not-exist")
    assert response.status_code == 404
