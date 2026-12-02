"""RouteFlow Trace (留痕) — Phase 1 local prototype API.

This is a intentionally small, honest prototype: a single SQLite file, no
accounts, no image upload and no moderation queue. It is not safe for public
deployment. Public posting requires the account, moderation, image and abuse
work described in the Trace design before it can be exposed.
"""

from __future__ import annotations

import base64
import binascii
import hashlib
import hmac
import math
import re
import secrets
import sqlite3
import threading
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Literal

from fastapi import APIRouter, Query, Request, Response
from pydantic import Field, field_validator

from app.schemas.common import CamelModel
from app.utils.errors import AppError
from app.utils.response import ok

router = APIRouter(tags=["trace"])

_DB_PATH = Path(__file__).resolve().parent.parent.parent / "data" / "trace.sqlite3"
_LOCK = threading.Lock()
_DAILY_CREDITS = 3
_MAX_CONTENT = 40
_TRACE_MIN_DISTANCE_M = 50

NodeKind = Literal["place", "landscape", "practical", "moment", "culture"]


def _generate_uid(conn: sqlite3.Connection) -> str:
    """A short, stable public ID that is easy to read and share."""
    for _ in range(60):
        candidate = str(10_000_000 + secrets.randbelow(90_000_000))
        exists = conn.execute(
            "SELECT 1 FROM accounts WHERE uid = ?", (candidate,)
        ).fetchone()
        if not exists:
            return candidate
    return str(10_000_000 + (abs(hash(secrets.token_hex(16))) % 90_000_000))


def _refresh_level(conn: sqlite3.Connection, account_id: str) -> int:
    """Grow the public traveler level from community contribution only.

    Lv.2 participation, Lv.3 recognition, then progressively higher levels
    for sustained quality. Travel distance and spending never participate.
    A level is sticky: naturally losing a trace does not demote someone.
    """
    traces = conn.execute(
        "SELECT COUNT(*) AS count FROM traces "
        "WHERE author_id = ? AND status = 'ACTIVE'",
        (account_id,),
    ).fetchone()["count"]
    reactions = conn.execute(
        "SELECT COUNT(*) AS count FROM trace_reactions r "
        "JOIN traces t ON t.id = r.trace_id "
        "WHERE t.author_id = ? AND t.status = 'ACTIVE'",
        (account_id,),
    ).fetchone()["count"]
    comments_authored = conn.execute(
        "SELECT COUNT(*) AS count FROM trace_comments WHERE author_id = ?",
        (account_id,),
    ).fetchone()["count"]
    comments_received = conn.execute(
        "SELECT COUNT(*) AS count FROM trace_comments c "
        "JOIN traces t ON t.id = c.trace_id "
        "WHERE t.author_id = ? AND t.status = 'ACTIVE'",
        (account_id,),
    ).fetchone()["count"]

    level = 1
    if traces + comments_authored >= 1:
        level = 2
    if traces >= 1 and reactions >= 1:
        level = 3
    if traces >= 4 and reactions >= 6 and comments_received >= 2:
        level = 4
    if traces >= 8 and reactions >= 15 and comments_received >= 5:
        level = 5
    if traces >= 12 and reactions >= 30 and comments_received >= 10:
        level = 6

    row = conn.execute(
        "SELECT level FROM accounts WHERE id = ?", (account_id,)
    ).fetchone()
    if row and level > row["level"]:
        conn.execute(
            "UPDATE accounts SET level = ? WHERE id = ?", (level, account_id)
        )
        return level
    return row["level"] if row else level


def _now() -> str:
    return datetime.now(timezone.utc).isoformat()


def _today() -> str:
    return datetime.now(timezone.utc).date().isoformat()


def _db() -> sqlite3.Connection:
    _DB_PATH.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(_DB_PATH)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode=WAL")
    conn.executescript(
        """
        CREATE TABLE IF NOT EXISTS trace_nodes (
          id TEXT PRIMARY KEY, name TEXT NOT NULL, latitude REAL NOT NULL,
          longitude REAL NOT NULL, poi_id TEXT, node_type TEXT NOT NULL,
          trace_count INTEGER NOT NULL DEFAULT 0,
          highest_level INTEGER NOT NULL DEFAULT 1,
          created_at TEXT NOT NULL, updated_at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS traces (
          id TEXT PRIMARY KEY, author_id TEXT NOT NULL, author_name TEXT NOT NULL,
          node_id TEXT NOT NULL, content TEXT NOT NULL, node_type TEXT NOT NULL,
          latitude REAL NOT NULL, longitude REAL NOT NULL,
          visit_source TEXT NOT NULL, visited_at TEXT NOT NULL,
          published_at TEXT NOT NULL, like_count INTEGER NOT NULL DEFAULT 0,
          helpful_count INTEGER NOT NULL DEFAULT 0,
          encounter_count INTEGER NOT NULL DEFAULT 0,
          comment_count INTEGER NOT NULL DEFAULT 0,
          level INTEGER NOT NULL DEFAULT 1, status TEXT NOT NULL DEFAULT 'ACTIVE',
          revision INTEGER NOT NULL DEFAULT 1,
          FOREIGN KEY(node_id) REFERENCES trace_nodes(id)
        );
        CREATE INDEX IF NOT EXISTS trace_nodes_lat_lng ON trace_nodes(latitude, longitude);
        CREATE INDEX IF NOT EXISTS traces_node_id ON traces(node_id, published_at);
        CREATE TABLE IF NOT EXISTS trace_reactions (
          trace_id TEXT NOT NULL, author_id TEXT NOT NULL, kind TEXT NOT NULL,
          created_at TEXT NOT NULL, PRIMARY KEY(trace_id, author_id, kind)
        );
        CREATE TABLE IF NOT EXISTS trace_comments (
          id TEXT PRIMARY KEY, trace_id TEXT NOT NULL, author_id TEXT NOT NULL,
          author_name TEXT NOT NULL, content TEXT NOT NULL,
          like_count INTEGER NOT NULL DEFAULT 0,
          parent_comment_id TEXT, created_at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS comment_reactions (
          comment_id TEXT NOT NULL, account_id TEXT NOT NULL,
          created_at TEXT NOT NULL, PRIMARY KEY(comment_id, account_id)
        );
        CREATE TABLE IF NOT EXISTS trace_views (
          trace_id TEXT NOT NULL, viewer_key TEXT NOT NULL,
          day TEXT NOT NULL, created_at TEXT NOT NULL,
          PRIMARY KEY(trace_id, viewer_key, day)
        );
        CREATE INDEX IF NOT EXISTS trace_views_trace ON trace_views(trace_id);
        CREATE TABLE IF NOT EXISTS trace_credits (
          author_id TEXT NOT NULL, day TEXT NOT NULL, used INTEGER NOT NULL,
          PRIMARY KEY(author_id, day)
        );
        CREATE TABLE IF NOT EXISTS accounts (
          id TEXT PRIMARY KEY, username TEXT NOT NULL UNIQUE,
          display_name TEXT NOT NULL, password_hash TEXT NOT NULL,
          password_salt TEXT NOT NULL, level INTEGER NOT NULL DEFAULT 1,
          is_admin INTEGER NOT NULL DEFAULT 0,
          avatar_mime TEXT, avatar_blob BLOB, avatar_updated_at TEXT,
          uid TEXT, bio TEXT NOT NULL DEFAULT '',
          created_at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS account_sessions (
          token_hash TEXT PRIMARY KEY, account_id TEXT NOT NULL,
          created_at TEXT NOT NULL, expires_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS account_sessions_account ON account_sessions(account_id);
        CREATE TABLE IF NOT EXISTS invite_codes (
          code TEXT PRIMARY KEY,
          created_at TEXT NOT NULL,
          used_at TEXT,
          used_by_account_id TEXT
        );
        CREATE INDEX IF NOT EXISTS invite_codes_unused
          ON invite_codes(used_at, created_at);
        CREATE TABLE IF NOT EXISTS public_records (
          id TEXT PRIMARY KEY,
          account_id TEXT NOT NULL,
          local_moment_id TEXT NOT NULL,
          text TEXT NOT NULL DEFAULT '',
          occurred_at TEXT NOT NULL,
          place_name TEXT,
          media_count INTEGER NOT NULL DEFAULT 0,
          cover_mime TEXT,
          cover_blob BLOB,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          UNIQUE(account_id, local_moment_id)
        );
        CREATE INDEX IF NOT EXISTS public_records_account
          ON public_records(account_id, occurred_at);
        """
    )
    # Existing prototype databases predate the admin flag and avatars.
    account_columns = {
        row[1] for row in conn.execute("PRAGMA table_info(accounts)").fetchall()
    }
    account_migrations = (
        ("is_admin", "ALTER TABLE accounts ADD COLUMN is_admin INTEGER NOT NULL DEFAULT 0"),
        ("avatar_mime", "ALTER TABLE accounts ADD COLUMN avatar_mime TEXT"),
        ("avatar_blob", "ALTER TABLE accounts ADD COLUMN avatar_blob BLOB"),
        ("avatar_updated_at", "ALTER TABLE accounts ADD COLUMN avatar_updated_at TEXT"),
        ("uid", "ALTER TABLE accounts ADD COLUMN uid TEXT"),
        ("bio", "ALTER TABLE accounts ADD COLUMN bio TEXT NOT NULL DEFAULT ''"),
    )
    for column, statement in account_migrations:
        if column not in account_columns:
            conn.execute(statement)
    comment_columns = {
        row[1] for row in conn.execute("PRAGMA table_info(trace_comments)").fetchall()
    }
    if "like_count" not in comment_columns:
        conn.execute(
            "ALTER TABLE trace_comments ADD COLUMN like_count INTEGER NOT NULL DEFAULT 0"
        )
    if "parent_comment_id" not in comment_columns:
        conn.execute(
            "ALTER TABLE trace_comments ADD COLUMN parent_comment_id TEXT"
        )
    missing_uid = conn.execute(
        "SELECT id FROM accounts WHERE uid IS NULL OR uid = ''"
    ).fetchall()
    for row in missing_uid:
        conn.execute(
            "UPDATE accounts SET uid = ? WHERE id = ?",
            (_generate_uid(conn), row["id"]),
        )
    conn.execute("CREATE UNIQUE INDEX IF NOT EXISTS accounts_uid ON accounts(uid)")
    conn.commit()
    return conn


