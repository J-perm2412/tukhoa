from collections import Counter, defaultdict
from dataclasses import dataclass
import math
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db.models import (
    Document,
    DocumentSentence,
    UserVocabState,
    VocabItem,
    VocabOccurrence,
)
from app.services.nlp.registry import get_adapter
from app.services.parsers.extract_text import ParsedDocument


@dataclass
class _CandidateStats:
    lemma: str
    surface_counts: Counter
    total_count: int = 0
    best_sentence_idx: int | None = None
    best_sentence_score: float = -1.0
    best_surface: str = ""


def _sentence_readability_score(sentence_text: str) -> float:
    """Prefer clear context sentences of 8-28 words."""
    words = len(sentence_text.split())
    if 8 <= words <= 28:
        return 100.0 - abs(words - 16)
    if words < 8:
        return 40.0 + words * 4
    return max(10.0, 90.0 - (words - 28) * 2)


def ingest_parsed_document(
    db: Session,
    *,
    title: str,
    filename: str,
    language: str,
    parsed: ParsedDocument,
) -> Document:
    """Extract sentences and ranked vocabulary candidates from a parsed document."""
    adapter = get_adapter(language)

    document = Document(
        title=title.strip() or filename,
        filename=filename,
        source_type=parsed.source_type,
        language=language,
        status="ready",
        page_count=len(parsed.pages),
        word_count=0,
    )
    db.add(document)
    db.flush()

    sentence_records: list[DocumentSentence] = []
    candidates: dict[str, _CandidateStats] = {}
    total_tokens = 0
    sentence_idx = 0

    for page in parsed.pages:
        raw_sentences = adapter.split_sentences(page.text)
        if not raw_sentences and page.text.strip():
            raw_sentences = [page.text.strip()]

        for sent_text in raw_sentences:
            tokens = adapter.tokenize(sent_text)
            if not tokens:
                continue

            sent_row = DocumentSentence(
                document_id=document.id,
                page_no=page.page_no,
                sentence_index=sentence_idx,
                text=sent_text,
            )
            sentence_records.append(sent_row)
            sent_score = _sentence_readability_score(sent_text)

            for tok in tokens:
                total_tokens += 1
                low = tok.lower()
                if low in adapter.stopwords:
                    continue
                lemma = adapter.lemmatize(low)
                if len(lemma) < 3 or lemma in adapter.stopwords:
                    continue
                # Skip ALL-CAPS short acronyms like USA/API unless longer meaningful words
                if tok.isupper() and len(tok) <= 4:
                    continue

                stat = candidates.get(lemma)
                if stat is None:
                    stat = _CandidateStats(lemma=lemma, surface_counts=Counter())
                    candidates[lemma] = stat
                stat.total_count += 1
                stat.surface_counts[tok] += 1

                if sent_score > stat.best_sentence_score:
                    stat.best_sentence_score = sent_score
                    stat.best_sentence_idx = len(sentence_records) - 1
                    stat.best_surface = tok

            sentence_idx += 1

    document.word_count = total_tokens
    if not sentence_records:
        raise ValueError("Không tìm thấy câu văn hợp lệ nào trong tài liệu.")

    db.add_all(sentence_records)
    db.flush()

    if not candidates:
        db.commit()
        db.refresh(document)
        return document

    # Lookup existing VocabItem rows in batches to avoid SQLite parameter limits
    lemmas = list(candidates.keys())
    existing_vocab: dict[str, VocabItem] = {}
    for i in range(0, len(lemmas), 400):
        chunk = lemmas[i : i + 400]
        rows = db.scalars(
            select(VocabItem).where(
                VocabItem.language == language,
                VocabItem.lemma.in_(chunk),
            )
        ).all()
        for row in rows:
            existing_vocab[row.lemma] = row

    new_vocab_items: list[VocabItem] = []
    for lemma, stat in candidates.items():
        if lemma in existing_vocab:
            continue
        zipf = adapter.zipf_frequency(lemma)
        cefr = adapter.zipf_to_cefr(zipf)
        most_common_surface = stat.surface_counts.most_common(1)[0][0]
        display_form = most_common_surface.lower() if most_common_surface.istitle() else most_common_surface
        item = VocabItem(
            language=language,
            lemma=lemma,
            display_form=display_form,
            cefr_level=cefr,
            zipf_score=round(zipf, 2),
            enriched_by="none",
        )
        new_vocab_items.append(item)

    if new_vocab_items:
        db.add_all(new_vocab_items)
        db.flush()
        for item in new_vocab_items:
            existing_vocab[item.lemma] = item

    # Ensure every VocabItem has a UserVocabState row
    all_vocab_ids = [v.id for v in existing_vocab.values()]
    existing_states: set[int] = set()
    for i in range(0, len(all_vocab_ids), 400):
        chunk = all_vocab_ids[i : i + 400]
        rows = db.scalars(
            select(UserVocabState.vocab_id).where(UserVocabState.vocab_id.in_(chunk))
        ).all()
        existing_states.update(rows)

    new_states = [
        UserVocabState(vocab_id=vid, status="new")
        for vid in all_vocab_ids
        if vid not in existing_states
    ]
    if new_states:
        db.add_all(new_states)

    # Create VocabOccurrence rows with priority score
    occurrences: list[VocabOccurrence] = []
    for lemma, stat in candidates.items():
        vocab = existing_vocab[lemma]
        sent_idx = stat.best_sentence_idx if stat.best_sentence_idx is not None else 0
        sent_row = sentence_records[sent_idx]
        rarity_w = adapter.cefr_rarity_weight(vocab.cefr_level)
        tf_w = 1.0 + math.log1p(stat.total_count)
        priority = round(rarity_w * tf_w * 10.0, 2)
        occurrences.append(
            VocabOccurrence(
                vocab_id=vocab.id,
                document_id=document.id,
                sentence_id=sent_row.id,
                surface_form=stat.best_surface or vocab.display_form,
                doc_frequency=stat.total_count,
                priority_score=priority,
            )
        )

    db.add_all(occurrences)
    db.commit()
    db.refresh(document)
    return document
