from datetime import datetime, timedelta, timezone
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
from app.db.models import ReviewLog, SrsCard, UserVocabState, VocabItem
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


def test_nlp_adapters_english_and_russian():
    en = get_adapter("en")
    assert en.enabled is True
    assert en.lemmatize("repositories") == "repository"
    assert en.zipf_to_cefr(en.zipf_frequency("the")) == "A1"
    cloze, ans = en.make_cloze("Dr. Smith scrutinized the intricate manuscript.", ["scrutinized"])
    assert "_____" in cloze
    assert ans == "scrutinized"

    # Russian adapter is enabled in Phase 2
    ru = get_adapter("ru")
    assert ru.enabled is True
    assert ru.note == "Sẵn sàng (Tiếng Nga)"
    tokens = ru.tokenize("Современная лингвистика изучает сложные контексты и расчёты.")
    assert len(tokens) >= 5
    assert ru.lemmatize("контексты") == "контекст"
    assert ru.lemmatize("ёлка") == "елка"
    assert ru.lemmatize("чёрный") == "черный"

    ru_cloze, ru_ans = ru.make_cloze("В лесу живёт маленький ёжик.", ["ежик"])
    assert ru_cloze == "В лесу живёт маленький _____."
    assert ru_ans == "ёжик"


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


def test_upload_exceeds_20mb_rejected(client: TestClient):
    oversized = b"a" * (20 * 1024 * 1024 + 1)
    res = client.post(
        "/api/documents/upload",
        data={"language": "en", "title": "Too Big"},
        files={"file": ("big.txt", oversized, "text/plain")},
    )
    assert res.status_code == 413
    assert "20MB" in res.json()["detail"]


def test_patch_vocab_syncs_srs_cards(client: TestClient):
    doc = client.post(
        "/api/documents/text",
        json={
            "title": "Edit Test",
            "text": "Consistent repetition mitigates cognitive overload during complex study.",
            "language": "en",
        },
    ).json()
    detail = client.get(f"/api/documents/{doc['id']}").json()
    target = detail["vocab"][0]
    vocab_id = target["vocab_id"]

    # Enrich via fallback first so contextual_meaning_vi is populated, then add to SRS
    client.post("/api/vocab/enrich", json={"vocab_ids": [vocab_id], "document_id": doc["id"]})
    client.post(
        "/api/vocab/triage",
        json={"vocab_ids": [vocab_id], "status": "learning", "document_id": doc["id"]},
    )

    patch_res = client.patch(
        f"/api/vocab/{vocab_id}",
        json={
            "meaning_vi": "giảm nhẹ, làm dịu",
            "meaning_en": "make less severe",
            "ipa": "/ˈmɪtɪɡeɪt/",
            "pos": "verb",
            "usage_note": "Dùng trong văn phong học thuật.",
            "collocations": ["mitigate risk", "mitigate overload", "mitigate risk", " "],
        },
    )
    assert patch_res.status_code == 200
    body = patch_res.json()
    assert body["meaning_vi"] == "giảm nhẹ, làm dịu"
    assert body["meaning_en"] == "make less severe"
    assert body["ipa"] == "/ˈmɪtɪɡeɪt/"
    assert body["pos"] == "verb"
    assert body["usage_note"] == "Dùng trong văn phong học thuật."
    assert body["collocations"] == ["mitigate risk", "mitigate overload"]

    due = client.get("/api/srs/due").json()
    cards = [c for c in due["cards"] if c["vocab_id"] == vocab_id]
    assert len(cards) == 2
    for card in cards:
        assert card["meaning_vi"] == "giảm nhẹ, làm dịu"
        assert card["ipa"] == "/ˈmɪtɪɡeɪt/"
        assert card["pos"] == "verb"
        assert card["answer"]["meaning_vi"] == "giảm nhẹ, làm dịu"
        assert card["answer"]["meaning_en"] == "make less severe"
        assert card["answer"]["ipa"] == "/ˈmɪtɪɡeɪt/"
        assert card["answer"]["pos"] == "verb"
        if card["card_type"] == "cloze":
            assert card["prompt"]["hint_vi"] == "giảm nhẹ, làm dịu"

    missing = client.patch("/api/vocab/999999", json={"meaning_vi": "test"})
    assert missing.status_code == 404


def test_contextual_quiz_endpoint(client: TestClient):
    empty_quiz = client.get("/api/srs/quiz?limit=10&document_id=").json()
    assert empty_quiz == {"total": 0, "questions": []}

    doc = client.post(
        "/api/documents/text",
        json={
            "title": "Quiz Doc",
            "text": (
                "Pragmatic engineers scrutinize ambiguous specifications before coding. "
                "Resilient systems mitigate inevitable failures through coherent architecture."
            ),
            "language": "en",
        },
    ).json()

    # Document-scoped quiz works even before triaging words to learning
    doc_quiz_res = client.get(f"/api/srs/quiz?limit=5&document_id={doc['id']}")
    assert doc_quiz_res.status_code == 200
    doc_quiz = doc_quiz_res.json()
    assert 1 <= doc_quiz["total"] <= 5
    for q in doc_quiz["questions"]:
        assert "_____" in q["prompt_sentence"]
        assert len(q["options"]) == 4
        assert q["correct_answer"] in q["options"]
        assert len({opt.lower() for opt in q["options"]}) == 4

    # Triage 2 words to learning and query default learning quiz
    detail = client.get(f"/api/documents/{doc['id']}").json()
    learning_ids = [item["vocab_id"] for item in detail["vocab"][:2]]
    client.post(
        "/api/vocab/triage",
        json={"vocab_ids": learning_ids, "status": "learning", "document_id": doc["id"]},
    )
    learning_quiz = client.get("/api/srs/quiz?limit=10&document_id=").json()
    assert learning_quiz["total"] == 2
    assert {q["vocab_id"] for q in learning_quiz["questions"]} == set(learning_ids)


