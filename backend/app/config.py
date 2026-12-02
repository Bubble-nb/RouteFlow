from functools import lru_cache
from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict

BASE_DIR = Path(__file__).resolve().parent.parent


class Settings(BaseSettings):
    """All runtime configuration. Secrets live in backend/.env only."""

    model_config = SettingsConfigDict(
        env_file=str(BASE_DIR / ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
        case_sensitive=False,
    )

    app_name: str = "RouteFlow API"
    app_version: str = "0.1.0"
    debug: bool = False
    api_prefix: str = "/api/v1"

    # AI extraction (Phase 3)
    ai_provider: str = ""
    ai_api_key: str = ""
    ai_base_url: str = ""
    ai_model: str = ""
    # Text-only chat models (e.g. deepseek-chat) reject image content.
    ai_supports_vision: bool = False

    # AMap
    amap_web_service_key: str = ""
    amap_security_js_code: str = ""
    amap_web_service_base: str = "https://restapi.amap.com"
    amap_js_base: str = "https://webapi.amap.com"
    amap_timeout_seconds: float = 15.0
    amap_max_concurrency: int = 5

    # Upload limits
    max_file_size_mb: int = 20
    max_upload_total_mb: int = 50
    max_upload_files: int = 10

    # Per-IP business API limit. Vite dev + a single phone are far below this.
    rate_limit_per_minute: int = 300

    cors_allowed_origins: str = "http://localhost:5180,http://127.0.0.1:5180"

    @property
    def cors_origin_list(self) -> list[str]:
        return [item.strip() for item in self.cors_allowed_origins.split(",") if item.strip()]

    @property
    def amap_configured(self) -> bool:
        return bool(self.amap_web_service_key)

    @property
    def amap_security_configured(self) -> bool:
        return bool(self.amap_security_js_code)

    @property
    def ai_configured(self) -> bool:
        return bool(self.ai_api_key and self.ai_base_url and self.ai_model)


@lru_cache
def get_settings() -> Settings:
    return Settings()
