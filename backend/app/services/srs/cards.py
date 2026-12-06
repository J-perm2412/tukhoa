from datetime import datetime, timezone
import json
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db.models import DocumentSentence, SrsCard, VocabItem, VocabOccurrence
from app.services.nlp.registry import get_adapter
from app.services.srs.scheduler import create_initial_card_state


def _pick_occurrence_for_vocab(
    db: Session, vocab_id: int, document_id: int | None = None
) -> tuple[VocabOccurrence | None, DocumentSentence | None]:
    stmt = select(VocabOccurrence).where(VocabOccurrence.vocab_id == vocab_id)
    if document_id is not None:
        stmt = stmt.where(VocabOccurrence.document_id == document_id)
    stmt = stmt.order_by(VocabOccurrence.priority_score.desc(), VocabOccurrence.id.desc())
    occ = db.scalars(stmt).first()
    if occ is None and document_id is not None:
        occ = db.scalars(
            select(VocabOccurrence)
            .where(VocabOccurrence.vocab_id == vocab_id)
            .order_by(VocabOccurrence.priority_score.desc(), VocabOccurrence.id.desc())
        ).first()
    if occ is None:
        return None, None
    sent = db.get(DocumentSentence, occ.sentence_id)
    return occ, sent


def ensure_srs_cards_for_vocab(
    db: Session,
    vocab: VocabItem,
    document_id: int | None = None,
) -> int:
    """Create missing flashcard and cloze SRS cards for a vocab item. Returns count created."""
    existing_types = set(
        db.scalars(select(SrsCard.card_type).where(SrsCard.vocab_id == vocab.id)).all()
    )
    occ, sent = _pick_occurrence_for_vocab(db, vocab.id, document_id=document_id)
    sentence_text = sent.text if sent else ""
    surface_form = occ.surface_form if occ else vocab.display_form
    meaning_vi = (occ.contextual_meaning_vi if occ and occ.contextual_meaning_vi else vocab.meaning_vi) or ""

    now = datetime.now(timezone.utc)
    created = 0

    if "flashcard" not in existing_types:
        fsrs_state = create_initial_card_state(now=now)
        prompt = {
            "word": vocab.display_form,
            "surface_form": surface_form,
            "context_sentence": sentence_text,
        }
        answer = {
            "word": vocab.display_form,
            "meaning_vi": meaning_vi,
            "meaning_en": vocab.meaning_en or "",
            "ipa": vocab.ipa or "",
            "pos": vocab.pos or "",
            "completed_sentence": sentence_text,
        }
        db.add(
            SrsCard(
                vocab_id=vocab.id,
                source_sentence_id=sent.id if sent else None,
                card_type="flashcard",
                prompt_json=json.dumps(prompt, ensure_ascii=False),
                answer_json=json.dumps(answer, ensure_ascii=False),
                fsrs_card_json=json.dumps(fsrs_state),
                due_at=now,
                state="New",
                reps=0,
                lapses=0,
            )
        )
        created += 1

    if "cloze" not in existing_types and sentence_text:
        adapter = get_adapter(vocab.language, allow_disabled=True)
        cloze_sentence, blank_answer = adapter.make_cloze(
            sentence_text,
            [surface_form, vocab.display_form, vocab.lemma],
        )
        fsrs_state = create_initial_card_state(now=now)
        prompt = {
            "cloze_sentence": cloze_sentence,
            "hint_vi": meaning_vi,
            "surface_form": blank_answer,
            "context_sentence": sentence_text,
        }
        answer = {
            "word": blank_answer,
            "completed_sentence": sentence_text,
            "meaning_vi": meaning_vi,
            "meaning_en": vocab.meaning_en or "",
            "ipa": vocab.ipa or "",
            "pos": vocab.pos or "",
        }
        db.add(
            SrsCard(
                vocab_id=vocab.id,
                source_sentence_id=sent.id if sent else None,
                card_type="cloze",
                prompt_json=json.dumps(prompt, ensure_ascii=False),
                answer_json=json.dumps(answer, ensure_ascii=False),
                fsrs_card_json=json.dumps(fsrs_state),
                due_at=now,
                state="New",
                reps=0,
                lapses=0,
            )
        )
        created += 1

    return created


def refresh_card_content_for_vocab(db: Session, vocab: VocabItem) -> None:
    """Sync updated meaning/IPA/POS into existing SRS cards for this vocab item."""
    cards = db.scalars(select(SrsCard).where(SrsCard.vocab_id == vocab.id)).all()
    if not cards:
        return

    occ, _ = _pick_occurrence_for_vocab(db, vocab.id)
    meaning_vi = (occ.contextual_meaning_vi if occ and occ.contextual_meaning_vi else vocab.meaning_vi) or ""

    for card in cards:
        try:
            prompt = json.loads(card.prompt_json)
            answer = json.loads(card.answer_json)
        except json.JSONDecodeError:
            continue
        if card.card_type == "cloze":
            prompt["hint_vi"] = meaning_vi
        answer["meaning_vi"] = meaning_vi
        answer["meaning_en"] = vocab.meaning_en or ""
        answer["ipa"] = vocab.ipa or ""
        answer["pos"] = vocab.pos or ""
        card.prompt_json = json.dumps(prompt, ensure_ascii=False)
        card.answer_json = json.dumps(answer, ensure_ascii=False)
