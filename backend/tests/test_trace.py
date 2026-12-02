def _auth_headers(client, username: str) -> tuple[dict, dict]:
    from app.api import trace as trace_module

    invite = trace_module.create_invite_codes(1)[0]
    response = client.post(
        "/api/v1/auth/register",
        json={
            "username": username,
            "password": "routeflow-pass",
            "displayName": username,
            "inviteCode": invite,
        },
    )
    assert response.status_code == 200, response.text
    data = response.json()["data"]
    return {"Authorization": f"Bearer {data['token']}"}, data["account"]


def test_trace_phase_one_create_discover_react_comment(monkeypatch, tmp_path) -> None:
    from datetime import datetime, timezone
    from fastapi.testclient import TestClient

    from app.api import trace as trace_module
    from app.main import app

    monkeypatch.setattr(trace_module, "_DB_PATH", tmp_path / "trace.sqlite3")
    base = {
        "authorId": "ignored-client-id",
        "authorName": "ignored-client-name",
        "content": "这里下午的阳光刚好落在墙上。",
        "latitude": 43.81937,
        "longitude": 125.27028,
        "poiName": "测试地点",
        "nodeType": "moment",
        "visitSource": "foreground_geolocation",
        "visitedAt": datetime.now(timezone.utc).isoformat(),
    }
    with TestClient(app) as client:
        headers_a, account_a = _auth_headers(client, "user_a")
        headers_b, account_b = _auth_headers(client, "user_b")
        unauthorized = client.post("/api/v1/trace", json=base)
        assert unauthorized.status_code == 401

        created = client.post("/api/v1/trace", json=base, headers=headers_a)
        assert created.status_code == 200, created.text
        body = created.json()["data"]
        assert body["trace"]["authorId"] == account_a["id"]
        assert body["trace"]["authorName"] == "user_a"
        node_id = body["node"]["id"]
        trace_id = body["trace"]["id"]

        nearby = client.get("/api/v1/trace/nearby?lat=43.81937&lng=125.27028&radius=500")
        assert nearby.status_code == 200
        assert nearby.json()["data"]["nodes"][0]["id"] == node_id

        detail = client.get(f"/api/v1/trace/nodes/{node_id}")
        assert detail.json()["data"]["traces"][0]["content"].startswith("这里下午")

        like = client.post(
            f"/api/v1/trace/{trace_id}/reactions",
            json={"authorId": "ignored", "kind": "like"},
            headers=headers_b,
        )
        assert like.status_code == 200
        assert like.json()["data"]["count"] == 1

        comment = client.post(
            f"/api/v1/trace/{trace_id}/comments",
            json={"authorId": "ignored", "authorName": "ignored", "content": "我也看到了"},
            headers=headers_b,
        )
        assert comment.status_code == 200
        assert comment.json()["data"]["comment"]["authorName"] == "user_b"

        profile = client.get(f"/api/v1/users/{account_a['id']}/profile")
        assert profile.status_code == 200
        assert profile.json()["data"]["account"]["displayName"] == "user_a"
        assert profile.json()["data"]["traces"][0]["id"] == trace_id

        logout = client.post("/api/v1/auth/logout", headers=headers_a)
        assert logout.status_code == 200
        rejected = client.post("/api/v1/trace", json=base, headers=headers_a)
        assert rejected.status_code == 401


