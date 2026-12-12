import json
from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import FileResponse
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.db.database import get_db
from app.db.models import (
    Document,
    DocumentSentence,
    UserVocabState,
    VocabItem,
    VocabOccurrence,
)
from app.schemas.vocab import (
    VocabBankItem,
    VocabEnrichRequest,
    VocabEnrichResponse,
    VocabTriageRequest,
    VocabTriageResponse,
    VocabUpdateRequest,
)
from app.services.llm.provider import EnrichInput, enrich_items_in_batches
from app.services.settings_service import build_llm_provider, get_effective_settings
from app.services.srs.cards import ensure_srs_cards_for_vocab, refresh_card_content_for_vocab
from app.services.tts.audio import ensure_vocab_audio

router = APIRouter(prefix="/api", tags=["vocab"])


def _to_bank_item(db: Session, vocab: VocabItem, status: str) -> VocabBankItem:
    occ_row = db.execute(
        select(VocabOccurrence, DocumentSentence, Document)
        .join(DocumentSentence, VocabOccurrence.sentence_id == DocumentSentence.id)
        .join(Document, VocabOccurrence.document_id == Document.id)
        .where(VocabOccurrence.vocab_id == vocab.id)
        .order_by(VocabOccurrence.priority_score.desc(), VocabOccurrence.id.desc())
    ).first()

    try:
        collocs = json.loads(vocab.collocations_json)
        if not isinstance(collocs, list):
            collocs = []
    except json.JSONDecodeError:
        collocs = []

    try:
        gmeta = json.loads(vocab.grammar_meta_json)
        if not isinstance(gmeta, dict):
            gmeta = {}
    except json.JSONDecodeError:
        gmeta = {}

    return VocabBankItem(
        vocab_id=vocab.id,
        language=vocab.language,
        lemma=vocab.lemma,
        display_form=vocab.display_form,
        pos=vocab.pos,
        cefr_level=vocab.cefr_level,
        zipf_score=vocab.zipf_score,
        ipa=vocab.ipa,
        meaning_vi=vocab.meaning_vi,
        meaning_en=vocab.meaning_en,
        usage_note=vocab.usage_note,
        collocations=collocs,
        grammar_meta=gmeta,
        enriched_by=vocab.enriched_by,
        status=status,
        example_sentence=occ_row[1].text if occ_row else None,
        document_title=occ_row[2].title if occ_row else None,
        updated_at=vocab.updated_at,
    )


@router.post("/vocab/enrich", response_model=VocabEnrichResponse)
async def enrich_vocab(payload: VocabEnrichRequest, db: Session = Depends(get_db)):
    eff = get_effective_settings(db)
    provider, warning = build_llm_provider(eff)

    vocabs = db.scalars(select(VocabItem).where(VocabItem.id.in_(payload.vocab_ids))).all()
    if not vocabs:
        raise HTTPException(status_code=404, detail="Không tìm thấy từ vựng cần làm giàu.")

    inputs: list[EnrichInput] = []
    occ_map: dict[int, VocabOccurrence] = {}
    for vocab in vocabs:
        stmt = select(VocabOccurrence).where(VocabOccurrence.vocab_id == vocab.id)
        if payload.document_id is not None:
            stmt = stmt.where(VocabOccurrence.document_id == payload.document_id)
        occ = db.scalars(stmt.order_by(VocabOccurrence.priority_score.desc())).first()
        if occ is None and payload.document_id is not None:
            occ = db.scalars(
                select(VocabOccurrence)
                .where(VocabOccurrence.vocab_id == vocab.id)
                .order_by(VocabOccurrence.priority_score.desc())
            ).first()
        sent_text = ""
        surface = vocab.display_form
        if occ is not None:
            occ_map[vocab.id] = occ
            surface = occ.surface_form
            sent = db.get(DocumentSentence, occ.sentence_id)
            if sent is not None:
                sent_text = sent.text

        inputs.append(
            EnrichInput(
                vocab_id=vocab.id,
                lemma=vocab.lemma,
                surface_form=surface,
                language=vocab.language,
                cefr_level=vocab.cefr_level,
                context_sentence=sent_text,
            )
        )

    try:
        results = await enrich_items_in_batches(provider, inputs)
    except Exception as exc:
        raise HTTPException(
            status_code=502,
            detail=f"Lỗi khi gọi {provider.name}: {exc}",
        ) from exc

    res_map = {r.vocab_id: r for r in results}
    updated_items: list[VocabBankItem] = []

    for vocab in vocabs:
        res = res_map.get(vocab.id)
        if res is None:
            continue
        if res.pos:
            vocab.pos = res.pos
        if res.ipa:
            vocab.ipa = res.ipa
        if res.meaning_vi:
            vocab.meaning_vi = res.meaning_vi
        if res.meaning_en:
            vocab.meaning_en = res.meaning_en
        if res.usage_note:
            vocab.usage_note = res.usage_note
        if res.collocations:
            vocab.collocations_json = json.dumps(res.collocations, ensure_ascii=False)
        if res.grammar_meta:
            vocab.grammar_meta_json = json.dumps(res.grammar_meta, ensure_ascii=False)
        vocab.enriched_by = provider.name

        occ = occ_map.get(vocab.id)
        if occ is not None and res.contextual_meaning_vi:
            occ.contextual_meaning_vi = res.contextual_meaning_vi

        refresh_card_content_for_vocab(db, vocab)

    db.commit()

    for vocab in vocabs:
        db.refresh(vocab)
        state = db.get(UserVocabState, vocab.id)
        updated_items.append(_to_bank_item(db, vocab, state.status if state else "new"))

    return VocabEnrichResponse(
        enriched_count=len(res_map),
        provider_used=provider.name,
        items=updated_items,
        warning=warning,
    )