def _haversine(a_lat: float, a_lng: float, b_lat: float, b_lng: float) -> float:
    r = 6371000.0
    phi1 = math.radians(a_lat)
    phi2 = math.radians(b_lat)
    dphi = phi2 - phi1
    dlmb = math.radians(b_lng - a_lng)
    h = math.sin(dphi / 2) ** 2 + math.cos(phi1) * math.cos(phi2) * math.sin(dlmb / 2) ** 2
    return 2 * r * math.asin(min(1.0, math.sqrt(h)))


def _visible_len(value: str) -> int:
    return len(re.sub(r"\s+", "", value.strip()))


def _clean_content(value: str) -> str:
    content = value.strip()
    if _visible_len(content) == 0:
        raise AppError("TRACE_CONTENT_REQUIRED", "先写下一句留痕。", status_code=422)
    if _visible_len(content) > _MAX_CONTENT:
        raise AppError("TRACE_CONTENT_TOO_LONG", "留痕最多 40 个字。", status_code=422)
    return content


def _row_trace(row: sqlite3.Row, liked: bool = False) -> dict[str, Any]:
    return {
        "id": row["id"],
        "authorId": row["author_id"],
        "authorName": row["author_name"],
        "nodeId": row["node_id"],
        "content": row["content"],
        "nodeType": row["node_type"],
        "level": row["level"],
        "status": row["status"],
        "likeCount": row["like_count"],
        "helpfulCount": row["helpful_count"],
        "encounterCount": row["encounter_count"],
        "commentCount": row["comment_count"],
        "liked": liked,
        "visitedAt": row["visited_at"],
        "publishedAt": row["published_at"],
        "revision": row["revision"],
    }


def _row_node(row: sqlite3.Row, lat: float | None = None, lng: float | None = None) -> dict[str, Any]:
    distance = None
    if lat is not None and lng is not None:
        distance = round(_haversine(lat, lng, row["latitude"], row["longitude"]))
    return {
        "id": row["id"],
        "name": row["name"],
        "latitude": row["latitude"],
        "longitude": row["longitude"],
        "poiId": row["poi_id"],
        "nodeType": row["node_type"],
        "traceCount": row["trace_count"],
        "highestLevel": row["highest_level"],
        "distanceMeters": distance,
        "updatedAt": row["updated_at"],
    }


_PASSWORD_ITERATIONS = 260_000
_SESSION_DAYS = 30
_USERNAME_RE = re.compile(r"^[A-Za-z0-9_一-龥]{3,24}$")
_MAX_COVER_BYTES = 500_000
_COVER_DATA_RE = re.compile(
    r"^data:(image/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=\s]+)$",
    re.IGNORECASE | re.DOTALL,
)


def _row_public_record(row: sqlite3.Row) -> dict[str, Any]:
    return {
        "id": row["id"],
        "accountId": row["account_id"],
        "localMomentId": row["local_moment_id"],
        "text": row["text"],
        "occurredAt": row["occurred_at"],
        "placeName": row["place_name"],
        "mediaCount": row["media_count"],
        "coverUrl": (
            f"/api/v1/public-records/{row['id']}/cover"
            if row["cover_blob"]
            else None
        ),
        "publishedAt": row["created_at"],
        "updatedAt": row["updated_at"],
    }


def _decode_cover(data_url: str | None) -> tuple[str, bytes] | None:
    if not data_url:
        return None
    match = _COVER_DATA_RE.match(data_url.strip())
    if not match:
        raise AppError("RECORD_COVER_INVALID", "封面图片格式不支持。", status_code=422)
    try:
        raw = base64.b64decode(re.sub(r"\s+", "", match.group(2)), validate=True)
    except (binascii.Error, ValueError) as exc:
        raise AppError("RECORD_COVER_INVALID", "封面图片无法读取。", status_code=422) from exc
    if not raw or len(raw) > _MAX_COVER_BYTES:
        raise AppError("RECORD_COVER_TOO_LARGE", "封面图片不能超过 500KB。", status_code=422)
    return match.group(1).lower(), raw