def test_delete_account_removes_sessions_traces_and_public_profile(monkeypatch, tmp_path) -> None:
    from datetime import datetime, timezone
    from fastapi.testclient import TestClient

    from app.api import trace as trace_module
    from app.main import app

    monkeypatch.setattr(trace_module, "_DB_PATH", tmp_path / "trace.sqlite3")
    base = {
        "authorId": "ignored",
        "authorName": "ignored",
        "content": "这条留痕会随着账号一起消失。",
        "latitude": 43.81937,
        "longitude": 125.27028,
        "poiName": "注销测试地点",
        "nodeType": "moment",
        "visitSource": "foreground_geolocation",
        "visitedAt": datetime.now(timezone.utc).isoformat(),
    }
    with TestClient(app) as client:
        headers_a, account_a = _auth_headers(client, "delete_me")
        headers_b, _account_b = _auth_headers(client, "keep_me")
        created = client.post("/api/v1/trace", json=base, headers=headers_a)
        assert created.status_code == 200, created.text
        trace_id = created.json()["data"]["trace"]["id"]

        client.post(
            f"/api/v1/trace/{trace_id}/reactions",
            json={"authorId": "ignored", "kind": "like"},
            headers=headers_b,
        )
        client.post(
            f"/api/v1/trace/{trace_id}/comments",
            json={"authorId": "ignored", "authorName": "ignored", "content": "会一起清掉"},
            headers=headers_b,
        )

        wrong = client.request(
            "DELETE",
            "/api/v1/auth/account",
            json={"password": "wrong-password"},
            headers=headers_a,
        )
        assert wrong.status_code == 401

        deleted = client.request(
            "DELETE",
            "/api/v1/auth/account",
            json={"password": "routeflow-pass"},
            headers=headers_a,
        )
        assert deleted.status_code == 200, deleted.text
        assert deleted.json()["data"]["deleted"] is True

        assert client.get("/api/v1/auth/me", headers=headers_a).status_code == 401
        assert client.get(f"/api/v1/users/{account_a['id']}/profile").status_code == 404
        nearby = client.get("/api/v1/trace/nearby?lat=43.81937&lng=125.27028&radius=500")
        assert nearby.status_code == 200
        assert nearby.json()["data"]["nodes"] == []
        assert client.get("/api/v1/auth/me", headers=headers_b).status_code == 200

        reused_invite = trace_module.create_invite_codes(1)[0]
        reused = client.post(
            "/api/v1/auth/register",
            json={
                "username": "delete_me",
                "password": "routeflow-pass",
                "displayName": "新账号",
                "inviteCode": reused_invite,
            },
        )
        assert reused.status_code == 200, reused.text


def test_public_record_publish_profile_cover_and_unpublish(monkeypatch, tmp_path) -> None:
    from fastapi.testclient import TestClient

    from app.api import trace as trace_module
    from app.main import app

    monkeypatch.setattr(trace_module, "_DB_PATH", tmp_path / "trace.sqlite3")
    cover = (
        "data:image/png;base64,"
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9Z2S8AAAAASUVORK5CYII="
    )
    with TestClient(app) as client:
        headers, account = _auth_headers(client, "record_owner")
        published = client.put(
            "/api/v1/records/local-moment-1",
            json={
                "isPublic": True,
                "text": "今天的风从山谷里吹过来。",
                "occurredAt": "2026-11-29T10:00:00+00:00",
                "placeName": "山谷",
                "mediaCount": 2,
                "coverDataUrl": cover,
            },
            headers=headers,
        )
        assert published.status_code == 200, published.text
        body = published.json()["data"]
        assert body["published"] is True
        assert body["record"]["text"].startswith("今天的风")
        assert body["record"]["mediaCount"] == 2
        cover_url = body["record"]["coverUrl"]
        assert cover_url

        profile = client.get(f"/api/v1/users/{account['id']}/profile")
        assert profile.status_code == 200
        data = profile.json()["data"]
        assert data["recordCount"] == 1
        assert data["records"][0]["localMomentId"] == "local-moment-1"

        image = client.get(cover_url)
        assert image.status_code == 200
        assert image.headers["content-type"].startswith("image/png")
        assert len(image.content) > 20

        updated = client.put(
            "/api/v1/records/local-moment-1",
            json={
                "isPublic": True,
                "text": "改过的公开记录。",
                "occurredAt": "2026-11-29T10:00:00+00:00",
                "placeName": None,
                "mediaCount": 0,
            },
            headers=headers,
        )
        assert updated.status_code == 200
        assert updated.json()["data"]["record"]["coverUrl"] is None
        assert updated.json()["data"]["record"]["text"] == "改过的公开记录。"

        hidden = client.put(
            "/api/v1/records/local-moment-1",
            json={"isPublic": False},
            headers=headers,
        )
        assert hidden.status_code == 200
        assert hidden.json()["data"]["published"] is False
        profile = client.get(f"/api/v1/users/{account['id']}/profile")
        assert profile.json()["data"]["recordCount"] == 0

        # Unknown covers give a real 404 rather than an API envelope.
        assert client.get("/api/v1/public-records/record-missing/cover").status_code == 404

        # Deleting the account removes its public records with the identity.
        client.put(
            "/api/v1/records/local-moment-1",
            json={
                "isPublic": True,
                "text": "注销前的公开记录。",
                "occurredAt": "2026-11-29T10:00:00+00:00",
                "mediaCount": 0,
            },
            headers=headers,
        )
        deleted = client.request(
            "DELETE",
            "/api/v1/auth/account",
            json={"password": "routeflow-pass"},
            headers=headers,
        )
        assert deleted.status_code == 200
        assert client.get(f"/api/v1/users/{account['id']}/profile").status_code == 404


