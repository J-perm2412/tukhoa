from pydantic import BaseModel, Field


class LanguageInfo(BaseModel):
    code: str
    name: str
    enabled: bool
    tts_voice: str
    note: str = ""


class SettingsOut(BaseModel):
    llm_provider: str
    llm_model: str
    openai_base_url: str
    has_gemini_key: bool
    has_openai_key: bool
    gemini_key_masked: str
    openai_key_masked: str
    default_min_cefr: str
    daily_new_limit: int
    languages: list[LanguageInfo]


class SettingsUpdate(BaseModel):
    llm_provider: str | None = None
    llm_model: str | None = None
    openai_base_url: str | None = None
    gemini_api_key: str | None = None
    openai_api_key: str | None = None
    default_min_cefr: str | None = None
    daily_new_limit: int | None = Field(default=None, ge=1, le=200)
