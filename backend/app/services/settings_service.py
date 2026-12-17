from dataclasses import dataclass
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.config import get_settings
from app.db.models import AppSetting
from app.services.llm.provider import FallbackProvider, GeminiProvider, OpenAIProvider


@dataclass
class EffectiveSettings:
    llm_provider: str
    llm_model: str
    openai_base_url: str
    gemini_api_key: str
    openai_api_key: str
    default_min_cefr: str
    daily_new_limit: int


def mask_secret(value: str) -> str:
    if not value:
        return ""
    if len(value) <= 8:
        return "****"
    return f"{value[:4]}...{value[-4:]}"


def get_effective_settings(db: Session) -> EffectiveSettings:
    env = get_settings()
    rows = {r.key: r.value for r in db.scalars(select(AppSetting)).all()}

    provider = rows.get("llm_provider", env.llm_provider).strip() or "fallback"
    gemini_key = rows.get("gemini_api_key", env.gemini_api_key).strip()
    openai_key = rows.get("openai_api_key", env.openai_api_key).strip()
    openai_base_url = (
        rows.get("openai_base_url", env.openai_base_url).strip()
        or "https://api.openai.com/v1"
    )
    default_min_cefr = rows.get("default_min_cefr", env.default_min_cefr).strip() or "B1"

    try:
        daily_new_limit = int(rows.get("daily_new_limit", str(env.default_daily_new_limit)))
    except ValueError:
        daily_new_limit = env.default_daily_new_limit

    # Auto-detect if user configured an env key while provider remained fallback
    if "llm_provider" not in rows:
        if gemini_key:
            provider = "gemini"
        elif openai_key:
            provider = "openai"

    default_model = "gpt-4o-mini" if provider == "openai" else "gemini-3.5-flash-lite"
    if "llm_model" in rows:
        llm_model = rows["llm_model"].strip() or default_model
    else:
        env_model = env.llm_model.strip()
        if provider == "openai" and env_model == "gemini-3.5-flash-lite":
            llm_model = default_model
        else:
            llm_model = env_model or default_model

    return EffectiveSettings(
        llm_provider=provider,
        llm_model=llm_model,
        openai_base_url=openai_base_url,
        gemini_api_key=gemini_key,
        openai_api_key=openai_key,
        default_min_cefr=default_min_cefr,
        daily_new_limit=max(1, min(200, daily_new_limit)),
    )


def upsert_settings(db: Session, updates: dict[str, str]) -> EffectiveSettings:
    for key, val in updates.items():
        row = db.get(AppSetting, key)
        if row is None:
            db.add(AppSetting(key=key, value=val))
        else:
            row.value = val
    db.commit()
    return get_effective_settings(db)


def build_llm_provider(eff: EffectiveSettings) -> tuple[FallbackProvider | GeminiProvider | OpenAIProvider, str | None]:
    if eff.llm_provider == "gemini":
        if eff.gemini_api_key:
            return GeminiProvider(api_key=eff.gemini_api_key, model=eff.llm_model), None
        return (
            FallbackProvider(),
            "Chưa nhập Gemini API key nên hệ thống tạm dùng chế độ Offline Fallback.",
        )
    if eff.llm_provider == "openai":
        is_local = "localhost" in eff.openai_base_url or "127.0.0.1" in eff.openai_base_url
        if eff.openai_api_key or is_local:
            return (
                OpenAIProvider(
                    api_key=eff.openai_api_key,
                    model=eff.llm_model,
                    base_url=eff.openai_base_url,
                ),
                None,
            )
        return (
            FallbackProvider(),
            "Chưa nhập OpenAI API key nên hệ thống tạm dùng chế độ Offline Fallback.",
        )
    return (
        FallbackProvider(),
        "Đang ở chế độ Offline Fallback (nhập Gemini hoặc OpenAI key trong Cài đặt để dịch ngữ cảnh AI).",
    )
