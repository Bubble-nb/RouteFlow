from __future__ import annotations

import gzip
import os
import re
import shutil
import tempfile
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from fastapi import APIRouter, File, Request, UploadFile
from fastapi.responses import Response

from app.api.trace import current_account, current_admin
from app.utils.errors import AppError
from app.utils.response import ok

router = APIRouter(tags=["cloud"])

CLOUD_ROOT = Path(
    os.environ.get("ROUTEFLOW_CLOUD_ROOT", "/opt/routeflow/cloud")
)
MAX_BACKUP_BYTES = int(os.environ.get("ROUTEFLOW_CLOUD_MAX_MB", "256")) * 1024 * 1024
KEEP_BACKUPS = 3


def _safe_id(value: str) -> str:
    return re.sub(r"[^A-Za-z0-9_-]", "", value or "") or "unknown"


def _role(account: Any) -> str:
    return "admin" if bool(account["is_admin"]) else "users"


def _account_dirs(account: Any) -> tuple[Path, Path]:
    account_id = _safe_id(account["id"])
    role_dir = CLOUD_ROOT / _role(account) / account_id
    all_dir = CLOUD_ROOT / "all" / account_id
    for path in (role_dir, all_dir):
        path.mkdir(parents=True, exist_ok=True, mode=0o700)
    return role_dir, all_dir


def _backup_files(directory: Path) -> list[Path]:
    if not directory.exists():
        return []
    files = [
        path
        for path in directory.iterdir()
        if path.is_file() and path.name.endswith(".json.gz")
    ]
    return sorted(files, key=lambda path: path.stat().st_mtime, reverse=True)


def _meta(path: Path) -> dict[str, Any]:
    stat = path.stat()
    return {
        "name": path.name,
        "bytes": stat.st_size,
        "createdAt": datetime.fromtimestamp(
            stat.st_mtime, timezone.utc
        ).isoformat(),
    }


def _prune(directory: Path) -> None:
    for old in _backup_files(directory)[KEEP_BACKUPS:]:
        try:
            old.unlink()
        except OSError:
            pass


def _status(account: Any) -> dict[str, Any]:
    role_dir, _ = _account_dirs(account)
    files = _backup_files(role_dir)
    return {
        "role": _role(account),
        "exists": bool(files),
        "count": len(files),
        "latest": _meta(files[0]) if files else None,
        "backups": [_meta(path) for path in files],
    }


@router.get("/cloud/backups")
def cloud_status(request: Request) -> dict[str, Any]:
    return ok(_status(current_account(request)))


@router.post("/cloud/backups")
async def upload_backup(
    request: Request,
    backup: UploadFile = File(...),
) -> dict[str, Any]:
    account = current_account(request)
    role_dir, all_dir = _account_dirs(account)
    size = 0
    temp_path = ""
    try:
        handle = tempfile.NamedTemporaryFile(
            delete=False, dir=str(role_dir), suffix=".upload"
        )
        temp_path = handle.name
        try:
            while True:
                chunk = await backup.read(1024 * 1024)
                if not chunk:
                    break
                size += len(chunk)
                if size > MAX_BACKUP_BYTES:
                    raise AppError(
                        "CLOUD_BACKUP_TOO_LARGE",
                        "备份文件太大，无法上传到云端。",
                        status_code=413,
                    )
                handle.write(chunk)
        finally:
            handle.close()
        if size == 0:
            raise AppError("CLOUD_BACKUP_EMPTY", "备份文件是空的。", status_code=422)
        with open(temp_path, "rb") as source:
            head = source.read(64).lstrip()
        if not head.startswith(b"{"):
            raise AppError(
                "CLOUD_BACKUP_INVALID",
                "备份文件不是 RouteFlow 工作区备份。",
                status_code=422,
            )

        stamp = datetime.now(timezone.utc).strftime("%Y%m%d-%H%M%S")
        name = (
            f"routeflow-workspace-{stamp}-{uuid.uuid4().hex[:6]}.json.gz"
        )
        role_path = role_dir / name
        all_path = all_dir / name
        with open(temp_path, "rb") as source, gzip.open(
            role_path, "wb", compresslevel=6
        ) as target:
            shutil.copyfileobj(source, target)
        os.chmod(role_path, 0o600)
        try:
            os.link(role_path, all_path)
        except OSError:
            shutil.copy2(role_path, all_path)
            os.chmod(all_path, 0o600)
        _prune(role_dir)
        _prune(all_dir)
        return ok(
            {
                "role": _role(account),
                "backup": _meta(role_path),
            }
        )
    finally:
        if temp_path:
            try:
                os.unlink(temp_path)
            except OSError:
                pass


@router.get("/cloud/backups/latest")
def download_latest(request: Request) -> Response:
    account = current_account(request)
    role_dir, _ = _account_dirs(account)
    files = _backup_files(role_dir)
    if not files:
        raise AppError(
            "CLOUD_BACKUP_MISSING",
            "这个账号还没有云端备份。",
            status_code=404,
        )
    latest = files[0]
    return Response(
        content=gzip.decompress(latest.read_bytes()),
        media_type="application/json",
        headers={
            "Content-Disposition": 'attachment; filename="routeflow-cloud-backup.json"',
            "Cache-Control": "no-store",
        },
    )


@router.get("/admin/cloud/backups")
def admin_cloud_status(request: Request) -> dict[str, Any]:
    current_admin(request)
    accounts: list[dict[str, Any]] = []
    for role in ("admin", "users"):
        role_root = CLOUD_ROOT / role
        if not role_root.exists():
            continue
        for account_dir in sorted(role_root.iterdir()):
            if not account_dir.is_dir():
                continue
            files = _backup_files(account_dir)
            if not files:
                continue
            accounts.append(
                {
                    "accountId": account_dir.name,
                    "role": role,
                    "count": len(files),
                    "latest": _meta(files[0]),
                }
            )
    return ok({"accounts": accounts, "root": str(CLOUD_ROOT)})


@router.get("/admin/cloud/backups/{account_id}/latest")
def admin_download_latest(account_id: str, request: Request) -> Response:
    current_admin(request)
    safe = _safe_id(account_id)
    for role in ("admin", "users"):
        directory = CLOUD_ROOT / role / safe
        files = _backup_files(directory)
        if files:
            return Response(
                content=gzip.decompress(files[0].read_bytes()),
                media_type="application/json",
                headers={
                    "Content-Disposition": (
                        f'attachment; filename="routeflow-{safe}.json"'
                    ),
                    "Cache-Control": "no-store",
                },
            )
    raise AppError(
        "CLOUD_BACKUP_MISSING",
        "这个账号还没有云端备份。",
        status_code=404,
    )
