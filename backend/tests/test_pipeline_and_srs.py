from io import BytesIO
import asyncio
import json
from pathlib import Path
from unittest.mock import AsyncMock, patch

import pymupdf
from docx import Document as DocxDocument
from fastapi.testclient import TestClient
import pytest
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from app.db.database import Base, get_db
from app.main import create_app
from app.services.llm.provider import (
    EnrichInput,
    GeminiProvider,
    OpenAIProvider,
)
from app.services.nlp.registry import get_adapter
from app.services.parsers.extract_text import parse_document


@pytest.fixture()
def client(tmp_path: Path):
    db_path = tmp_path / "test_tukhoa.db"
    engine = create_engine(
        f"sqlite:///{db_path.as_posix()}",
        connect_args={"check_same_thread": False},
        future=True,
    )
    TestingSessionLocal = sessionmaker(
        bind=engine, autoflush=False, autocommit=False, expire_on_commit=False
    )
    Base.metadata.create_all(bind=engine)

    app = create_app()

    def override_get_db():
        db = TestingSessionLocal()
        try:
            yield db
        finally:
            db.close()

    app.dependency_overrides[get_db] = override_get_db
    with TestClient(app) as c:
        yield c
    Base.metadata.drop_all(bind=engine)
    engine.dispose()


def test_parsers_txt_srt_docx_pdf():
    # TXT
    parsed_txt = parse_document("sample.txt", b"Resilient learners adapt quickly to unfamiliar contexts.")
    assert parsed_txt.source_type == "txt"
    assert "Resilient learners" in parsed_txt.pages[0].text

    # SRT
    srt_bytes = (
        "1\n00:00:01,000 --> 00:00:04,000\n<i>Procrastination</i> undermines steady progress.\n\n"
    ).encode("utf-8")
    parsed_srt = parse_document("video.srt", srt_bytes)
    assert parsed_srt.source_type == "srt"
    assert "Procrastination undermines steady progress." == parsed_srt.pages[0].text

    # DOCX
    docx_buf = BytesIO()
    d = DocxDocument()
    d.add_paragraph("Ubiquitous smartphones reshape modern attention spans.")
    d.save(docx_buf)
    parsed_docx = parse_document("notes.docx", docx_buf.getvalue())
    assert parsed_docx.source_type == "docx"
    assert "Ubiquitous smartphones" in parsed_docx.pages[0].text

    # PDF
    pdf_doc = pymupdf.open()
    page = pdf_doc.new_page()
    page.insert_text((72, 72), "Ephemeral moments deserve deliberate reflection.")
    pdf_bytes = pdf_doc.tobytes()
    pdf_doc.close()
    parsed_pdf = parse_document("article.pdf", pdf_bytes)
    assert parsed_pdf.source_type == "pdf"
    assert "Ephemeral moments" in parsed_pdf.pages[0].text


def test_nlp_adapters_english_and_russian_scaffold():
    en = get_adapter("en")
    assert en.enabled is True
    assert en.lemmatize("repositories") == "repository"
    assert en.zipf_to_cefr(en.zipf_frequency("the")) == "A1"
    cloze, ans = en.make_cloze("Dr. Smith scrutinized the intricate manuscript.", ["scrutinized"])
    assert "_____" in cloze
    assert ans == "scrutinized"

    # Russian scaffold works when explicitly allowed
    with pytest.raises(ValueError):
        get_adapter("ru")
    ru = get_adapter("ru", allow_disabled=True)
    assert ru.enabled is False
    tokens = ru.tokenize("Современная лингвистика изучает сложные контексты.")
    assert len(tokens) >= 4
    assert ru.lemmatize("контексты") == "контекст"


