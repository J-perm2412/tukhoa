from abc import ABC, abstractmethod
import re


class LanguageAdapter(ABC):
    """Base interface for language-specific tokenization, lemmatization, and CEFR scoring."""

    code: str
    name: str
    enabled: bool = True
    tts_voice: str
    note: str = ""

    @property
    @abstractmethod
    def stopwords(self) -> set[str]:
        ...

    @abstractmethod
    def split_sentences(self, text: str) -> list[str]:
        ...

    @abstractmethod
    def tokenize(self, sentence: str) -> list[str]:
        ...

    @abstractmethod
    def lemmatize(self, token: str) -> str:
        ...

    @abstractmethod
    def zipf_frequency(self, lemma: str) -> float:
        ...

    def zipf_to_cefr(self, zipf: float) -> str:
        """Map wordfreq Zipf scale (0-8) to approximate CEFR band."""
        if zipf >= 5.6:
            return "A1"
        if zipf >= 4.9:
            return "A2"
        if zipf >= 4.2:
            return "B1"
        if zipf >= 3.5:
            return "B2"
        if zipf >= 2.7:
            return "C1"
        return "C2"

    def cefr_rarity_weight(self, cefr: str) -> float:
        """Priority weight favoring B1-C1 study-worthy vocabulary over ultra-common A1/A2."""
        return {
            "A1": 0.18,
            "A2": 0.42,
            "B1": 1.0,
            "B2": 1.35,
            "C1": 1.45,
            "C2": 1.15,
        }.get(cefr, 1.0)

    def make_cloze(self, sentence: str, target_words: list[str]) -> tuple[str, str]:
        """Replace first whole-word match from target_words with blank `_____`."""
        for candidate in target_words:
            clean = candidate.strip()
            if not clean:
                continue
            pattern = re.compile(rf"(?<!\w)({re.escape(clean)})(?!\w)", re.IGNORECASE)
            match = pattern.search(sentence)
            if match:
                answer = match.group(1)
                cloze = sentence[: match.start()] + "_____" + sentence[match.end() :]
                return cloze, answer
        fallback = target_words[0] if target_words else ""
        return f"{sentence} (_____)", fallback
