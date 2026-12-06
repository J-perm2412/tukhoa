from dataclasses import dataclass, field
import json
import re
import httpx


@dataclass
class EnrichInput:
    vocab_id: int
    lemma: str
    surface_form: str
    language: str
    cefr_level: str
    context_sentence: str


@dataclass
class EnrichResult:
    vocab_id: int
    pos: str = ""
    ipa: str = ""
    meaning_vi: str = ""
    meaning_en: str = ""
    contextual_meaning_vi: str = ""
    usage_note: str = ""
    collocations: list[str] = field(default_factory=list)
    grammar_meta: dict = field(default_factory=dict)


def _build_batch_prompt(items: list[EnrichInput]) -> str:
    payload = [
        {
            "vocab_id": item.vocab_id,
            "lemma": item.lemma,
            "surface_form": item.surface_form,
            "language": item.language,
            "context_sentence": item.context_sentence,
        }
        for item in items
    ]
    return (
        "You are a bilingual foreign-language tutor for Vietnamese learners.\n"
        "For each item in the JSON array below, analyze the word IN ITS CONTEXT SENTENCE and return a JSON object "
        'with a single top-level key `"items"` containing an array of objects with exact fields:\n'
        "- vocab_id (integer, matching input)\n"
        "- pos (short part of speech, e.g. noun, verb, adj, adv, phr)\n"
        "- ipa (IPA pronunciation string, e.g. /ˈkɒntekst/)\n"
        "- meaning_vi (concise primary Vietnamese meaning)\n"
        "- meaning_en (concise definition in target language)\n"
        "- contextual_meaning_vi (exact Vietnamese meaning inside context_sentence)\n"
        "- usage_note (1 short Vietnamese tip about nuance, register, or grammar)\n"
        "- collocations (array of 2-3 useful collocations/phrases using this word)\n"
        "- grammar_meta (object; empty {} for English, or gender/aspect/stress for Russian)\n\n"
        f"Input items:\n{json.dumps(payload, ensure_ascii=False)}"
    )


def _extract_json_object(raw: str) -> dict:
    text = raw.strip()
    if text.startswith("```"):
        text = re.sub(r"^```(?:json)?\s*", "", text)
        text = re.sub(r"\s*```$", "", text)
    return json.loads(text)


def _parse_results(data: dict, inputs: list[EnrichInput]) -> list[EnrichResult]:
    raw_items = data.get("items")
    if not isinstance(raw_items, list):
        raise ValueError("LLM không trả về mảng `items` hợp lệ.")

    by_id = {item.vocab_id: item for item in inputs}
    results: list[EnrichResult] = []
    for entry in raw_items:
        if not isinstance(entry, dict):
            continue
        vid = entry.get("vocab_id")
        if vid not in by_id:
            continue
        collocs = entry.get("collocations")
        if not isinstance(collocs, list):
            collocs = []
        gmeta = entry.get("grammar_meta")
        if not isinstance(gmeta, dict):
            gmeta = {}
        results.append(
            EnrichResult(
                vocab_id=int(vid),
                pos=str(entry.get("pos") or "").strip(),
                ipa=str(entry.get("ipa") or "").strip(),
                meaning_vi=str(entry.get("meaning_vi") or "").strip(),
                meaning_en=str(entry.get("meaning_en") or "").strip(),
                contextual_meaning_vi=str(
                    entry.get("contextual_meaning_vi") or entry.get("meaning_vi") or ""
                ).strip(),
                usage_note=str(entry.get("usage_note") or "").strip(),
                collocations=[str(c).strip() for c in collocs if str(c).strip()][:5],
                grammar_meta=gmeta,
            )
        )
    return results


class FallbackProvider:
    """Deterministic offline enrichment when no LLM API key is configured."""

    name = "fallback"

    async def enrich_batch(self, items: list[EnrichInput]) -> list[EnrichResult]:
        results: list[EnrichResult] = []
        for item in items:
            results.append(
                EnrichResult(
                    vocab_id=item.vocab_id,
                    pos="vocab",
                    ipa="",
                    meaning_vi=f"[Chế độ offline] Từ mức {item.cefr_level} — hãy nhập Gemini/OpenAI API key trong Cài đặt để dịch ngữ cảnh tự động.",
                    meaning_en=f"Lemma: {item.lemma} (in context: {item.surface_form})",
                    contextual_meaning_vi=f"Gặp trong câu: \"{item.context_sentence[:140]}\"",
                    usage_note="Bạn vẫn có thể học Flashcard & Cloze từ câu gốc ngay khi chưa dùng AI.",
                    collocations=[],
                    grammar_meta={},
                )
            )
        return results


class GeminiProvider:
    name = "gemini"

    def __init__(self, api_key: str, model: str = "gemini-3.5-flash-lite"):
        self.api_key = api_key
        self.model = model or "gemini-3.5-flash-lite"

    async def enrich_batch(self, items: list[EnrichInput]) -> list[EnrichResult]:
        url = (
            f"https://generativelanguage.googleapis.com/v1beta/models/"
            f"{self.model}:generateContent"
        )
        headers = {
            "x-goog-api-key": self.api_key,
            "Content-Type": "application/json",
        }
        payload = {
            "contents": [{"parts": [{"text": _build_batch_prompt(items)}]}],
            "generationConfig": {
                "responseMimeType": "application/json",
            },
        }
        async with httpx.AsyncClient(timeout=60.0) as client:
            resp = await client.post(url, headers=headers, json=payload)
            resp.raise_for_status()
            body = resp.json()

        candidates = body.get("candidates") or []
        if not candidates:
            raise ValueError("Gemini không trả về nội dung.")
        parts = candidates[0].get("content", {}).get("parts") or []
        text = "".join(str(p.get("text", "")) for p in parts)
        parsed = _extract_json_object(text)
        return _parse_results(parsed, items)


class OpenAIProvider:
    name = "openai"

    def __init__(
        self,
        api_key: str,
        model: str = "gpt-4o-mini",
        base_url: str = "https://api.openai.com/v1",
    ):
        self.api_key = api_key
        self.model = model or "gpt-4o-mini"
        self.base_url = (base_url or "https://api.openai.com/v1").rstrip("/")

    async def enrich_batch(self, items: list[EnrichInput]) -> list[EnrichResult]:
        url = f"{self.base_url}/chat/completions"
        headers = {
            "Authorization": f"Bearer {self.api_key or 'ollama'}",
            "Content-Type": "application/json",
        }
        payload = {
            "model": self.model,
            "temperature": 0.2,
            "response_format": {"type": "json_object"},
            "messages": [
                {"role": "system", "content": "Return valid JSON only."},
                {"role": "user", "content": _build_batch_prompt(items)},
            ],
        }
        async with httpx.AsyncClient(timeout=60.0) as client:
            resp = await client.post(url, headers=headers, json=payload)
            resp.raise_for_status()
            body = resp.json()

        choices = body.get("choices") or []
        if not choices:
            raise ValueError("OpenAI-compatible endpoint không trả về lựa chọn nào.")
        text = choices[0]["message"]["content"]
        parsed = _extract_json_object(text)
        return _parse_results(parsed, items)


async def enrich_items_in_batches(
    provider: FallbackProvider | GeminiProvider | OpenAIProvider,
    items: list[EnrichInput],
    batch_size: int = 15,
) -> list[EnrichResult]:
    all_results: list[EnrichResult] = []
    for idx in range(0, len(items), batch_size):
        chunk = items[idx : idx + batch_size]
        batch_out = await provider.enrich_batch(chunk)
        all_results.extend(batch_out)
    return all_results