def test_registration_requires_a_single_use_invite(monkeypatch, tmp_path) -> None:
    from fastapi.testclient import TestClient

    from app.api import trace as trace_module
    from app.main import app

    monkeypatch.setattr(trace_module, "_DB_PATH", tmp_path / "trace.sqlite3")
    with TestClient(app) as client:
        missing = client.post(
            "/api/v1/auth/register",
            json={"username": "invited_a", "password": "routeflow-pass"},
        )
        assert missing.status_code == 422
        assert missing.json()["error"]["code"] == "INVITE_REQUIRED"

        code = trace_module.create_invite_codes(1)[0]
        first = client.post(
            "/api/v1/auth/register",
            json={
                "username": "invited_a",
                "password": "routeflow-pass",
                "inviteCode": code,
            },
        )
        assert first.status_code == 200, first.text

        repeated = client.post(
            "/api/v1/auth/register",
            json={
                "username": "invited_b",
                "password": "routeflow-pass",
                "inviteCode": code,
            },
        )
        assert repeated.status_code == 422
        assert repeated.json()["error"]["code"] == "INVITE_INVALID"

        second_code = trace_module.create_invite_codes(1)[0]
        second = client.post(
            "/api/v1/auth/register",
            json={
                "username": "invited_b",
                "password": "routeflow-pass",
                "inviteCode": second_code,
            },
        )
        assert second.status_code == 200, second.text
        assert len(trace_module.list_unused_invite_codes()) == 0


