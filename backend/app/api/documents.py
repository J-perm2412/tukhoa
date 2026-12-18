import json
from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, UploadFile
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
from app.schemas.documents import (
    DocumentDetail,
    DocumentSummary,
    DocumentTextCreate,
    SeedSamplesResponse,
    VocabOccurrenceOut,
)
from app.services.nlp.extractor import ingest_parsed_document
from app.services.parsers.extract_text import ParsedDocument, ParsedPage, parse_document
from app.services.seed_service import seed_sample_documents

router = APIRouter(prefix="/api/documents", tags=["documents"])
MAX_UPLOAD_BYTES = 20 * 1024 * 1024
UPLOAD_CHUNK_BYTES = 1024 * 1024


def _safe_json_list(raw: str) -> list[str]:
    try:
        val = json.loads(raw)
        return val if isinstance(val, list) else []
    except json.JSONDecodeError:
        return []


def _safe_json_dict(raw: str) -> dict:
    try:
        val = json.loads(raw)
        return val if isinstance(val, dict) else {}
    except json.JSONDecodeError:
        return {}


def _build_document_summary(db: Session, doc: Document) -> DocumentSummary:
    counts_rows = db.execute(
        select(UserVocabState.status, func.count(VocabOccurrence.id))
        .join(VocabOccurrence, VocabOccurrence.vocab_id == UserVocabState.vocab_id)
        .where(VocabOccurrence.document_id == doc.id)
        .group_by(UserVocabState.status)
    ).all()
    counts = {status: count for status, count in counts_rows}
    total = sum(counts.values())
    return DocumentSummary(
        id=doc.id,
        title=doc.title,
        filename=doc.filename,
        source_type=doc.source_type,
        language=doc.language,
        status=doc.status,
        error_message=doc.error_message,
        page_count=doc.page_count,
        word_count=doc.word_count,
        created_at=doc.created_at,
        vocab_total=total,
        vocab_new=counts.get("new", 0),
        vocab_learning=counts.get("learning", 0),
        vocab_known=counts.get("known", 0),
    )