@router.post("/vocab/triage", response_model=VocabTriageResponse)
def triage_vocab(payload: VocabTriageRequest, db: Session = Depends(get_db)):
    vocabs = db.scalars(select(VocabItem).where(VocabItem.id.in_(payload.vocab_ids))).all()
    if not vocabs:
        raise HTTPException(status_code=404, detail="Không tìm thấy từ vựng.")

    cards_created = 0
    for vocab in vocabs:
        state = db.get(UserVocabState, vocab.id)
        if state is None:
            state = UserVocabState(vocab_id=vocab.id, status=payload.status)
            db.add(state)
        else:
            state.status = payload.status

        if payload.status == "learning":
            cards_created += ensure_srs_cards_for_vocab(
                db, vocab, document_id=payload.document_id
            )

    db.commit()
    return VocabTriageResponse(
        updated_count=len(vocabs),
        status=payload.status,
        cards_created=cards_created,
    )


@router.get("/vocab", response_model=list[VocabBankItem])
def list_vocab_bank(
    status: str = Query(default=""),
    cefr: str = Query(default=""),
    language: str = Query(default=""),
    q: str = Query(default=""),
    limit: int = Query(default=200, ge=1, le=500),
    db: Session = Depends(get_db),
):
    stmt = (
        select(VocabItem, UserVocabState)
        .join(UserVocabState, UserVocabState.vocab_id == VocabItem.id)
    )
    if status:
        stmt = stmt.where(UserVocabState.status == status)
    if cefr:
        stmt = stmt.where(VocabItem.cefr_level == cefr.upper())
    if language:
        stmt = stmt.where(VocabItem.language == language)
    if q.strip():
        like_term = f"%{q.strip().lower()}%"
        stmt = stmt.where(
            func.lower(VocabItem.lemma).like(like_term)
            | func.lower(VocabItem.display_form).like(like_term)
            | func.lower(func.coalesce(VocabItem.meaning_vi, "")).like(like_term)
        )
    stmt = stmt.order_by(VocabItem.updated_at.desc(), VocabItem.id.desc()).limit(limit)
    rows = db.execute(stmt).all()
    return [_to_bank_item(db, vocab, state.status) for vocab, state in rows]


@router.patch("/vocab/{vocab_id}", response_model=VocabBankItem)
def update_vocab(
    vocab_id: int,
    payload: VocabUpdateRequest,
    db: Session = Depends(get_db),
):
    """Update user-edited vocab metadata and sync changes into existing SRS cards."""
    vocab = db.get(VocabItem, vocab_id)
    if vocab is None:
        raise HTTPException(status_code=404, detail="Không tìm thấy từ vựng.")

    fields_set = payload.model_fields_set
    for field_name in ("meaning_vi", "meaning_en", "ipa", "pos", "usage_note"):
        if field_name in fields_set:
            raw_val = getattr(payload, field_name)
            cleaned = raw_val.strip() if isinstance(raw_val, str) else ""
            setattr(vocab, field_name, cleaned or None)

    if "meaning_vi" in fields_set:
        occurrences = db.scalars(
            select(VocabOccurrence).where(VocabOccurrence.vocab_id == vocab.id)
        ).all()
        for occ in occurrences:
            occ.contextual_meaning_vi = None

    if "collocations" in fields_set:
        cleaned_collocs: list[str] = []
        seen: set[str] = set()
        for item in payload.collocations or []:
            trimmed = item.strip()
            if trimmed and trimmed.lower() not in seen:
                seen.add(trimmed.lower())
                cleaned_collocs.append(trimmed)
        vocab.collocations_json = json.dumps(cleaned_collocs, ensure_ascii=False)

    refresh_card_content_for_vocab(db, vocab)
    db.commit()
    db.refresh(vocab)

    state = db.get(UserVocabState, vocab.id)
    return _to_bank_item(db, vocab, state.status if state else "new")


@router.get("/audio/{vocab_id}")
async def get_vocab_audio(vocab_id: int, db: Session = Depends(get_db)):
    vocab = db.get(VocabItem, vocab_id)
    if vocab is None:
        raise HTTPException(status_code=404, detail="Không tìm thấy từ vựng.")
    try:
        audio_path = await ensure_vocab_audio(vocab.display_form, vocab.language)
    except Exception as exc:
        raise HTTPException(
            status_code=503,
            detail=f"Không thể tạo audio Edge-TTS lúc này: {exc}",
        ) from exc

    if vocab.audio_path != str(audio_path):
        vocab.audio_path = str(audio_path)
        db.commit()

    return FileResponse(path=str(audio_path), media_type="audio/mpeg", filename=audio_path.name)
