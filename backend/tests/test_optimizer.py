from app.services.optimizer.route import _path_cost, optimize_order


def line_cost(points: list[float]) -> list[list[float]]:
    return [[abs(a - b) for b in points] for a in points]


def test_optimizer_keeps_fixed_start_and_end_and_reduces_cost() -> None:
    points = [0.0, 10.0, 1.0, 9.0, 2.0]
    cost = line_cost(points)
    original = list(range(len(points)))
    pinned = [True, False, False, False, True]

    optimized = optimize_order(cost, pinned)

    assert optimized[0] == 0
    assert optimized[-1] == 4
    assert _path_cost(optimized, cost) < _path_cost(original, cost)


def test_optimizer_keeps_locked_middle_position() -> None:
    points = [0.0, 10.0, 1.0, 9.0, 2.0]
    cost = line_cost(points)
    pinned = [True, False, True, False, True]

    optimized = optimize_order(cost, pinned)

    assert optimized[0] == 0
    assert optimized[2] == 2
    assert optimized[-1] == 4
    assert _path_cost(optimized, cost) <= _path_cost(list(range(5)), cost)


def test_all_pinned_stays_original() -> None:
    cost = line_cost([0.0, 1.0, 2.0])
    assert optimize_order(cost, [True, True, True]) == [0, 1, 2]


def test_no_anchors_returns_a_permutation_not_worse_than_a_bad_original() -> None:
    points = [0.0, 10.0, 1.0, 9.0, 2.0]
    cost = line_cost(points)
    optimized = optimize_order(cost, [False] * 5)

    assert sorted(optimized) == list(range(5))
    assert _path_cost(optimized, cost) <= _path_cost(list(range(5)), cost)


def test_optimize_api_uses_matrix_and_respects_fixed_bounds(monkeypatch) -> None:
    from fastapi.testclient import TestClient

    from app.api import optimize as optimize_module
    from app.main import app
    from app.services.amap.matrix import RoadMatrix

    points = [0.0, 10.0, 1.0, 9.0, 2.0]
    distances = [[abs(a - b) * 1000 for b in points] for a in points]
    durations = [[abs(a - b) * 100 for b in points] for a in points]

    async def fake_matrix(client, coordinates, mode=None, city=None):
        return RoadMatrix(distances=distances, durations=durations, source="road")

    monkeypatch.setattr(optimize_module, "build_road_matrix", fake_matrix)

    payload = {
        "stops": [
            {
                "id": f"s{index}",
                "name": f"St {index}",
                "longitude": 108.9 + index / 1000,
                "latitude": 34.2 + index / 1000,
                "orderLocked": False,
                "timeLocked": False,
                "required": False,
                "optional": False,
            }
            for index in range(5)
        ],
        "mode": "driving",
        "objective": "distance",
        "city": "西安",
        "fixedStart": True,
        "fixedEnd": True,
    }

    with TestClient(app) as client:
        response = client.post("/api/v1/optimize", json=payload)

    assert response.status_code == 200
    data = response.json()["data"]
    assert data["feasible"] is True
    assert data["improved"] is True
    assert data["optimizedOrder"][0]["id"] == "s0"
    assert data["optimizedOrder"][-1]["id"] == "s4"
    assert data["savedDistanceMeters"] > 0
    assert data["matrixSource"] == "road"
    assert data["algorithm"] in {
        "exact-dp (small n)",
        "nearest-neighbor+2-opt",
    }
    assert all(item["satisfied"] for item in data["constraints"])


def test_incomplete_real_matrix_keeps_original(monkeypatch) -> None:
    from fastapi.testclient import TestClient

    from app.api import optimize as optimize_module
    from app.main import app
    from app.services.amap.matrix import RoadMatrix

    async def fake_matrix(client, coordinates, mode=None, city=None):
        return RoadMatrix(
            distances=[[0.0, 1.0], [1.0, 0.0]],
            durations=[[0.0, 1.0], [1.0, 0.0]],
            source="incomplete",
            warnings=["缺少真实成本"],
        )

    monkeypatch.setattr(optimize_module, "build_road_matrix", fake_matrix)
    payload = {
        "stops": [
            {
                "id": "a",
                "name": "A",
                "longitude": 120.1,
                "latitude": 30.1,
                "orderLocked": False,
                "timeLocked": False,
            },
            {
                "id": "b",
                "name": "B",
                "longitude": 120.2,
                "latitude": 30.2,
                "orderLocked": False,
                "timeLocked": False,
            },
        ],
        "mode": "walking",
        "objective": "time",
    }
    with TestClient(app) as client:
        response = client.post("/api/v1/optimization/route", json=payload)

    assert response.status_code == 200
    data = response.json()["data"]
    assert data["feasible"] is False
    assert data["improved"] is False
    assert [item["id"] for item in data["optimizedOrder"]] == ["a", "b"]
    assert data["matrixSource"] == "incomplete"


def test_time_window_violation_preserves_original(monkeypatch) -> None:
    from fastapi.testclient import TestClient

    from app.api import optimize as optimize_module
    from app.main import app
    from app.services.amap.matrix import RoadMatrix

    # The cheap-looking order 0 -> 2 -> 1 arrives too late for stop 1.
    distances = [
        [0, 500, 100, 900],
        [500, 0, 500, 100],
        [100, 100, 0, 500],
        [900, 100, 500, 0],
    ]
    durations = [
        [0, 300, 60, 900],
        [300, 0, 3600, 300],
        [60, 3600, 0, 300],
        [900, 300, 300, 0],
    ]

    async def fake_matrix(client, coordinates, mode=None, city=None):
        return RoadMatrix(distances=distances, durations=durations, source="road")

    monkeypatch.setattr(optimize_module, "build_road_matrix", fake_matrix)
    payload = {
        "stops": [
            {
                "id": "a",
                "name": "A",
                "longitude": 120.0,
                "latitude": 30.0,
                "arrivalTime": "09:00",
                "stayMinutes": 0,
            },
            {
                "id": "b",
                "name": "预约点",
                "longitude": 120.1,
                "latitude": 30.1,
                "arrivalTime": "10:00",
                "stayMinutes": 0,
            },
            {
                "id": "c",
                "name": "C",
                "longitude": 120.2,
                "latitude": 30.2,
                "arrivalTime": "09:30",
                "stayMinutes": 0,
            },
            {
                "id": "d",
                "name": "D",
                "longitude": 120.3,
                "latitude": 30.3,
                "arrivalTime": "10:30",
                "stayMinutes": 0,
            },
        ],
        "mode": "walking",
        "objective": "distance",
        "fixedStart": True,
        "fixedEnd": True,
    }
    with TestClient(app) as client:
        response = client.post("/api/v1/optimize", json=payload)

    assert response.status_code == 200
    data = response.json()["data"]
    assert data["feasible"] is False
    assert data["improved"] is False
    assert [item["id"] for item in data["optimizedOrder"]] == ["a", "b", "c", "d"]
