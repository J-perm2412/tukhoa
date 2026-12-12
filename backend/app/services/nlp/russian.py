import re
import simplemma
from wordfreq import zipf_frequency

from app.services.nlp.base import LanguageAdapter


_RU_SENTENCE_SPLIT_RE = re.compile(r"(?<=[.!?])\s+(?=[\"'«(\[]?[А-ЯЁ0-9])")
_RU_TOKEN_RE = re.compile(r"\b[А-Яа-яЁё]{3,}(?:-[А-Яа-яЁё]{2,})?\b")

_RU_STOPWORDS = {
    "что", "это", "как", "так", "его", "она", "они", "для", "все", "или",
    "быть", "был", "была", "были", "есть", "при", "под", "над", "без", "про",
    "уже", "еще", "ещё", "тоже", "только", "если", "когда", "чтобы", "потому",
    "очень", "здесь", "там", "где", "кто", "чем", "нас", "вас", "них", "мой",
    "твой", "свой", "наш", "ваш", "этот", "эта", "эти", "тот", "того", "том",
}


class RussianAdapter(LanguageAdapter):
    """Language adapter for Russian (Cyrillic tokenization, ё normalization, cloze)."""

    code = "ru"
    name = "Tiếng Nga (Русский)"
    enabled = True
    tts_voice = "ru-RU-SvetlanaNeural"
    note = "Sẵn sàng (Tiếng Nga)"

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
        lemma = simplemma.lemmatize(lower, lang="ru").lower().strip()
        return lemma.replace("ё", "е")

    def zipf_frequency(self, lemma: str) -> float:
        return float(zipf_frequency(lemma, "ru"))

    def make_cloze(self, sentence: str, target_words: list[str]) -> tuple[str, str]:
        """Match exact forms first, then allow Cyrillic е/ё equivalence."""
        for candidate in target_words:
            clean = candidate.strip()
            if not clean:
                continue
            exact = re.compile(rf"(?<!\w)({re.escape(clean)})(?!\w)", re.IGNORECASE)
            match = exact.search(sentence)
            if not match:
                parts = [
                    "[её]" if ch.lower() in {"е", "ё"} else re.escape(ch)
                    for ch in clean
                ]
                yo_pattern = re.compile(
                    rf"(?<!\w)({''.join(parts)})(?!\w)", re.IGNORECASE
                )
                match = yo_pattern.search(sentence)
            if match:
                answer = match.group(1)
                cloze = sentence[: match.start()] + "_____" + sentence[match.end() :]
                return cloze, answer
        fallback = target_words[0] if target_words else ""
        return f"{sentence} (_____)", fallback