def test_comment_likes_and_content_leaderboard_are_cloud_backed(monkeypatch, tmp_path) -> None:
    from datetime import datetime, timezone
    from fastapi.testclient import TestClient

    from app.api import trace as trace_module
    from app.main import app

    monkeypatch.setattr(trace_module, "_DB_PATH", tmp_path / "trace.sqlite3")
    base = {
        "authorId": "ignored",
        "authorName": "ignored",
        "content": "用于榜单统计的留痕。",
        "latitude": 43.81937,
        "longitude": 125.27028,
        "poiName": "榜单测试地点",
        "nodeType": "moment",
        "visitSource": "foreground_geolocation",
        "visitedAt": datetime.now(timezone.utc).isoformat(),
    }
    with TestClient(app) as client:
        headers_a, account_a = _auth_headers(client, "board_author")
        headers_b, account_b = _auth_headers(client, "board_visitor")
        created = client.post("/api/v1/trace", json=base, headers=headers_a)
        assert created.status_code == 200, created.text
        trace_id = created.json()["data"]["trace"]["id"]

        # One trace like credits the trace author.
        like = client.post(
            f"/api/v1/trace/{trace_id}/reactions",
            json={"authorId": "ignored", "kind": "like"},
            headers=headers_b,
        )
        assert like.status_code == 200

        # A comment author is credited when that comment is liked.
        comment = client.post(
            f"/api/v1/trace/{trace_id}/comments",
            json={"authorId": "ignored", "authorName": "ignored", "content": "榜单评论"},
            headers=headers_b,
        )
        assert comment.status_code == 200, comment.text
        comment_id = comment.json()["data"]["comment"]["id"]
        reply = client.post(
            f"/api/v1/trace/{trace_id}/comments",
            json={
                "authorId": "ignored",
                "authorName": "ignored",
                "content": "这是一条回复",
                "parentId": comment_id,
            },
            headers=headers_b,
        )
        assert reply.status_code == 200, reply.text
        assert reply.json()["data"]["comment"]["parentId"] == comment_id
        comment_tree = client.get(f"/api/v1/trace/{trace_id}/comments").json()
        assert any(
            item["parentId"] == comment_id
            for item in comment_tree["data"]["comments"]
        )
        comment_like = client.post(
            f"/api/v1/trace/{trace_id}/comments/{comment_id}/like",
            headers=headers_a,
        )
        assert comment_like.status_code == 200, comment_like.text
        assert comment_like.json()["data"] == {"active": True, "count": 1}

        listing = client.get(f"/api/v1/trace/{trace_id}/comments", headers=headers_a)
        assert listing.json()["data"]["comments"][0]["likeCount"] == 1
        assert listing.json()["data"]["comments"][0]["liked"] is True

        toggled_off = client.post(
            f"/api/v1/trace/{trace_id}/comments/{comment_id}/like",
            headers=headers_a,
        )
        assert toggled_off.json()["data"] == {"active": False, "count": 0}
        client.post(f"/api/v1/trace/{trace_id}/comments/{comment_id}/like", headers=headers_a)

        board = client.get(
            "/api/v1/leaderboard?lat=43.81937&lng=125.27028&radius=3000"
        )
        assert board.status_code == 200, board.text
        entries = board.json()["data"]["entries"]
        assert len(entries) == 2
        trace_entry = next(entry for entry in entries if entry["kind"] == "trace")
        comment_entry = next(
            entry for entry in entries if entry["kind"] == "comment"
        )
        assert trace_entry["authorId"] == account_a["id"]
        assert trace_entry["value"] == 1
        assert trace_entry["content"] == "用于榜单统计的留痕。"
        assert trace_entry["traceContent"] == "用于榜单统计的留痕。"
        assert trace_entry["placeName"] == "榜单测试地点"
        assert trace_entry["traceAuthorId"] == account_a["id"]
        assert trace_entry["latitude"] == 43.81937
        assert trace_entry["longitude"] == 125.27028

        assert comment_entry["authorId"] == account_b["id"]
        assert comment_entry["value"] == 1
        assert comment_entry["traceId"] == trace_id
        assert comment_entry["commentId"] == comment_id
        assert comment_entry["content"] == "榜单评论"
        assert comment_entry["traceContent"] == "用于榜单统计的留痕。"
        assert comment_entry["traceAuthorId"] == account_a["id"]
        assert comment_entry["latitude"] == 43.81937
        assert comment_entry["longitude"] == 125.27028

        board_for_a = client.get(
            "/api/v1/leaderboard?lat=43.81937&lng=125.27028&radius=3000",
            headers=headers_a,
        )
        entries_a = {
            entry["kind"]: entry
            for entry in board_for_a.json()["data"]["entries"]
        }
        assert entries_a["trace"]["liked"] is False
        assert entries_a["trace"]["traceLiked"] is False
        assert entries_a["comment"]["liked"] is True
        assert entries_a["comment"]["traceLiked"] is False

        board_for_b = client.get(
            "/api/v1/leaderboard?lat=43.81937&lng=125.27028&radius=3000",
            headers=headers_b,
        )
        entries_b = {
            entry["kind"]: entry
            for entry in board_for_b.json()["data"]["entries"]
        }
        assert entries_b["trace"]["liked"] is True
        assert entries_b["trace"]["traceLiked"] is True
        assert entries_b["comment"]["liked"] is False
        assert entries_b["comment"]["traceLiked"] is True

        far_board = client.get(
            "/api/v1/leaderboard?lat=39.9042&lng=116.4074&radius=3000"
        )
        assert far_board.json()["data"]["entries"] == []