def test_srs_streak_calculation(tmp_path: Path):
    db_path = tmp_path / "streak_test.db"
    engine = create_engine(
        f"sqlite:///{db_path.as_posix()}",
        connect_args={"check_same_thread": False},
        future=True,
    )
    SessionLocal = sessionmaker(
        bind=engine, autoflush=False, autocommit=False, expire_on_commit=False
    )
    Base.metadata.create_all(bind=engine)
    app = create_app()

    def override_get_db():
        db = SessionLocal()
        try:
            yield db
        finally:
            db.close()

    app.dependency_overrides[get_db] = override_get_db

    now_utc = datetime.now(timezone.utc).replace(hour=12, minute=0, second=0, microsecond=0)
    with SessionLocal() as db:
        vocab = VocabItem(
            language="en",
            lemma="resilient",
            display_form="resilient",
            cefr_level="B2",
            zipf_score=3.8,
        )
        db.add(vocab)
        db.flush()
        db.add(UserVocabState(vocab_id=vocab.id, status="learning"))
        card = SrsCard(
            vocab_id=vocab.id,
            card_type="flashcard",
            prompt_json="{}",
            answer_json="{}",
            fsrs_card_json="{}",
            due_at=now_utc,
            state="Review",
            reps=5,
            lapses=0,
        )
        db.add(card)
        db.flush()

        # Historical 3-day streak (days -6, -5, -4) and current 2-day streak (yesterday, today)
        for offset in (6, 5, 4, 1, 0):
            db.add(
                ReviewLog(
                    card_id=card.id,
                    rating=3,
                    response_ms=1000,
                    fsrs_log_json="{}",
                    reviewed_at=now_utc - timedelta(days=offset),
                )
            )
        db.commit()

    with TestClient(app) as c:
        stats = c.get("/api/srs/stats").json()
        assert stats["current_streak_days"] == 2
        assert stats["longest_streak_days"] == 3

        # Break current streak by removing today & yesterday logs, leaving only old streak
        with SessionLocal() as db:
            db.query(ReviewLog).filter(
                ReviewLog.reviewed_at >= now_utc - timedelta(days=1)
            ).delete()
            db.commit()

        stats_broken = c.get("/api/srs/stats").json()
        assert stats_broken["current_streak_days"] == 0
        assert stats_broken["longest_streak_days"] == 3

    Base.metadata.drop_all(bind=engine)
    engine.dispose()


def test_russian_enabled_ingestion_and_cloze(client: TestClient):
    settings = client.get("/api/settings").json()
    ru_lang = next(lang for lang in settings["languages"] if lang["code"] == "ru")
    assert ru_lang["enabled"] is True
    assert "Tiếng Nga" in ru_lang["note"]

    ru_doc = client.post(
        "/api/documents/text",
        json={
            "title": "Russian Science",
            "text": (
                "Современная лингвистика изучает сложные контексты. "
                "Маленький ёжик быстро находит правильные расчёты."
            ),
            "language": "ru",
        },
    )
    assert ru_doc.status_code == 200
    doc_data = ru_doc.json()
    assert doc_data["language"] == "ru"
    assert doc_data["vocab_total"] >= 4

    detail = client.get(f"/api/documents/{doc_data['id']}").json()
    lemmas = {v["lemma"] for v in detail["vocab"]}
    assert "ежик" in lemmas or "лингвистика" in lemmas

    target_ids = [v["vocab_id"] for v in detail["vocab"][:2]]
    triage = client.post(
        "/api/vocab/triage",
        json={"vocab_ids": target_ids, "status": "learning", "document_id": doc_data["id"]},
    ).json()
    assert triage["cards_created"] == 4

    due = client.get("/api/srs/due").json()
    cloze_cards = [c for c in due["cards"] if c["language"] == "ru" and c["card_type"] == "cloze"]
    assert len(cloze_cards) == 2
    assert all("_____" in c["prompt"]["cloze_sentence"] for c in cloze_cards)

    # Quiz with fewer than 4 DB words or full DB words still produces 4 valid Russian options
    quiz = client.get(f"/api/srs/quiz?limit=5&document_id={doc_data['id']}").json()
    assert quiz["total"] >= 2
    for q in quiz["questions"]:
        assert q["language"] == "ru"
        assert len(q["options"]) == 4
        assert q["correct_answer"] in q["options"]