def test_end_to_end_document_vocab_triage_and_fsrs(client: TestClient):
    health = client.get("/api/health")
    assert health.status_code == 200
    assert health.json()["status"] == "ok"

    # 1. Create document from text
    sample_text = (
        "Deliberate practice transforms ephemeral curiosity into durable expertise. "
        "When learners encounter unfamiliar terminology, contextual cues accelerate retention. "
        "Consistent repetition mitigates cognitive overload over long periods."
    )
    res_doc = client.post(
        "/api/documents/text",
        json={"title": "Learning Science", "text": sample_text, "language": "en"},
    )
    assert res_doc.status_code == 200
    doc_data = res_doc.json()
    doc_id = doc_data["id"]
    assert doc_data["vocab_total"] >= 8

    # 2. Fetch document detail and pick a vocab word
    detail = client.get(f"/api/documents/{doc_id}").json()
    vocab_rows = detail["vocab"]
    assert len(vocab_rows) >= 5
    target_ids = [v["vocab_id"] for v in vocab_rows[:2]]
    known_id = vocab_rows[2]["vocab_id"]

    # 3. Enrich via offline fallback
    enrich_res = client.post(
        "/api/vocab/enrich",
        json={"vocab_ids": target_ids, "document_id": doc_id},
    )
    assert enrich_res.status_code == 200
    assert enrich_res.json()["provider_used"] == "fallback"
    assert enrich_res.json()["enriched_count"] == 2

    # 4. Triage: learning creates flashcard + cloze, known persists across new docs
    triage_learning = client.post(
        "/api/vocab/triage",
        json={"vocab_ids": target_ids, "status": "learning", "document_id": doc_id},
    )
    assert triage_learning.status_code == 200
    assert triage_learning.json()["cards_created"] == 4

    triage_known = client.post(
        "/api/vocab/triage",
        json={"vocab_ids": [known_id], "status": "known", "document_id": doc_id},
    )
    assert triage_known.status_code == 200

    # Re-ingesting a second doc with the known word preserves its known status
    known_lemma = vocab_rows[2]["lemma"]
    doc2 = client.post(
        "/api/documents/text",
        json={
            "title": "Followup",
            "text": f"The concept of {known_lemma} appears again in this sentence.",
            "language": "en",
        },
    ).json()
    doc2_known = client.get(f"/api/documents/{doc2['id']}?status=known").json()
    assert any(item["vocab_id"] == known_id for item in doc2_known["vocab"])

    # 5. SRS due queue & review progression
    due = client.get("/api/srs/due").json()
    assert due["due_total"] == 4
    first_card = due["cards"][0]
    assert set(first_card["interval_previews"].keys()) == {"1", "2", "3", "4"}

    review_res = client.post(
        "/api/srs/review",
        json={"card_id": first_card["card_id"], "rating": 3, "response_ms": 1450},
    )
    assert review_res.status_code == 200
    rev_body = review_res.json()
    assert rev_body["reps"] == 1

    # 6. Stats & CSV export
    stats = client.get("/api/srs/stats").json()
    assert stats["reviewed_today"] == 1
    assert stats["vocab_learning"] == 2
    assert stats["vocab_known"] == 1

    csv_res = client.get("/api/export/csv?status=learning")
    assert csv_res.status_code == 200
    assert "Lemma,Display,POS,IPA,CEFR" in csv_res.text


def test_mocked_gemini_and_openai_providers():
    inputs = [
        EnrichInput(
            vocab_id=42,
            lemma="mitigate",
            surface_form="mitigates",
            language="en",
            cefr_level="C1",
            context_sentence="Consistent repetition mitigates cognitive overload.",
        )
    ]
    sample_json = json.dumps(
        {
            "items": [
                {
                    "vocab_id": 42,
                    "pos": "verb",
                    "ipa": "/ˈmɪtɪɡeɪt/",
                    "meaning_vi": "giảm nhẹ, làm dịu bớt",
                    "meaning_en": "make less severe or painful",
                    "contextual_meaning_vi": "giảm thiểu (tình trạng quá tải)",
                    "usage_note": "Thường dùng trong văn phong học thuật.",
                    "collocations": ["mitigate risk", "mitigate overload"],
                    "grammar_meta": {},
                }
            ]
        }
    )

    class _MockResp:
        def __init__(self, payload):
            self._payload = payload

        def raise_for_status(self):
            return None

        def json(self):
            return self._payload

    async def _run():
        gemini = GeminiProvider(api_key="fake-key")
        assert gemini.model == "gemini-3.5-flash-lite"
        mock_post = AsyncMock(return_value=_MockResp({
            "candidates": [{"content": {"parts": [{"text": sample_json}]}}]
        }))
        with patch("httpx.AsyncClient.post", new=mock_post):
            g_out = await gemini.enrich_batch(inputs)
            assert len(g_out) == 1
            assert g_out[0].pos == "verb"
            assert g_out[0].collocations == ["mitigate risk", "mitigate overload"]

            call_kwargs = mock_post.call_args.kwargs
            assert call_kwargs["headers"]["x-goog-api-key"] == "fake-key"
            gen_cfg = call_kwargs["json"]["generationConfig"]
            assert gen_cfg["responseMimeType"] == "application/json"
            assert "temperature" not in gen_cfg

        openai = OpenAIProvider(api_key="fake-key")
        with patch("httpx.AsyncClient.post", new=AsyncMock(return_value=_MockResp({
            "choices": [{"message": {"content": sample_json}}]
        }))):
            o_out = await openai.enrich_batch(inputs)
            assert len(o_out) == 1
            assert o_out[0].meaning_vi == "giảm nhẹ, làm dịu bớt"

    asyncio.run(_run())