def test_trace_and_comment_delete_permissions(monkeypatch, tmp_path) -> None:
    from datetime import datetime, timezone
    from fastapi.testclient import TestClient

    from app.api import trace as trace_module
    from app.main import app

    monkeypatch.setattr(trace_module, "_DB_PATH", tmp_path / "trace.sqlite3")
    base = {
        "authorId": "ignored",
        "authorName": "ignored",
        "content": "可以删除的留痕。",
        "latitude": 43.81937,
        "longitude": 125.27028,
        "poiName": "删除测试地点",
        "nodeType": "moment",
        "visitSource": "foreground_geolocation",
        "visitedAt": datetime.now(timezone.utc).isoformat(),
    }
    with TestClient(app) as client:
        headers_a, _account_a = _auth_headers(client, "delete_owner")
        headers_b, _account_b = _auth_headers(client, "delete_visitor")
        created = client.post("/api/v1/trace", json=base, headers=headers_a)
        assert created.status_code == 200, created.text
        trace_id = created.json()["data"]["trace"]["id"]

        comment_one = client.post(
            f"/api/v1/trace/{trace_id}/comments",
            json={"authorId": "ignored", "authorName": "ignored", "content": "第一条评论"},
            headers=headers_b,
        )
        assert comment_one.status_code == 200
        comment_one_id = comment_one.json()["data"]["comment"]["id"]

        forbidden = client.delete(f"/api/v1/trace/{trace_id}", headers=headers_b)
        assert forbidden.status_code == 403

        deleted_own = client.delete(
            f"/api/v1/trace/{trace_id}/comments/{comment_one_id}",
            headers=headers_b,
        )
        assert deleted_own.status_code == 200, deleted_own.text
        comments = client.get(f"/api/v1/trace/{trace_id}/comments")
        assert comments.json()["data"]["comments"] == []

        comment_two = client.post(
            f"/api/v1/trace/{trace_id}/comments",
            json={"authorId": "ignored", "authorName": "ignored", "content": "第二条评论"},
            headers=headers_b,
        )
        comment_two_id = comment_two.json()["data"]["comment"]["id"]
        deleted_by_owner = client.delete(
            f"/api/v1/trace/{trace_id}/comments/{comment_two_id}",
            headers=headers_a,
        )
        assert deleted_by_owner.status_code == 200, deleted_by_owner.text

        comment_three = client.post(
            f"/api/v1/trace/{trace_id}/comments",
            json={"authorId": "ignored", "authorName": "ignored", "content": "第三条评论"},
            headers=headers_b,
        )
        assert comment_three.status_code == 200

        deleted_trace = client.delete(f"/api/v1/trace/{trace_id}", headers=headers_a)
        assert deleted_trace.status_code == 200, deleted_trace.text
        nearby = client.get("/api/v1/trace/nearby?lat=43.81937&lng=125.27028&radius=500")
        assert nearby.json()["data"]["nodes"] == []


def test_admin_users_expose_cloud_activity_without_credentials(monkeypatch, tmp_path) -> None:
    from datetime import datetime, timezone
    from fastapi.testclient import TestClient

    from app.api import trace as trace_module
    from app.main import app

    monkeypatch.setattr(trace_module, "_DB_PATH", tmp_path / "trace.sqlite3")
    base = {
        "authorId": "ignored",
        "authorName": "ignored",
        "content": "管理员数据页测试留痕。",
        "latitude": 43.81937,
        "longitude": 125.27028,
        "poiName": "管理员数据测试地点",
        "nodeType": "moment",
        "visitSource": "foreground_geolocation",
        "visitedAt": datetime.now(timezone.utc).isoformat(),
    }
    with TestClient(app) as client:
        headers_admin, admin = _auth_headers(client, "admin_viewer")
        headers_user, user = _auth_headers(client, "normal_viewer")
        with trace_module._LOCK, trace_module._db() as conn:
            conn.execute(
                "UPDATE accounts SET is_admin = 1 WHERE id = ?",
                (admin["id"],),
            )
            conn.commit()
        created = client.post("/api/v1/trace", json=base, headers=headers_user)
        assert created.status_code == 200, created.text
        trace_id = created.json()["data"]["trace"]["id"]
        client.post(
            f"/api/v1/trace/{trace_id}/comments",
            json={"authorId": "ignored", "authorName": "ignored", "content": "评论"},
            headers=headers_admin,
        )

        response = client.get("/api/v1/admin/users", headers=headers_admin)
        assert response.status_code == 200, response.text
        users = {item["id"]: item for item in response.json()["data"]["users"]}
        normal = users[user["id"]]
        assert normal["traceCount"] == 1
        assert normal["commentCount"] == 0
        assert normal["recordCount"] == 0
        assert normal["sessionCount"] >= 1
        assert normal["lastLoginAt"]
        assert normal["inviteCode"]
        assert "password_hash" not in normal
        assert "password_salt" not in normal
        assert "token" not in normal

        cloud = client.get("/api/v1/admin/cloud/backups", headers=headers_admin)
        assert cloud.status_code == 200, cloud.text
        assert isinstance(cloud.json()["data"]["accounts"], list)
