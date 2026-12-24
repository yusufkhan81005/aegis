"""Application settings. All values can be overridden with environment variables."""
from functools import lru_cache
from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict

BACKEND_DIR = Path(__file__).resolve().parent.parent
DATA_DIR = BACKEND_DIR / "data"


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    app_name: str = "Aegis Safety API"
    secret_key: str = "dev-only-change-me-in-production"
    database_url: str = ""
    upload_dir: str = ""
    cors_origins: str = "http://localhost:5173,http://127.0.0.1:5173"
    demo_mode: bool = True
    token_expire_minutes: int = 720
    default_grace_seconds: int = 10
    max_upload_mb: int = 5
    seed_on_startup: bool = True

    def resolved_database_url(self) -> str:
        if self.database_url:
            return self.database_url
        return "sqlite:///" + (DATA_DIR / "aegis.db").as_posix()

    def resolved_upload_dir(self) -> Path:
        path = Path(self.upload_dir) if self.upload_dir else DATA_DIR / "uploads"
        path.mkdir(parents=True, exist_ok=True)
        return path

    def cors_origin_list(self) -> list[str]:
        return [origin.strip() for origin in self.cors_origins.split(",") if origin.strip()]


@lru_cache
def get_settings() -> Settings:
    return Settings()