@router.post("/upload", response_model=DocumentSummary)
async def upload_document(
    file: UploadFile = File(...),
    language: str = Form("en"),
    title: str = Form(""),
    db: Session = Depends(get_db),
):
    if file.size is not None and file.size > MAX_UPLOAD_BYTES:
        raise HTTPException(
            status_code=413,
            detail="File tải lên vượt quá giới hạn tối đa 20MB.",
        )
    chunks: list[bytes] = []
    total_bytes = 0
    while True:
        chunk = await file.read(UPLOAD_CHUNK_BYTES)
        if not chunk:
            break
        total_bytes += len(chunk)
        if total_bytes > MAX_UPLOAD_BYTES:
            raise HTTPException(
                status_code=413,
                detail="File tải lên vượt quá giới hạn tối đa 20MB.",
            )
        chunks.append(chunk)
    content = b"".join(chunks)
    if not content:
        raise HTTPException(status_code=400, detail="File tải lên bị trống.")
    filename = file.filename or "document.txt"
    try:
        parsed = parse_document(filename, content, language=language)
        doc = ingest_parsed_document(
            db,
            title=title.strip() or filename.rsplit(".", 1)[0],
            filename=filename,
            language=language,
            parsed=parsed,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return _build_document_summary(db, doc)


@router.post("/text", response_model=DocumentSummary)
def create_text_document(payload: DocumentTextCreate, db: Session = Depends(get_db)):
    parsed = ParsedDocument(
        source_type="paste",
        pages=[ParsedPage(page_no=1, text=payload.text.strip())],
    )
    try:
        doc = ingest_parsed_document(
            db,
            title=payload.title,
            filename=f"{payload.title[:40]}.txt",
            language=payload.language,
            parsed=parsed,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return _build_document_summary(db, doc)


@router.post("/seed-samples", response_model=SeedSamplesResponse)
def seed_samples(db: Session = Depends(get_db)):
    """Idempotently load bundled EN+RU sample documents and starter SRS cards."""
    summary = seed_sample_documents(db, with_starter_cards=True)
    return SeedSamplesResponse(**summary)


@router.get("", response_model=list[DocumentSummary])
def list_documents(db: Session = Depends(get_db)):
    docs = db.scalars(select(Document).order_by(Document.created_at.desc(), Document.id.desc())).all()
    return [_build_document_summary(db, d) for d in docs]


@router.get("/{document_id}", response_model=DocumentDetail)
def get_document_detail(
    document_id: int,
    status: str = Query(default="all"),
    cefr: str = Query(default=""),
    q: str = Query(default=""),
    sort: str = Query(default="priority"),
    db: Session = Depends(get_db),
):
    doc = db.get(Document, document_id)
    if doc is None:
        raise HTTPException(status_code=404, detail="Không tìm thấy tài liệu.")

    stmt = (
        select(VocabOccurrence, VocabItem, UserVocabState, DocumentSentence)
        .join(VocabItem, VocabOccurrence.vocab_id == VocabItem.id)
        .join(UserVocabState, UserVocabState.vocab_id == VocabItem.id)
        .join(DocumentSentence, VocabOccurrence.sentence_id == DocumentSentence.id)
        .where(VocabOccurrence.document_id == document_id)
    )

    if status and status != "all":
        stmt = stmt.where(UserVocabState.status == status)
    if cefr:
        stmt = stmt.where(VocabItem.cefr_level == cefr.upper())
    if q.strip():
        like_term = f"%{q.strip().lower()}%"
        stmt = stmt.where(
            func.lower(VocabItem.lemma).like(like_term)
            | func.lower(VocabItem.display_form).like(like_term)
            | func.lower(func.coalesce(VocabItem.meaning_vi, "")).like(like_term)
            | func.lower(DocumentSentence.text).like(like_term)
        )

    if sort == "frequency":
        stmt = stmt.order_by(VocabOccurrence.doc_frequency.desc(), VocabItem.lemma.asc())
    elif sort == "alpha":
        stmt = stmt.order_by(VocabItem.lemma.asc())
    else:
        stmt = stmt.order_by(VocabOccurrence.priority_score.desc(), VocabOccurrence.doc_frequency.desc())

    rows = db.execute(stmt).all()
    vocab_list = [
        VocabOccurrenceOut(
            vocab_id=vocab.id,
            document_id=occ.document_id,
            language=vocab.language,
            lemma=vocab.lemma,
            display_form=vocab.display_form,
            surface_form=occ.surface_form,
            pos=vocab.pos,
            cefr_level=vocab.cefr_level,
            zipf_score=vocab.zipf_score,
            ipa=vocab.ipa,
            meaning_vi=vocab.meaning_vi,
            meaning_en=vocab.meaning_en,
            contextual_meaning_vi=occ.contextual_meaning_vi,
            usage_note=vocab.usage_note,
            collocations=_safe_json_list(vocab.collocations_json),
            grammar_meta=_safe_json_dict(vocab.grammar_meta_json),
            enriched_by=vocab.enriched_by,
            status=state.status,
            doc_frequency=occ.doc_frequency,
            priority_score=occ.priority_score,
            sentence_id=sent.id,
            sentence_text=sent.text,
            page_no=sent.page_no,
        )
        for occ, vocab, state, sent in rows
    ]

    return DocumentDetail(
        document=_build_document_summary(db, doc),
        vocab=vocab_list,
        total_filtered=len(vocab_list),
    )


@router.delete("/{document_id}")
def delete_document(document_id: int, db: Session = Depends(get_db)):
    doc = db.get(Document, document_id)
    if doc is None:
        raise HTTPException(status_code=404, detail="Không tìm thấy tài liệu.")
    db.delete(doc)
    db.commit()
    return {"deleted": True}
