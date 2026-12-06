import csv
import io
from fastapi import APIRouter, Depends, Query
from fastapi.responses import StreamingResponse
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db.database import get_db
from app.db.models import DocumentSentence, UserVocabState, VocabItem, VocabOccurrence
from app.services.nlp.registry import get_adapter

router = APIRouter(prefix="/api/export", tags=["export"])


@router.get("/csv")
def export_anki_csv(
    status: str = Query(default="learning"),
    db: Session = Depends(get_db),
):
    stmt = (
        select(VocabItem, UserVocabState)
        .join(UserVocabState, UserVocabState.vocab_id == VocabItem.id)
    )
    if status and status != "all":
        stmt = stmt.where(UserVocabState.status == status)
    stmt = stmt.order_by(VocabItem.cefr_level.asc(), VocabItem.lemma.asc())
    rows = db.execute(stmt).all()

    buf = io.StringIO()
    # UTF-8 BOM for clean Excel / Anki import on Windows
    buf.write("\ufeff")
    writer = csv.writer(buf)
    writer.writerow(
        [
            "Lemma",
            "Display",
            "POS",
            "IPA",
            "CEFR",
            "Meaning VI",
            "Meaning EN",
            "Context Sentence",
            "Cloze",
        ]
    )

    for vocab, _state in rows:
        occ_row = db.execute(
            select(VocabOccurrence, DocumentSentence)
            .join(DocumentSentence, VocabOccurrence.sentence_id == DocumentSentence.id)
            .where(VocabOccurrence.vocab_id == vocab.id)
            .order_by(VocabOccurrence.priority_score.desc())
        ).first()
        sentence_text = occ_row[1].text if occ_row else ""
        surface = occ_row[0].surface_form if occ_row else vocab.display_form
        meaning_vi = (
            (occ_row[0].contextual_meaning_vi if occ_row and occ_row[0].contextual_meaning_vi else vocab.meaning_vi)
            or ""
        )
        cloze_sentence = ""
        if sentence_text:
            adapter = get_adapter(vocab.language, allow_disabled=True)
            cloze_sentence, _ = adapter.make_cloze(
                sentence_text, [surface, vocab.display_form, vocab.lemma]
            )

        writer.writerow(
            [
                vocab.lemma,
                vocab.display_form,
                vocab.pos or "",
                vocab.ipa or "",
                vocab.cefr_level,
                meaning_vi,
                vocab.meaning_en or "",
                sentence_text,
                cloze_sentence,
            ]
        )

    buf.seek(0)
    return StreamingResponse(
        iter([buf.getvalue()]),
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": 'attachment; filename="tukhoa-anki-export.csv"'},
    )
