from pathlib import Path
from functools import lru_cache
from pydantic_settings import BaseSettings, SettingsConfigDict


PROJECT_ROOT = Path(__file__).resolve().parents[2]
DATA_DIR = PROJECT_ROOT / "data"
AUDIO_DIR = DATA_DIR / "audio"
UPLOAD_DIR = DATA_DIR / "uploads"
DEFAULT_DB_PATH = DATA_DIR / "tukhoa.db"


class Settings(BaseSettings):
    """Application configuration loaded from environment or .env file."""

    app_name: str = "TuKhoa API"
    database_url: str = f"sqlite:///{DEFAULT_DB_PATH.as_posix()}"
    data_dir: Path = DATA_DIR
    audio_dir: Path = AUDIO_DIR
    upload_dir: Path = UPLOAD_DIR

    # LLM defaults (can be overridden via AppSetting in SQLite)
    llm_provider: str = "fallback"  # gemini | openai | fallback
    gemini_api_key: str = ""
    openai_api_key: str = ""
    openai_base_url: str = "https://api.openai.com/v1"
    llm_model: str = "gemini-3.5-flash-lite"

    # Study defaults
    default_min_cefr: str = "B1"
    default_daily_new_limit: int = 20

    model_config = SettingsConfigDict(
        env_file=(str(PROJECT_ROOT / ".env"), str(PROJECT_ROOT / "backend" / ".env")),
        env_file_encoding="utf-8",
        extra="ignore",
    )


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    settings = Settings()
    settings.data_dir.mkdir(parents=True, exist_ok=True)
    settings.audio_dir.mkdir(parents=True, exist_ok=True)
    settings.upload_dir.mkdir(parents=True, exist_ok=True)
    return settings
