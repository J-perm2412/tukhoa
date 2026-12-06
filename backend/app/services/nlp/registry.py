from app.schemas.settings import LanguageInfo
from app.services.nlp.base import LanguageAdapter
from app.services.nlp.english import EnglishAdapter
from app.services.nlp.russian import RussianAdapter


_ADAPTERS: dict[str, LanguageAdapter] = {
    "en": EnglishAdapter(),
    "ru": RussianAdapter(),
}


def get_adapter(language: str, *, allow_disabled: bool = False) -> LanguageAdapter:
    adapter = _ADAPTERS.get(language)
    if adapter is None:
        raise ValueError(f"Ngôn ngữ '{language}' chưa được hỗ trợ.")
    if not adapter.enabled and not allow_disabled:
        raise ValueError(
            f"Ngôn ngữ '{adapter.name}' hiện đang ở trạng thái chuẩn bị (Phase 2). Vui lòng chọn Tiếng Anh (en)."
        )
    return adapter


def list_languages() -> list[LanguageInfo]:
    return [
        LanguageInfo(
            code=adapter.code,
            name=adapter.name,
            enabled=adapter.enabled,
            tts_voice=adapter.tts_voice,
            note=adapter.note,
        )
        for adapter in _ADAPTERS.values()
    ]
