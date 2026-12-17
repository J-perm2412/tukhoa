import re
import simplemma
from wordfreq import zipf_frequency

from app.services.nlp.base import LanguageAdapter


_EN_ABBREV_RE = re.compile(
    r"\b(?:Mr|Mrs|Ms|Dr|Prof|Sr|Jr|St|vs|etc|e\.g|i\.e|U\.S|U\.K)\.",
    re.IGNORECASE,
)
_EN_SENTENCE_SPLIT_RE = re.compile(r"(?<=[.!?])\s+(?=[\"'(\[]?[A-Z0-9])")
_EN_TOKEN_RE = re.compile(
    r"(?<![A-Za-z])(?<![A-Za-z]['’])[A-Za-z]{3,}(?:-[A-Za-z]{2,})?(?![A-Za-z])(?!['’][A-Za-z])"
)

_EN_STOPWORDS = {
    "the", "and", "for", "that", "this", "with", "you", "not", "are", "from",
    "your", "all", "have", "new", "more", "was", "will", "home", "can", "about",
    "page", "has", "search", "free", "but", "our", "one", "other", "do", "no",
    "information", "time", "they", "site", "he", "up", "may", "what", "which",
    "their", "out", "use", "any", "there", "see", "only", "his", "when", "here",
    "who", "also", "now", "get", "like", "been", "would", "were", "she", "her",
    "him", "them", "these", "those", "could", "should", "into", "than", "then",
    "its", "it's", "just", "over", "such", "make", "how", "many", "some", "very",
    "much", "most", "even", "way", "well", "because", "where", "after", "before",
    "between", "through", "during", "while", "being", "having", "doing", "did",
    "does", "had", "got", "said", "say", "says", "went", "come", "came", "take",
    "took", "give", "gave", "know", "knew", "think", "thought", "want", "need",
    "still", "another", "each", "every", "both", "few", "same", "own", "too",
    "really", "actually", "however", "therefore", "although", "though", "since",
    "until", "unless", "whether", "against", "among", "within", "without",
    "around", "under", "above", "below", "first", "second", "last", "next",
    "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten",
    "per", "via", "etc", "yes", "non", "off", "yet", "nor", "either", "neither",
}


class EnglishAdapter(LanguageAdapter):
    code = "en"
    name = "Tiếng Anh (English)"
    enabled = True
    tts_voice = "en-US-AriaNeural"
    note = "Sẵn sàng đầy đủ"

    @property
    def stopwords(self) -> set[str]:
        return _EN_STOPWORDS

    def split_sentences(self, text: str) -> list[str]:
        normalized = re.sub(r"\s+", " ", text).strip()
        if not normalized:
            return []

        # Protect common abbreviations from premature sentence splitting
        placeholders: dict[str, str] = {}

        def _protect(match: re.Match[str]) -> str:
            token = f"__ABBR_{len(placeholders)}__"
            placeholders[token] = match.group(0)
            return token

        protected = _EN_ABBREV_RE.sub(_protect, normalized)
        raw_parts = _EN_SENTENCE_SPLIT_RE.split(protected)
        sentences: list[str] = []
        for part in raw_parts:
            restored = part
            for key, val in placeholders.items():
                restored = restored.replace(key, val)
            restored = restored.strip()
            if len(restored) >= 8:
                sentences.append(restored)
        return sentences

    def tokenize(self, sentence: str) -> list[str]:
        return _EN_TOKEN_RE.findall(sentence)

    def lemmatize(self, token: str) -> str:
        lower = token.lower()
        lemma = simplemma.lemmatize(lower, lang="en")
        return lemma.lower().strip()

    def zipf_frequency(self, lemma: str) -> float:
        return float(zipf_frequency(lemma, "en"))
