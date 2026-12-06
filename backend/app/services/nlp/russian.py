import re
import simplemma
from wordfreq import zipf_frequency

from app.services.nlp.base import LanguageAdapter


_RU_SENTENCE_SPLIT_RE = re.compile(r"(?<=[.!?])\s+(?=[\"'«(]?[А-ЯЁ0-9])")
_RU_TOKEN_RE = re.compile(r"\b[А-Яа-яЁё]{3,}(?:-[А-Яа-яЁё]{2,})?\b")

_RU_STOPWORDS = {
    "что", "это", "как", "так", "его", "она", "они", "для", "все", "или",
    "быть", "был", "была", "были", "есть", "при", "под", "над", "без", "про",
    "уже", "еще", "ещё", "тоже", "только", "если", "когда", "чтобы", "потому",
    "очень", "здесь", "там", "где", "кто", "чем", "нас", "вас", "них", "мой",
    "твой", "свой", "наш", "ваш", "этот", "эта", "эти", "тот", "того", "том",
}


class RussianAdapter(LanguageAdapter):
    """Prepared multi-language scaffold for Russian (Phase 2 activation)."""

    code = "ru"
    name = "Tiếng Nga (Русский)"
    enabled = False
    tts_voice = "ru-RU-SvetlanaNeural"
    note = "Khung sẵn sàng — sẽ kích hoạt ở Phase 2"

    @property
    def stopwords(self) -> set[str]:
        return _RU_STOPWORDS

    def split_sentences(self, text: str) -> list[str]:
        normalized = re.sub(r"\s+", " ", text).strip()
        if not normalized:
            return []
        return [s.strip() for s in _RU_SENTENCE_SPLIT_RE.split(normalized) if len(s.strip()) >= 8]

    def tokenize(self, sentence: str) -> list[str]:
        return _RU_TOKEN_RE.findall(sentence)

    def lemmatize(self, token: str) -> str:
        lower = token.lower().replace("ё", "е")
        return simplemma.lemmatize(lower, lang="ru").lower().strip()

    def zipf_frequency(self, lemma: str) -> float:
        return float(zipf_frequency(lemma, "ru"))
