from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.db.database import get_db
from app.schemas.settings import SettingsOut, SettingsUpdate
from app.services.nlp.registry import list_languages
from app.services.settings_service import (
    get_effective_settings,
    mask_secret,
    upsert_settings,
)

router = APIRouter(prefix="/api", tags=["settings"])


def _to_settings_out(eff) -> SettingsOut:
    return SettingsOut(
        llm_provider=eff.llm_provider,
        llm_model=eff.llm_model,
        openai_base_url=eff.openai_base_url,
        has_gemini_key=bool(eff.gemini_api_key),
        has_openai_key=bool(eff.openai_api_key),
        gemini_key_masked=mask_secret(eff.gemini_api_key),
        openai_key_masked=mask_secret(eff.openai_api_key),
        default_min_cefr=eff.default_min_cefr,
        daily_new_limit=eff.daily_new_limit,
        languages=list_languages(),
    )


@router.get("/health")
def health(db: Session = Depends(get_db)):
    eff = get_effective_settings(db)
    return {
        "status": "ok",
        "llm_provider": eff.llm_provider,
        "has_ai_key": bool(eff.gemini_api_key or eff.openai_api_key),
        "languages": [lang.model_dump() for lang in list_languages()],
    }


@router.get("/settings", response_model=SettingsOut)
def read_settings(db: Session = Depends(get_db)):
    return _to_settings_out(get_effective_settings(db))


@router.put("/settings", response_model=SettingsOut)
def update_settings(payload: SettingsUpdate, db: Session = Depends(get_db)):
    updates: dict[str, str] = {}
    if payload.llm_provider is not None:
        updates["llm_provider"] = payload.llm_provider
    if payload.llm_model is not None:
        updates["llm_model"] = payload.llm_model
    if payload.openai_base_url is not None:
        updates["openai_base_url"] = payload.openai_base_url
    if payload.gemini_api_key is not None:
        updates["gemini_api_key"] = payload.gemini_api_key
    if payload.openai_api_key is not None:
        updates["openai_api_key"] = payload.openai_api_key
    if payload.default_min_cefr is not None:
        updates["default_min_cefr"] = payload.default_min_cefr
    if payload.daily_new_limit is not None:
        updates["daily_new_limit"] = str(payload.daily_new_limit)

    eff = upsert_settings(db, updates)
    return _to_settings_out(eff)