def _token_hash(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def _password_hash(password: str, salt_hex: str) -> str:
    return hashlib.pbkdf2_hmac(
        "sha256",
        password.encode("utf-8"),
        bytes.fromhex(salt_hex),
        _PASSWORD_ITERATIONS,
    ).hex()


def _account_json(row: sqlite3.Row) -> dict[str, Any]:
    avatar_updated = row["avatar_updated_at"]
    avatar_url = None
    if row["avatar_blob"]:
        version = hashlib.sha1((avatar_updated or row["id"]).encode()).hexdigest()[:10]
        avatar_url = f"/api/v1/users/{row['id']}/avatar?v={version}"
    return {
        "id": row["id"],
        "uid": row["uid"],
        "username": row["username"],
        "displayName": row["display_name"],
        "bio": row["bio"] or "",
        "level": row["level"],
        "isAdmin": bool(row["is_admin"]),
        "avatarUrl": avatar_url,
        "createdAt": row["created_at"],
    }


_AVATAR_DATA_RE = re.compile(
    r"^data:(image/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=\s]+)$",
    re.IGNORECASE | re.DOTALL,
)
_MAX_AVATAR_BYTES = 300_000


def _decode_avatar(data_url: str) -> tuple[str, bytes]:
    match = _AVATAR_DATA_RE.match(data_url.strip())
    if not match:
        raise AppError("AVATAR_INVALID", "头像格式不支持，请选择 JPG、PNG 或 WebP。", status_code=422)
    mime = match.group(1).lower()
    try:
        blob = base64.b64decode(re.sub(r"\s+", "", match.group(2)), validate=True)
    except (binascii.Error, ValueError) as error:
        raise AppError("AVATAR_INVALID", "头像数据无法读取。", status_code=422) from error
    if not blob or len(blob) > _MAX_AVATAR_BYTES:
        raise AppError("AVATAR_TOO_LARGE", "头像图片太大，请换一张更小的。", status_code=422)
    if mime == "image/png":
        valid = blob.startswith(b"\x89PNG\r\n\x1a\n")
    elif mime == "image/jpeg":
        valid = blob.startswith(b"\xff\xd8\xff")
    else:
        valid = blob[:4] == b"RIFF" and blob[8:12] == b"WEBP"
    if not valid:
        raise AppError("AVATAR_INVALID", "头像文件内容与格式不匹配。", status_code=422)
    return mime, blob


def current_account(request: Request) -> sqlite3.Row:
    header = request.headers.get("authorization", "")
    token = header[7:].strip() if header.lower().startswith("bearer ") else ""
    if not token:
        raise AppError("AUTH_REQUIRED", "请先登录账号。", status_code=401)
    with _LOCK, _db() as conn:
        row = conn.execute(
            "SELECT a.*, s.expires_at FROM account_sessions s "
            "JOIN accounts a ON a.id = s.account_id WHERE s.token_hash = ?",
            (_token_hash(token),),
        ).fetchone()
        if not row:
            raise AppError("AUTH_INVALID", "登录已失效，请重新登录。", status_code=401)
        try:
            expired = datetime.fromisoformat(row["expires_at"]) <= datetime.now(timezone.utc)
        except ValueError:
            expired = True
        if expired:
            conn.execute("DELETE FROM account_sessions WHERE token_hash = ?", (_token_hash(token),))
            raise AppError("AUTH_INVALID", "登录已失效，请重新登录。", status_code=401)
    return row


def optional_account(request: Request) -> sqlite3.Row | None:
    """Return the bearer account when present, otherwise treat as guest."""
    header = request.headers.get("authorization", "")
    if not header.lower().startswith("bearer "):
        return None
    try:
        return current_account(request)
    except AppError:
        return None


def current_admin(request: Request) -> sqlite3.Row:
    account = current_account(request)
    if not account["is_admin"]:
        raise AppError("ADMIN_REQUIRED", "需要管理员权限。", status_code=403)
    return account


def _issue_session(account_id: str) -> str:
    token = secrets.token_urlsafe(36)
    now_dt = datetime.now(timezone.utc)
    with _LOCK, _db() as conn:
        conn.execute(
            "INSERT INTO account_sessions (token_hash,account_id,created_at,expires_at) "
            "VALUES (?,?,?,?)",
            (
                _token_hash(token),
                account_id,
                now_dt.isoformat(),
                (now_dt + timedelta(days=_SESSION_DAYS)).isoformat(),
            ),
        )
    return token


_INVITE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"


def create_invite_codes(count: int = 1) -> list[str]:
    """Create one-use invite codes for the administrator to hand out."""
    created: list[str] = []
    with _LOCK, _db() as conn:
        for _ in range(max(0, count)):
            for _attempt in range(10):
                code = "RF-" + "-".join(
                    "".join(secrets.choice(_INVITE_ALPHABET) for _ in range(4))
                    for _ in range(2)
                )
                try:
                    conn.execute(
                        "INSERT INTO invite_codes (code, created_at) VALUES (?, ?)",
                        (code, _now()),
                    )
                    created.append(code)
                    break
                except sqlite3.IntegrityError:
                    continue
    return created


def list_unused_invite_codes() -> list[str]:
    with _LOCK, _db() as conn:
        rows = conn.execute(
            "SELECT code FROM invite_codes WHERE used_at IS NULL ORDER BY created_at"
        ).fetchall()
    return [row["code"] for row in rows]


class RegisterRequest(CamelModel):
    username: str = Field(min_length=3, max_length=24)
    password: str = Field(min_length=6, max_length=72)
    display_name: str = Field(default="", max_length=24)
    invite_code: str = Field(default="", max_length=40)


class LoginRequest(CamelModel):
    username: str = Field(min_length=1, max_length=24)
    password: str = Field(min_length=1, max_length=72)


class DeleteAccountRequest(CamelModel):
    password: str = Field(min_length=1, max_length=72)


class ProfileUpdateRequest(CamelModel):
    username: str = Field(min_length=3, max_length=24)
    display_name: str = Field(min_length=1, max_length=24)
    bio: str = Field(default="", max_length=60)
    avatar: str | None = Field(default=None, max_length=400_000)
    remove_avatar: bool = False


class CreateInvitesRequest(CamelModel):
    count: int = Field(default=1, ge=1, le=50)


class RecordPublishRequest(CamelModel):
    is_public: bool = True
    text: str = Field(default="", max_length=2000)
    occurred_at: str | None = None
    place_name: str | None = Field(default=None, max_length=120)
    media_count: int = Field(default=0, ge=0, le=20)
    cover_data_url: str | None = Field(default=None, max_length=800_000)


@router.post("/auth/register")
async def register(payload: RegisterRequest) -> dict[str, Any]:
    username = payload.username.strip()
    if not _USERNAME_RE.match(username):
        raise AppError(
            "AUTH_USERNAME_INVALID",
            "用户名需为 3–24 位中文、字母、数字或下划线。",
            status_code=422,
        )
    invite_code = payload.invite_code.strip().upper()
    if not invite_code:
        raise AppError("INVITE_REQUIRED", "注册需要邀请码。", status_code=422)

    with _LOCK, _db() as conn:
        invite = conn.execute(
            "SELECT * FROM invite_codes WHERE code = ?", (invite_code,)
        ).fetchone()
        if not invite or invite["used_at"]:
            raise AppError(
                "INVITE_INVALID",
                "这个邀请码无效或已经被使用。",
                status_code=422,
            )
        existing = conn.execute(
            "SELECT id FROM accounts WHERE lower(username) = lower(?)",
            (username,),
        ).fetchone()
        if existing:
            raise AppError("AUTH_USERNAME_TAKEN", "这个用户名已经被使用。", status_code=409)
        account_id = f"user-{secrets.token_hex(10)}"
        salt = secrets.token_hex(16)
        display_name = payload.display_name.strip() or username
        uid = _generate_uid(conn)
        conn.execute(
            "INSERT INTO accounts "
            "(id,username,display_name,password_hash,password_salt,level,uid,bio,created_at) "
            "VALUES (?,?,?,?,?,1,?,'',?)",
            (
                account_id,
                username,
                display_name[:24],
                _password_hash(payload.password, salt),
                salt,
                uid,
                _now(),
            ),
        )
        consumed = conn.execute(
            "UPDATE invite_codes SET used_at = ?, used_by_account_id = ? "
            "WHERE code = ? AND used_at IS NULL",
            (_now(), account_id, invite_code),
        )
        if consumed.rowcount != 1:
            raise AppError(
                "INVITE_INVALID",
                "这个邀请码无效或已经被使用。",
                status_code=422,
            )
        row = conn.execute("SELECT * FROM accounts WHERE id = ?", (account_id,)).fetchone()
    token = _issue_session(account_id)
    return ok({"token": token, "account": _account_json(row)})


@router.post("/auth/login")
async def login(payload: LoginRequest) -> dict[str, Any]:
    with _LOCK, _db() as conn:
        row = conn.execute(
            "SELECT * FROM accounts WHERE lower(username) = lower(?)",
            (payload.username.strip(),),
        ).fetchone()
    if not row or not hmac.compare_digest(
        row["password_hash"],
        _password_hash(payload.password, row["password_salt"]),
    ):
        raise AppError("AUTH_INVALID_CREDENTIALS", "用户名或密码不正确。", status_code=401)
    token = _issue_session(row["id"])
    return ok({"token": token, "account": _account_json(row)})


@router.get("/auth/me")
async def me(request: Request) -> dict[str, Any]:
    return ok({"account": _account_json(current_account(request))})


@router.put("/auth/profile")
async def update_profile(
    payload: ProfileUpdateRequest, request: Request
) -> dict[str, Any]:
    account = current_account(request)
    username = payload.username.strip()
    display_name = payload.display_name.strip()
    if not _USERNAME_RE.match(username):
        raise AppError(
            "AUTH_USERNAME_INVALID",
            "用户名需为 3–24 位中文、字母、数字或下划线。",
            status_code=422,
        )
    if not display_name:
        raise AppError("PROFILE_NAME_REQUIRED", "名字不能为空。", status_code=422)
    if (
        account["username"].lower() == "routeflow_judge"
        and username.lower() != account["username"].lower()
    ):
        raise AppError(
            "DEMO_USERNAME_LOCKED",
            "评委体验账号的登录名不能修改。",
            status_code=403,
        )
    display_name = display_name[:24]
    bio = (payload.bio or "").strip()[:60]

    avatar_mime: str | None = None
    avatar_blob: bytes | None = None
    avatar_updated_at: str | None = None
    if payload.avatar and not payload.remove_avatar:
        avatar_mime, avatar_blob = _decode_avatar(payload.avatar)
        avatar_updated_at = _now()

    with _LOCK, _db() as conn:
        existing = conn.execute(
            "SELECT id FROM accounts WHERE lower(username) = lower(?) AND id != ?",
            (username, account["id"]),
        ).fetchone()
        if existing:
            raise AppError("AUTH_USERNAME_TAKEN", "这个用户名已经被使用。", status_code=409)
        if payload.remove_avatar:
            conn.execute(
                "UPDATE accounts SET username = ?, display_name = ?, bio = ?, "
                "avatar_mime = NULL, avatar_blob = NULL, avatar_updated_at = NULL "
                "WHERE id = ?",
                (username, display_name, bio, account["id"]),
            )
        elif avatar_blob is not None:
            conn.execute(
                "UPDATE accounts SET username = ?, display_name = ?, bio = ?, "
                "avatar_mime = ?, avatar_blob = ?, avatar_updated_at = ? WHERE id = ?",
                (
                    username,
                    display_name,
                    bio,
                    avatar_mime,
                    avatar_blob,
                    avatar_updated_at,
                    account["id"],
                ),
            )
        else:
            conn.execute(
                "UPDATE accounts SET username = ?, display_name = ?, bio = ? WHERE id = ?",
                (username, display_name, bio, account["id"]),
            )
        # Public traces and comments denormalize the author name; keep them
        # in step when someone renames their profile.
        conn.execute(
            "UPDATE traces SET author_name = ? WHERE author_id = ?",
            (display_name, account["id"]),
        )
        conn.execute(
            "UPDATE trace_comments SET author_name = ? WHERE author_id = ?",
            (display_name, account["id"]),
        )
        row = conn.execute(
            "SELECT * FROM accounts WHERE id = ?", (account["id"],)
        ).fetchone()
    return ok({"account": _account_json(row)})


@router.post("/auth/logout")
async def logout(request: Request) -> dict[str, Any]:
    header = request.headers.get("authorization", "")
    token = header[7:].strip() if header.lower().startswith("bearer ") else ""
    if token:
        with _LOCK, _db() as conn:
            conn.execute(
                "DELETE FROM account_sessions WHERE token_hash = ?",
                (_token_hash(token),),
            )
    return ok({"loggedOut": True})


@router.put("/records/{local_moment_id}")
async def publish_record(
    local_moment_id: str,
    payload: RecordPublishRequest,
    request: Request,
) -> dict[str, Any]:
    account = current_account(request)
    account_id = account["id"]
    if not local_moment_id.strip():
        raise AppError("RECORD_ID_INVALID", "记录 ID 无效。", status_code=422)

    if not payload.is_public:
        with _LOCK, _db() as conn:
            conn.execute(
                "DELETE FROM public_records WHERE account_id = ? AND local_moment_id = ?",
                (account_id, local_moment_id),
            )
        return ok({"published": False, "record": None})

    occurred_at = payload.occurred_at
    if not occurred_at:
        raise AppError("RECORD_TIME_REQUIRED", "记录时间不能为空。", status_code=422)
    try:
        datetime.fromisoformat(occurred_at.replace("Z", "+00:00"))
    except ValueError as exc:
        raise AppError("RECORD_TIME_INVALID", "记录时间无效。", status_code=422) from exc

    text = payload.text.strip()
    if not text and payload.media_count <= 0:
        raise AppError("RECORD_EMPTY", "这条记录还没有可以公开的内容。", status_code=422)
    cover = _decode_cover(payload.cover_data_url)
    cover_mime = cover[0] if cover else None
    cover_blob = cover[1] if cover else None
    place_name = payload.place_name.strip() if payload.place_name else None
    timestamp = _now()

    with _LOCK, _db() as conn:
        existing = conn.execute(
            "SELECT id FROM public_records WHERE account_id = ? AND local_moment_id = ?",
            (account_id, local_moment_id),
        ).fetchone()
        if existing:
            record_id = existing["id"]
            conn.execute(
                "UPDATE public_records SET text = ?, occurred_at = ?, place_name = ?, "
                "media_count = ?, cover_mime = ?, cover_blob = ?, updated_at = ? WHERE id = ?",
                (
                    text,
                    occurred_at,
                    place_name,
                    payload.media_count,
                    cover_mime,
                    cover_blob,
                    timestamp,
                    record_id,
                ),
            )
        else:
            record_id = f"record-{secrets.token_hex(10)}"
            conn.execute(
                "INSERT INTO public_records "
                "(id, account_id, local_moment_id, text, occurred_at, place_name, "
                "media_count, cover_mime, cover_blob, created_at, updated_at) "
                "VALUES (?,?,?,?,?,?,?,?,?,?,?)",
                (
                    record_id,
                    account_id,
                    local_moment_id,
                    text,
                    occurred_at,
                    place_name,
                    payload.media_count,
                    cover_mime,
                    cover_blob,
                    timestamp,
                    timestamp,
                ),
            )
        row = conn.execute(
            "SELECT * FROM public_records WHERE id = ?", (record_id,)
        ).fetchone()
    return ok({"published": True, "record": _row_public_record(row)})


@router.get("/public-records/{record_id}/cover")
async def public_record_cover(record_id: str) -> Response:
    with _LOCK, _db() as conn:
        row = conn.execute(
            "SELECT cover_mime, cover_blob FROM public_records WHERE id = ?",
            (record_id,),
        ).fetchone()
    if not row or not row["cover_blob"]:
        raise AppError("RECORD_COVER_NOT_FOUND", "这张封面不存在。", status_code=404)
    return Response(
        content=row["cover_blob"],
        media_type=row["cover_mime"] or "image/jpeg",
        headers={"Cache-Control": "public, max-age=3600"},
    )


@router.delete("/auth/account")
async def delete_account(payload: DeleteAccountRequest, request: Request) -> dict[str, Any]:
    account = current_account(request)
    if not hmac.compare_digest(
        account["password_hash"],
        _password_hash(payload.password, account["password_salt"]),
    ):
        raise AppError("AUTH_INVALID_CREDENTIALS", "密码不正确。", status_code=401)

    account_id = account["id"]
    with _LOCK, _db() as conn:
        own_traces = conn.execute(
            "SELECT id FROM traces WHERE author_id = ?", (account_id,)
        ).fetchall()
        for row in own_traces:
            conn.execute("DELETE FROM trace_reactions WHERE trace_id = ?", (row["id"],))
            conn.execute("DELETE FROM trace_comments WHERE trace_id = ?", (row["id"],))
        conn.execute("DELETE FROM trace_reactions WHERE author_id = ?", (account_id,))
        conn.execute("DELETE FROM trace_comments WHERE author_id = ?", (account_id,))
        conn.execute("DELETE FROM traces WHERE author_id = ?", (account_id,))
        conn.execute("DELETE FROM trace_credits WHERE author_id = ?", (account_id,))
        conn.execute("DELETE FROM public_records WHERE account_id = ?", (account_id,))
        conn.execute("DELETE FROM account_sessions WHERE account_id = ?", (account_id,))
        conn.execute("DELETE FROM accounts WHERE id = ?", (account_id,))

        # Keep public counters truthful after the cascade.
        conn.execute(
            """
            UPDATE traces SET
              like_count = (SELECT COUNT(*) FROM trace_reactions r
                            WHERE r.trace_id = traces.id AND r.kind = 'like'),
              helpful_count = (SELECT COUNT(*) FROM trace_reactions r
                               WHERE r.trace_id = traces.id AND r.kind = 'helpful'),
              encounter_count = (SELECT COUNT(*) FROM trace_reactions r
                                 WHERE r.trace_id = traces.id AND r.kind = 'encounter'),
              comment_count = (SELECT COUNT(*) FROM trace_comments c
                               WHERE c.trace_id = traces.id)
            """
        )
        conn.execute(
            """
            UPDATE trace_nodes SET
              trace_count = (SELECT COUNT(*) FROM traces t
                             WHERE t.node_id = trace_nodes.id AND t.status = 'ACTIVE'),
              highest_level = COALESCE((SELECT MAX(t.level) FROM traces t
                                        WHERE t.node_id = trace_nodes.id AND t.status = 'ACTIVE'), 1),
              updated_at = ?
            """,
            (_now(),),
        )
        conn.execute("DELETE FROM trace_nodes WHERE trace_count = 0")
    return ok({"deleted": True})


@router.get("/users/{account_id}/avatar")
async def account_avatar(account_id: str) -> Response:
    with _LOCK, _db() as conn:
        row = conn.execute(
            "SELECT avatar_mime, avatar_blob FROM accounts WHERE id = ?",
            (account_id,),
        ).fetchone()
    if not row or not row["avatar_blob"]:
        raise AppError("AVATAR_NOT_FOUND", "这个账号还没有头像。", status_code=404)
    return Response(
        content=row["avatar_blob"],
        media_type=row["avatar_mime"] or "image/jpeg",
        headers={"Cache-Control": "public, max-age=31536000, immutable"},
    )


@router.get("/users/{account_id}/profile")
async def public_profile(account_id: str) -> dict[str, Any]:
    with _LOCK, _db() as conn:
        account = conn.execute("SELECT * FROM accounts WHERE id = ?", (account_id,)).fetchone()
        if not account:
            raise AppError("AUTH_USER_NOT_FOUND", "这个旅行者不存在。", status_code=404)
        traces = conn.execute(
            "SELECT * FROM traces WHERE author_id = ? AND status = 'ACTIVE' "
            "ORDER BY published_at DESC LIMIT 30",
            (account_id,),
        ).fetchall()
        trace_count = conn.execute(
            "SELECT COUNT(*) AS count FROM traces "
            "WHERE author_id = ? AND status = 'ACTIVE'",
            (account_id,),
        ).fetchone()["count"]
        records = conn.execute(
            "SELECT * FROM public_records WHERE account_id = ? "
            "ORDER BY occurred_at DESC LIMIT 30",
            (account_id,),
        ).fetchall()
        record_count = conn.execute(
            "SELECT COUNT(*) AS count FROM public_records WHERE account_id = ?",
            (account_id,),
        ).fetchone()["count"]
    return ok(
        {
            "account": _account_json(account),
            "traceCount": trace_count,
            "traces": [_row_trace(row) for row in traces],
            "recordCount": record_count,
            "records": [_row_public_record(row) for row in records],
        }
    )


@router.get("/admin/overview")
async def admin_overview(request: Request) -> dict[str, Any]:
    current_admin(request)
    with _LOCK, _db() as conn:
        accounts = conn.execute("SELECT COUNT(*) AS count FROM accounts").fetchone()["count"]
        invites_unused = conn.execute(
            "SELECT COUNT(*) AS count FROM invite_codes WHERE used_at IS NULL"
        ).fetchone()["count"]
        invites_used = conn.execute(
            "SELECT COUNT(*) AS count FROM invite_codes WHERE used_at IS NOT NULL"
        ).fetchone()["count"]
        traces = conn.execute(
            "SELECT COUNT(*) AS count FROM traces WHERE status = 'ACTIVE'"
        ).fetchone()["count"]
        records = conn.execute(
            "SELECT COUNT(*) AS count FROM public_records"
        ).fetchone()["count"]
        nodes = conn.execute(
            "SELECT COUNT(*) AS count FROM trace_nodes"
        ).fetchone()["count"]
    return ok(
        {
            "accounts": accounts,
            "invitesUnused": invites_unused,
            "invitesUsed": invites_used,
            "traces": traces,
            "records": records,
            "nodes": nodes,
        }
    )


@router.get("/admin/invites")
async def admin_invites(request: Request) -> dict[str, Any]:
    current_admin(request)
    with _LOCK, _db() as conn:
        rows = conn.execute(
            "SELECT i.*, a.username AS used_username, a.display_name AS used_display_name "
            "FROM invite_codes i LEFT JOIN accounts a ON a.id = i.used_by_account_id "
            "ORDER BY i.created_at DESC"
        ).fetchall()
    return ok(
        {
            "invites": [
                {
                    "code": row["code"],
                    "createdAt": row["created_at"],
                    "usedAt": row["used_at"],
                    "usedBy": (
                        {
                            "id": row["used_by_account_id"],
                            "username": row["used_username"],
                            "displayName": row["used_display_name"],
                        }
                        if row["used_at"]
                        else None
                    ),
                }
                for row in rows
            ]
        }
    )


@router.post("/admin/invites")
async def admin_create_invites(
    payload: CreateInvitesRequest,
    request: Request,
) -> dict[str, Any]:
    current_admin(request)
    codes = create_invite_codes(payload.count)
    return ok({"codes": codes})


@router.delete("/admin/invites/{code}")
async def admin_revoke_invite(code: str, request: Request) -> dict[str, Any]:
    current_admin(request)
    normalized = code.strip().upper()
    with _LOCK, _db() as conn:
        row = conn.execute(
            "SELECT used_at FROM invite_codes WHERE code = ?", (normalized,)
        ).fetchone()
        if not row:
            raise AppError("INVITE_NOT_FOUND", "邀请码不存在。", status_code=404)
        if row["used_at"]:
            raise AppError("INVITE_ALREADY_USED", "已使用的邀请码不能作废。", status_code=409)
        conn.execute("DELETE FROM invite_codes WHERE code = ?", (normalized,))
    return ok({"revoked": normalized})


@router.get("/admin/users")
async def admin_users(request: Request) -> dict[str, Any]:
    current_admin(request)
    now = datetime.now(timezone.utc).isoformat()
    with _LOCK, _db() as conn:
        rows = conn.execute(
            "SELECT a.*, "
            "(SELECT COUNT(*) FROM traces t WHERE t.author_id = a.id "
            "AND t.status = 'ACTIVE') AS trace_count, "
            "(SELECT COUNT(*) FROM trace_comments c WHERE c.author_id = a.id) "
            "AS comment_count, "
            "(SELECT COUNT(*) FROM public_records r WHERE r.account_id = a.id) "
            "AS record_count, "
            "(SELECT COUNT(*) FROM account_sessions s WHERE s.account_id = a.id "
            "AND s.expires_at > ?) AS session_count, "
            "(SELECT MAX(s.created_at) FROM account_sessions s "
            "WHERE s.account_id = a.id) AS last_login_at, "
            "(SELECT MAX(s.expires_at) FROM account_sessions s "
            "WHERE s.account_id = a.id AND s.expires_at > ?) AS session_expires_at, "
            "(SELECT i.code FROM invite_codes i "
            "WHERE i.used_by_account_id = a.id LIMIT 1) AS invite_code "
            "FROM accounts a ORDER BY a.created_at DESC",
            (now, now),
        ).fetchall()
    users = []
    for row in rows:
        user = _account_json(row)
        user.update(
            {
                "traceCount": int(row["trace_count"] or 0),
                "commentCount": int(row["comment_count"] or 0),
                "recordCount": int(row["record_count"] or 0),
                "sessionCount": int(row["session_count"] or 0),
                "lastLoginAt": row["last_login_at"],
                "sessionExpiresAt": row["session_expires_at"],
                "inviteCode": row["invite_code"],
            }
        )
        users.append(user)
    return ok({"users": users})


@router.get("/admin/content")
async def admin_content(request: Request) -> dict[str, Any]:
    current_admin(request)
    with _LOCK, _db() as conn:
        traces = conn.execute(
            "SELECT * FROM traces WHERE status = 'ACTIVE' "
            "ORDER BY published_at DESC LIMIT 100"
        ).fetchall()
        records = conn.execute(
            "SELECT * FROM public_records ORDER BY occurred_at DESC LIMIT 100"
        ).fetchall()
    return ok(
        {
            "traces": [_row_trace(row) for row in traces],
            "records": [_row_public_record(row) for row in records],
        }
    )


@router.delete("/admin/traces/{trace_id}")
async def admin_delete_trace(trace_id: str, request: Request) -> dict[str, Any]:
    current_admin(request)
    with _LOCK, _db() as conn:
        trace = conn.execute(
            "SELECT node_id FROM traces WHERE id = ?", (trace_id,)
        ).fetchone()
        if not trace:
            raise AppError("TRACE_NOT_FOUND", "这条留痕不存在。", status_code=404)
        node_id = trace["node_id"]
        conn.execute("DELETE FROM trace_reactions WHERE trace_id = ?", (trace_id,))
        conn.execute("DELETE FROM trace_comments WHERE trace_id = ?", (trace_id,))
        conn.execute("DELETE FROM traces WHERE id = ?", (trace_id,))
        conn.execute(
            "UPDATE trace_nodes SET trace_count = ("
            "SELECT COUNT(*) FROM traces t WHERE t.node_id = trace_nodes.id AND t.status = 'ACTIVE'"
            "), highest_level = COALESCE(("
            "SELECT MAX(t.level) FROM traces t WHERE t.node_id = trace_nodes.id AND t.status = 'ACTIVE'"
            "), 1), updated_at = ? WHERE id = ?",
            (_now(), node_id),
        )
        conn.execute("DELETE FROM trace_nodes WHERE trace_count = 0")
    return ok({"deleted": True})


@router.delete("/admin/public-records/{record_id}")
async def admin_delete_record(record_id: str, request: Request) -> dict[str, Any]:
    current_admin(request)
    with _LOCK, _db() as conn:
        deleted = conn.execute(
            "DELETE FROM public_records WHERE id = ?", (record_id,)
        ).rowcount
    if not deleted:
        raise AppError("RECORD_NOT_FOUND", "这条公开记录不存在。", status_code=404)
    return ok({"deleted": True})


class TraceCreateRequest(CamelModel):
    author_id: str = Field(min_length=1, max_length=100)
    author_name: str = Field(default="旅行者", max_length=30)
    content: str = Field(min_length=1, max_length=80)
    latitude: float = Field(ge=-90, le=90)
    longitude: float = Field(ge=-180, le=180)
    poi_id: str | None = Field(default=None, max_length=100)
    poi_name: str = Field(default="未命名地点", max_length=80)
    node_type: NodeKind = "moment"
    visit_source: Literal[
        "foreground_geolocation", "moment", "journey"
    ] = "foreground_geolocation"
    visited_at: str | None = None

    @field_validator("content")
    @classmethod
    def validate_content(cls, value: str) -> str:
        return _clean_content(value)


class ReactionRequest(CamelModel):
    author_id: str = Field(min_length=1, max_length=100)
    kind: Literal["like", "helpful", "encounter"] = "like"


class CommentRequest(CamelModel):
    author_id: str = Field(min_length=1, max_length=100)
    author_name: str = Field(default="旅行者", max_length=30)
    content: str = Field(min_length=1, max_length=80)
    parent_id: str | None = Field(default=None, max_length=100)

    @field_validator("content")
    @classmethod
    def validate_content(cls, value: str) -> str:
        return _clean_content(value)


@router.get("/trace/nearby")
async def nearby_traces(
    lat: float = Query(ge=-90, le=90),
    lng: float = Query(ge=-180, le=180),
    radius: int = Query(default=300, ge=30, le=20_000_000),
    limit: int = Query(default=20, ge=1, le=500),
) -> dict[str, Any]:
    with _LOCK, _db() as conn:
        rows = conn.execute("SELECT * FROM trace_nodes").fetchall()
    nodes = [
        _row_node(row, lat, lng)
        for row in rows
        if _haversine(lat, lng, row["latitude"], row["longitude"]) <= radius
    ]
    nodes.sort(key=lambda node: node["distanceMeters"] or 0)
    return ok({"nodes": nodes[:limit]})


@router.get("/trace/nodes/{node_id}")
async def node_detail(
    node_id: str,
    lat: float | None = None,
    lng: float | None = None,
    author_id: str | None = Query(default=None, max_length=100),
) -> dict[str, Any]:
    with _LOCK, _db() as conn:
        node = conn.execute("SELECT * FROM trace_nodes WHERE id = ?", (node_id,)).fetchone()
        if not node:
            raise AppError("TRACE_NODE_NOT_FOUND", "这个地点还没有留痕。", status_code=404)
        traces = conn.execute(
            "SELECT * FROM traces WHERE node_id = ? AND status = 'ACTIVE' "
            "ORDER BY level DESC, published_at DESC LIMIT 30",
            (node_id,),
        ).fetchall()
        liked_ids: set[str] = set()
        if author_id:
            liked_ids = {
                row["trace_id"]
                for row in conn.execute(
                    "SELECT trace_id FROM trace_reactions "
                    "WHERE author_id = ? AND kind = 'like'",
                    (author_id,),
                ).fetchall()
            }
    return ok(
        {
            "node": _row_node(node, lat, lng),
            "traces": [
                _row_trace(row, row["id"] in liked_ids) for row in traces
            ],
        }
    )


@router.post("/trace/eligibility")
async def eligibility(payload: dict[str, Any], request: Request) -> dict[str, Any]:
    account = current_account(request)
    author_id = account["id"]
    lat = float(payload.get("latitude", 0))
    lng = float(payload.get("longitude", 0))
    with _LOCK, _db() as conn:
        used = conn.execute(
            "SELECT used FROM trace_credits WHERE author_id = ? AND day = ?",
            (author_id, _today()),
        ).fetchone()
        recent = conn.execute(
            "SELECT published_at FROM traces WHERE author_id = ? ORDER BY published_at DESC LIMIT 1",
            (author_id,),
        ).fetchone()
        nearby_today = conn.execute(
            "SELECT latitude, longitude FROM traces WHERE author_id = ? AND published_at >= ?",
            (author_id, f"{_today()}T00:00:00+00:00"),
        ).fetchall()
    remaining = max(0, _DAILY_CREDITS - (used["used"] if used else 0))
    reasons: list[str] = []
    if remaining <= 0:
        reasons.append("今天的留痕印记已经用完。")
    if recent:
        try:
            last = datetime.fromisoformat(recent["published_at"])
            if datetime.now(timezone.utc) - last < timedelta(minutes=5):
                reasons.append("两次发布至少间隔 5 分钟。")
        except ValueError:
            pass
    near_count = sum(
        1
        for row in nearby_today
        if _haversine(lat, lng, row["latitude"], row["longitude"]) <= _TRACE_MIN_DISTANCE_M
    )
    if near_count >= 2:
        reasons.append("50 米范围内今天最多发布 2 条。")
    return ok({"canPublish": not reasons, "remaining": remaining, "reasons": reasons})


@router.post("/trace")
async def create_trace(payload: TraceCreateRequest, request: Request) -> dict[str, Any]:
    account = current_account(request)
    author_id = account["id"]
    author_name = account["display_name"]
    if payload.visit_source == "foreground_geolocation":
        if not payload.visited_at:
            raise AppError("VISIT_PROOF_REQUIRED", "需要真实到访时间。", status_code=422)
        try:
            visited = datetime.fromisoformat(payload.visited_at.replace("Z", "+00:00"))
            if datetime.now(timezone.utc) - visited > timedelta(minutes=5):
                raise AppError("VISIT_PROOF_EXPIRED", "现场定位凭证已过期，请重新获取位置。", status_code=422)
        except ValueError as exc:
            raise AppError("VISIT_PROOF_INVALID", "到访时间无效。", status_code=422) from exc
    with _LOCK, _db() as conn:
        used_row = conn.execute(
            "SELECT used FROM trace_credits WHERE author_id = ? AND day = ?",
            (author_id, _today()),
        ).fetchone()
        used = used_row["used"] if used_row else 0
        if used >= _DAILY_CREDITS:
            raise AppError("TRACE_QUOTA_EXHAUSTED", "今天的留痕印记已经用完。", status_code=429)
        node = None
        if payload.poi_id:
            node = conn.execute(
                "SELECT * FROM trace_nodes WHERE poi_id = ? LIMIT 1", (payload.poi_id,)
            ).fetchone()
        if not node:
            candidates = conn.execute("SELECT * FROM trace_nodes").fetchall()
            node = next(
                (
                    row
                    for row in candidates
                    if _haversine(payload.latitude, payload.longitude, row["latitude"], row["longitude"]) <= 35
                    and row["name"].strip().lower() == payload.poi_name.strip().lower()
                ),
                None,
            )
        timestamp = _now()
        if node is None:
            node_id = f"node-{int(datetime.now().timestamp() * 1000)}-{author_id[:6]}"
            conn.execute(
                "INSERT INTO trace_nodes (id,name,latitude,longitude,poi_id,node_type,trace_count,highest_level,created_at,updated_at) "
                "VALUES (?,?,?,?,?,?,?,?,?,?)",
                (
                    node_id,
                    payload.poi_name.strip() or "未命名地点",
                    payload.latitude,
                    payload.longitude,
                    payload.poi_id,
                    payload.node_type,
                    0,
                    1,
                    timestamp,
                    timestamp,
                ),
            )
        else:
            node_id = node["id"]
        duplicate = conn.execute(
            "SELECT id FROM traces WHERE author_id = ? AND node_id = ? AND status = 'ACTIVE'",
            (author_id, node_id),
        ).fetchone()
        if duplicate:
            raise AppError(
                "TRACE_ONE_PER_PLACE",
                "你在这个地点已经有一条留痕，可以编辑原留痕或发表评论。",
                status_code=409,
            )
        recent = conn.execute(
            "SELECT published_at FROM traces WHERE author_id = ? ORDER BY published_at DESC LIMIT 1",
            (author_id,),
        ).fetchone()
        if recent:
            try:
                if datetime.now(timezone.utc) - datetime.fromisoformat(recent["published_at"]) < timedelta(minutes=5):
                    raise AppError("TRACE_COOLDOWN", "两次留痕至少间隔 5 分钟。", status_code=429)
            except ValueError:
                pass
        nearby_today = conn.execute(
            "SELECT latitude, longitude FROM traces WHERE author_id = ? AND published_at >= ?",
            (author_id, f"{_today()}T00:00:00+00:00"),
        ).fetchall()
        if sum(
            1
            for row in nearby_today
            if _haversine(payload.latitude, payload.longitude, row["latitude"], row["longitude"]) <= 50
        ) >= 2:
            raise AppError("TRACE_SPATIAL_LIMIT", "50 米范围内今天最多发布 2 条。", status_code=429)
        trace_id = f"trace-{int(datetime.now().timestamp() * 1000)}-{author_id[:6]}"
        conn.execute(
            "INSERT INTO traces (id,author_id,author_name,node_id,content,node_type,latitude,longitude,"
            "visit_source,visited_at,published_at,level,status,revision) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
            (
                trace_id,
                author_id,
                author_name.strip() or "旅行者",
                node_id,
                payload.content,
                payload.node_type,
                payload.latitude,
                payload.longitude,
                payload.visit_source,
                payload.visited_at or timestamp,
                timestamp,
                1,
                "ACTIVE",
                1,
            ),
        )
        conn.execute(
            "INSERT INTO trace_credits (author_id,day,used) VALUES (?,?,1) "
            "ON CONFLICT(author_id,day) DO UPDATE SET used = used + 1",
            (author_id, _today()),
        )
        conn.execute(
            "UPDATE trace_nodes SET trace_count = trace_count + 1, updated_at = ? WHERE id = ?",
            (timestamp, node_id),
        )
        _refresh_level(conn, author_id)
        row = conn.execute("SELECT * FROM traces WHERE id = ?", (trace_id,)).fetchone()
        node_row = conn.execute("SELECT * FROM trace_nodes WHERE id = ?", (node_id,)).fetchone()
    return ok({"trace": _row_trace(row), "node": _row_node(node_row)})


@router.delete("/trace/{trace_id}")
async def delete_trace(trace_id: str, request: Request) -> dict[str, Any]:
    """Delete a trace. Only its author or an administrator may do this."""
    account = current_account(request)
    with _LOCK, _db() as conn:
        trace = conn.execute(
            "SELECT node_id, author_id FROM traces WHERE id = ?", (trace_id,)
        ).fetchone()
        if not trace:
            raise AppError("TRACE_NOT_FOUND", "这条留痕不存在。", status_code=404)
        if trace["author_id"] != account["id"] and not bool(account["is_admin"]):
            raise AppError("TRACE_DELETE_FORBIDDEN", "只能删除自己的留痕。", status_code=403)
        node_id = trace["node_id"]
        conn.execute("DELETE FROM trace_reactions WHERE trace_id = ?", (trace_id,))
        conn.execute("DELETE FROM trace_comments WHERE trace_id = ?", (trace_id,))
        conn.execute("DELETE FROM traces WHERE id = ?", (trace_id,))
        conn.execute(
            "UPDATE trace_nodes SET trace_count = ("
            "SELECT COUNT(*) FROM traces t WHERE t.node_id = trace_nodes.id AND t.status = 'ACTIVE'"
            "), highest_level = COALESCE(("
            "SELECT MAX(t.level) FROM traces t WHERE t.node_id = trace_nodes.id AND t.status = 'ACTIVE'"
            "), 1), updated_at = ? WHERE id = ?",
            (_now(), node_id),
        )
        conn.execute("DELETE FROM trace_nodes WHERE trace_count = 0")
    return ok({"deleted": True})


@router.post("/trace/{trace_id}/reactions")
async def react(trace_id: str, payload: ReactionRequest, request: Request) -> dict[str, Any]:
    account = current_account(request)
    column = {"like": "like_count", "helpful": "helpful_count", "encounter": "encounter_count"}[payload.kind]
    with _LOCK, _db() as conn:
        trace = conn.execute("SELECT * FROM traces WHERE id = ?", (trace_id,)).fetchone()
        if not trace:
            raise AppError("TRACE_NOT_FOUND", "这条留痕不存在。", status_code=404)
        existing = conn.execute(
            "SELECT 1 FROM trace_reactions "
            "WHERE trace_id = ? AND author_id = ? AND kind = ?",
            (trace_id, account["id"], payload.kind),
        ).fetchone()
        if existing:
            conn.execute(
                "DELETE FROM trace_reactions "
                "WHERE trace_id = ? AND author_id = ? AND kind = ?",
                (trace_id, account["id"], payload.kind),
            )
            conn.execute(
                f"UPDATE traces SET {column} = MAX({column} - 1, 0) WHERE id = ?",
                (trace_id,),
            )
            active = False
        else:
            conn.execute(
                "INSERT INTO trace_reactions (trace_id,author_id,kind,created_at) VALUES (?,?,?,?)",
                (trace_id, account["id"], payload.kind, _now()),
            )
            conn.execute(f"UPDATE traces SET {column} = {column} + 1 WHERE id = ?", (trace_id,))
            active = True
        row = conn.execute(f"SELECT {column} AS count FROM traces WHERE id = ?", (trace_id,)).fetchone()
        _refresh_level(conn, trace["author_id"])
    return ok({"active": active, "count": row["count"]})


@router.get("/trace/{trace_id}/comments")
async def comments(trace_id: str, request: Request) -> dict[str, Any]:
    account = optional_account(request)
    with _LOCK, _db() as conn:
        if not conn.execute("SELECT id FROM traces WHERE id = ?", (trace_id,)).fetchone():
            raise AppError("TRACE_NOT_FOUND", "这条留痕不存在。", status_code=404)
        rows = conn.execute(
            "SELECT * FROM trace_comments WHERE trace_id = ? ORDER BY created_at ASC LIMIT 100",
            (trace_id,),
        ).fetchall()
        liked: set[str] = set()
        if account and rows:
            placeholders = ",".join("?" for _ in rows)
            liked_rows = conn.execute(
                f"SELECT comment_id FROM comment_reactions "
                f"WHERE account_id = ? AND comment_id IN ({placeholders})",
                (account["id"], *[row["id"] for row in rows]),
            ).fetchall()
            liked = {row["comment_id"] for row in liked_rows}
    return ok(
        {
            "comments": [
                {
                    "id": row["id"],
                    "traceId": row["trace_id"],
                    "authorId": row["author_id"],
                    "authorName": row["author_name"],
                    "content": row["content"],
                    "parentId": row["parent_comment_id"],
                    "likeCount": int(row["like_count"] or 0),
                    "liked": row["id"] in liked,
                    "createdAt": row["created_at"],
                }
                for row in rows
            ]
        }
    )


@router.post("/trace/{trace_id}/comments/{comment_id}/like")
async def like_comment(
    trace_id: str, comment_id: str, request: Request
) -> dict[str, Any]:
    account = current_account(request)
    with _LOCK, _db() as conn:
        comment = conn.execute(
            "SELECT id, author_id FROM trace_comments WHERE id = ? AND trace_id = ?",
            (comment_id, trace_id),
        ).fetchone()
        if not comment:
            raise AppError("COMMENT_NOT_FOUND", "这条评论不存在。", status_code=404)
        existing = conn.execute(
            "SELECT 1 FROM comment_reactions WHERE comment_id = ? AND account_id = ?",
            (comment_id, account["id"]),
        ).fetchone()
        if existing:
            conn.execute(
                "DELETE FROM comment_reactions WHERE comment_id = ? AND account_id = ?",
                (comment_id, account["id"]),
            )
            conn.execute(
                "UPDATE trace_comments SET like_count = MAX(like_count - 1, 0) WHERE id = ?",
                (comment_id,),
            )
            active = False
        else:
            conn.execute(
                "INSERT INTO comment_reactions (comment_id,account_id,created_at) VALUES (?,?,?)",
                (comment_id, account["id"], _now()),
            )
            conn.execute(
                "UPDATE trace_comments SET like_count = like_count + 1 WHERE id = ?",
                (comment_id,),
            )
            active = True
        _refresh_level(conn, comment["author_id"])
        count = conn.execute(
            "SELECT like_count FROM trace_comments WHERE id = ?", (comment_id,)
        ).fetchone()["like_count"]
    return ok({"active": active, "count": int(count or 0)})


@router.post("/trace/{trace_id}/comments")
async def add_comment(trace_id: str, payload: CommentRequest, request: Request) -> dict[str, Any]:
    account = current_account(request)
    comment_id = f"comment-{int(datetime.now().timestamp() * 1000)}-{account['id'][:6]}"
    with _LOCK, _db() as conn:
        trace = conn.execute(
            "SELECT author_id FROM traces WHERE id = ?", (trace_id,)
        ).fetchone()
        if not trace:
            raise AppError("TRACE_NOT_FOUND", "这条留痕不存在。", status_code=404)
        parent_id = payload.parent_id
        if parent_id:
            parent = conn.execute(
                "SELECT id FROM trace_comments WHERE id = ? AND trace_id = ?",
                (parent_id, trace_id),
            ).fetchone()
            if not parent:
                raise AppError(
                    "PARENT_COMMENT_NOT_FOUND",
                    "要回复的评论不存在。",
                    status_code=404,
                )
        conn.execute(
            "INSERT INTO trace_comments "
            "(id,trace_id,author_id,author_name,content,parent_comment_id,created_at) "
            "VALUES (?,?,?,?,?,?,?)",
            (
                comment_id,
                trace_id,
                account["id"],
                account["display_name"],
                payload.content,
                parent_id,
                _now(),
            ),
        )
        conn.execute("UPDATE traces SET comment_count = comment_count + 1 WHERE id = ?", (trace_id,))
        _refresh_level(conn, trace["author_id"])
        _refresh_level(conn, account["id"])
        row = conn.execute("SELECT * FROM trace_comments WHERE id = ?", (comment_id,)).fetchone()
    return ok(
        {
            "comment": {
                "id": row["id"],
                "traceId": row["trace_id"],
                "authorId": row["author_id"],
                "authorName": row["author_name"],
                "content": row["content"],
                "parentId": row["parent_comment_id"],
                "likeCount": int(row["like_count"] or 0),
                "liked": False,
                "createdAt": row["created_at"],
            }
        }
    )


@router.delete("/trace/{trace_id}/comments/{comment_id}")
async def delete_comment(
    trace_id: str, comment_id: str, request: Request
) -> dict[str, Any]:
    """Delete a comment. Its author, the trace author and admins may do this."""
    account = current_account(request)
    with _LOCK, _db() as conn:
        comment = conn.execute(
            "SELECT author_id FROM trace_comments WHERE id = ? AND trace_id = ?",
            (comment_id, trace_id),
        ).fetchone()
        if not comment:
            raise AppError("COMMENT_NOT_FOUND", "这条评论不存在。", status_code=404)
        trace = conn.execute(
            "SELECT author_id FROM traces WHERE id = ?", (trace_id,)
        ).fetchone()
        if not trace:
            raise AppError("TRACE_NOT_FOUND", "这条留痕不存在。", status_code=404)
        allowed = (
            comment["author_id"] == account["id"]
            or trace["author_id"] == account["id"]
            or bool(account["is_admin"])
        )
        if not allowed:
            raise AppError(
                "COMMENT_DELETE_FORBIDDEN",
                "只能删除自己的评论，或由留痕作者删除。",
                status_code=403,
            )
        conn.execute(
            "UPDATE trace_comments SET parent_comment_id = NULL "
            "WHERE parent_comment_id = ? AND trace_id = ?",
            (comment_id, trace_id),
        )
        conn.execute(
            "DELETE FROM comment_reactions WHERE comment_id = ?", (comment_id,)
        )
        conn.execute(
            "DELETE FROM trace_comments WHERE id = ? AND trace_id = ?",
            (comment_id, trace_id),
        )
        conn.execute(
            "UPDATE traces SET comment_count = MAX(comment_count - 1, 0) WHERE id = ?",
            (trace_id,),
        )
        _refresh_level(conn, trace["author_id"])
        _refresh_level(conn, comment["author_id"])
    return ok({"deleted": True})


class ViewBatchRequest(CamelModel):
    trace_ids: list[str] = Field(min_length=1, max_length=50)


@router.post("/trace/views")
async def record_trace_views(
    payload: ViewBatchRequest, request: Request
) -> dict[str, Any]:
    """Record one view per signed-in viewer/trace/day.

    Views are persisted in the cloud SQLite database so the 浏览榜 is not
    rebuilt from local storage and survives clearing/reinstalling the app.
    """
    account = current_account(request)
    day = _today()
    recorded = 0
    with _LOCK, _db() as conn:
        for trace_id in dict.fromkeys(payload.trace_ids):
            exists = conn.execute(
                "SELECT 1 FROM traces WHERE id = ? AND status = 'ACTIVE'",
                (trace_id,),
            ).fetchone()
            if not exists:
                continue
            cursor = conn.execute(
                "INSERT OR IGNORE INTO trace_views "
                "(trace_id,viewer_key,day,created_at) VALUES (?,?,?,?)",
                (trace_id, account["id"], day, _now()),
            )
            if cursor.rowcount > 0:
                recorded += 1
    return ok({"recorded": recorded})


@router.get("/leaderboard")
async def leaderboard(
    request: Request,
    lat: float = Query(ge=-90, le=90),
    lng: float = Query(ge=-180, le=180),
    radius: int = Query(default=3000, ge=500, le=10000),
    limit: int = Query(default=50, ge=1, le=100),
) -> dict[str, Any]:
    """Rank liked traces and comments inside the radius.

    Each row carries the liked content, so the client can show what the
    comment said and which trace it belongs to. Source events live in the
    server SQLite database; no leaderboard numbers come from local storage.
    A signed-in viewer also receives their own liked state for direct toggling.
    """
    account = optional_account(request)
    with _LOCK, _db() as conn:
        trace_rows = conn.execute(
            "SELECT t.id,t.author_id,t.content,t.like_count,t.comment_count,"
            "t.published_at,t.latitude,t.longitude,n.name AS place_name "
            "FROM traces t LEFT JOIN trace_nodes n ON n.id = t.node_id "
            "WHERE t.status = 'ACTIVE'"
        ).fetchall()
        nearby = [
            row
            for row in trace_rows
            if _haversine(
                lat,
                lng,
                float(row["latitude"]),
                float(row["longitude"]),
            )
            <= radius
        ]
        trace_ids = [row["id"] for row in nearby]
        comment_rows: list[sqlite3.Row] = []
        if trace_ids:
            placeholders = ",".join("?" for _ in trace_ids)
            comment_rows = conn.execute(
                f"SELECT id,trace_id,author_id,content,like_count,created_at "
                f"FROM trace_comments WHERE trace_id IN ({placeholders}) "
                f"AND like_count > 0",
                trace_ids,
            ).fetchall()

        comment_ids = [row["id"] for row in comment_rows]
        trace_liked: set[str] = set()
        comment_liked: set[str] = set()
        if account:
            if trace_ids:
                placeholders = ",".join("?" for _ in trace_ids)
                rows = conn.execute(
                    f"SELECT trace_id FROM trace_reactions "
                    f"WHERE author_id = ? AND kind = 'like' "
                    f"AND trace_id IN ({placeholders})",
                    (account["id"], *trace_ids),
                ).fetchall()
                trace_liked = {row["trace_id"] for row in rows}
            if comment_ids:
                placeholders = ",".join("?" for _ in comment_ids)
                rows = conn.execute(
                    f"SELECT comment_id FROM comment_reactions "
                    f"WHERE account_id = ? AND comment_id IN ({placeholders})",
                    (account["id"], *comment_ids),
                ).fetchall()
                comment_liked = {row["comment_id"] for row in rows}

        trace_by_id = {row["id"]: row for row in nearby}
        raw: list[dict[str, Any]] = []
        for row in nearby:
            likes = int(row["like_count"] or 0)
            if likes <= 0:
                continue
            raw.append(
                {
                    "id": f"trace:{row['id']}",
                    "kind": "trace",
                    "traceId": row["id"],
                    "commentId": None,
                    "authorId": str(row["author_id"]),
                    "liked": row["id"] in trace_liked,
                    "value": likes,
                    "content": row["content"],
                    "traceContent": row["content"],
                    "placeName": row["place_name"],
                    "latitude": float(row["latitude"]),
                    "longitude": float(row["longitude"]),
                    "createdAt": row["published_at"],
                    "traceAuthorId": str(row["author_id"]),
                    "traceLiked": row["id"] in trace_liked,
                    "tracePublishedAt": row["published_at"],
                    "traceLikeCount": likes,
                    "traceCommentCount": int(row["comment_count"] or 0),
                }
            )
        for row in comment_rows:
            trace = trace_by_id.get(row["trace_id"])
            if not trace:
                continue
            raw.append(
                {
                    "id": f"comment:{row['id']}",
                    "kind": "comment",
                    "traceId": trace["id"],
                    "commentId": row["id"],
                    "authorId": str(row["author_id"]),
                    "liked": row["id"] in comment_liked,
                    "value": int(row["like_count"] or 0),
                    "content": row["content"],
                    "traceContent": trace["content"],
                    "placeName": trace["place_name"],
                    "latitude": float(trace["latitude"]),
                    "longitude": float(trace["longitude"]),
                    "createdAt": row["created_at"],
                    "traceAuthorId": str(trace["author_id"]),
                    "traceLiked": trace["id"] in trace_liked,
                    "tracePublishedAt": trace["published_at"],
                    "traceLikeCount": int(trace["like_count"] or 0),
                    "traceCommentCount": int(trace["comment_count"] or 0),
                }
            )

        account_ids = sorted(
            {entry["authorId"] for entry in raw}
            | {entry["traceAuthorId"] for entry in raw}
        )
        accounts: dict[str, sqlite3.Row] = {}
        if account_ids:
            placeholders = ",".join("?" for _ in account_ids)
            rows = conn.execute(
                f"SELECT * FROM accounts WHERE id IN ({placeholders})",
                account_ids,
            ).fetchall()
            accounts = {row["id"]: row for row in rows}

    visible = [
        entry
        for entry in raw
        if entry["authorId"] in accounts and entry["traceAuthorId"] in accounts
    ]
    # Newest first on ties, then rank by the number of likes.
    visible.sort(key=lambda entry: entry["createdAt"] or "", reverse=True)
    visible.sort(key=lambda entry: entry["value"], reverse=True)

    entries = []
    for entry in visible[:limit]:
        author = _account_json(accounts[entry["authorId"]])
        trace_author = _account_json(accounts[entry["traceAuthorId"]])
        entries.append(
            {
                "id": entry["id"],
                "kind": entry["kind"],
                "traceId": entry["traceId"],
                "commentId": entry["commentId"],
                "authorId": entry["authorId"],
                "username": author["username"],
                "displayName": author["displayName"],
                "avatarUrl": author["avatarUrl"],
                "level": author["level"],
                "liked": entry["liked"],
                "value": entry["value"],
                "content": entry["content"],
                "traceContent": entry["traceContent"],
                "traceAuthorId": entry["traceAuthorId"],
                "traceAuthorName": trace_author["displayName"]
                or trace_author["username"],
                "traceAuthorAvatarUrl": trace_author["avatarUrl"],
                "traceLiked": entry["traceLiked"],
                "tracePublishedAt": entry["tracePublishedAt"],
                "traceLikeCount": entry["traceLikeCount"],
                "traceCommentCount": entry["traceCommentCount"],
                "placeName": entry["placeName"],
                "latitude": entry["latitude"],
                "longitude": entry["longitude"],
                "createdAt": entry["createdAt"],
            }
        )
    return ok(
        {
            "radiusMeters": radius,
            "center": {"latitude": lat, "longitude": lng},
            "entries": entries,
        }
    )
