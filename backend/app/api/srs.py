from datetime import date, datetime, timedelta, timezone
import json
import random
from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.db.database import get_db
from app.db.models import (
    Document,
    DocumentSentence,
    ReviewLog,
    SrsCard,
    UserVocabState,
    VocabItem,
    VocabOccurrence,
)
from app.schemas.srs import (
    DailyReviewPoint,
    DueCardOut,
    DueQueueResponse,
    QuizQuestionOut,
    QuizResponse,
    SrsReviewRequest,
    SrsReviewResponse,
    SrsStatsResponse,
)
from app.services.nlp.registry import get_adapter
from app.services.settings_service import get_effective_settings
from app.services.srs.scheduler import format_interval_vi, preview_intervals, review_card

router = APIRouter(prefix="/api/srs", tags=["srs"])

_FALLBACK_DISTRACTORS: dict[str, list[str]] = {
    "en": [
        "resilient", "ephemeral", "ubiquitous", "scrutinize", "mitigate",
        "pragmatic", "coherent", "ambiguous", "catalyst", "paradigm",
        "eloquent", "inevitable", "elaborate", "substantiate", "fluctuate",
        "comprehensive",
    ],
    "ru": [
        "исследование", "контекст", "результат", "процесс", "значение",
        "развитие", "структура", "анализ", "влияние", "подход",
        "система", "метод", "пример", "принцип", "условие",
        "решение",
    ],
}
_DEFAULT_FALLBACK_DISTRACTORS = [
    "context", "concept", "method", "process", "pattern", "factor",
]


def _safe_json(raw: str, default):
    try:
        return json.loads(raw)
    except json.JSONDecodeError:
        return default


def _start_of_utc_day(dt: datetime) -> datetime:
    return dt.astimezone(timezone.utc).replace(hour=0, minute=0, second=0, microsecond=0)


@router.get("/due", response_model=DueQueueResponse)
def get_due_cards(
    limit: int = Query(default=30, ge=1, le=100),
    db: Session = Depends(get_db),
):
    now = datetime.now(timezone.utc)
    today_start = _start_of_utc_day(now)
    eff = get_effective_settings(db)

    # Count cards whose earliest review was today
    first_reviews_subq = (
        select(
            ReviewLog.card_id,
            func.min(ReviewLog.reviewed_at).label("first_at"),
        )
        .group_by(ReviewLog.card_id)
        .subquery()
    )
    new_done_today = (
        db.scalar(
            select(func.count()).select_from(first_reviews_subq).where(
                first_reviews_subq.c.first_at >= today_start
            )
        )
        or 0
    )
    new_remaining = max(0, eff.daily_new_limit - int(new_done_today))

    # Due review/learning cards already started (reps > 0)
    review_due_rows = db.execute(
        select(SrsCard, VocabItem)
        .join(VocabItem, SrsCard.vocab_id == VocabItem.id)
        .join(UserVocabState, UserVocabState.vocab_id == VocabItem.id)
        .where(
            UserVocabState.status == "learning",
            SrsCard.due_at <= now,
            SrsCard.reps > 0,
        )
        .order_by(SrsCard.due_at.asc())
        .limit(limit)
    ).all()

    selected_rows = list(review_due_rows)
    slots_left = max(0, limit - len(selected_rows))
    new_take = min(slots_left, new_remaining)

    if new_take > 0:
        new_rows = db.execute(
            select(SrsCard, VocabItem)
            .join(VocabItem, SrsCard.vocab_id == VocabItem.id)
            .join(UserVocabState, UserVocabState.vocab_id == VocabItem.id)
            .where(
                UserVocabState.status == "learning",
                SrsCard.due_at <= now,
                SrsCard.reps == 0,
            )
            .order_by(SrsCard.created_at.asc(), SrsCard.id.asc())
            .limit(new_take)
        ).all()
        selected_rows.extend(new_rows)

    total_due_reviews = (
        db.scalar(
            select(func.count(SrsCard.id))
            .join(UserVocabState, UserVocabState.vocab_id == SrsCard.vocab_id)
            .where(
                UserVocabState.status == "learning",
                SrsCard.due_at <= now,
                SrsCard.reps > 0,
            )
        )
        or 0
    )
    total_due_new = (
        db.scalar(
            select(func.count(SrsCard.id))
            .join(UserVocabState, UserVocabState.vocab_id == SrsCard.vocab_id)
            .where(
                UserVocabState.status == "learning",
                SrsCard.due_at <= now,
                SrsCard.reps == 0,
            )
        )
        or 0
    )
    due_total = int(total_due_reviews) + min(int(total_due_new), new_remaining)

    out_cards: list[DueCardOut] = []
    for card, vocab in selected_rows:
        fsrs_dict = _safe_json(card.fsrs_card_json, {})
        previews = preview_intervals(fsrs_dict, now=now)
        out_cards.append(
            DueCardOut(
                card_id=card.id,
                vocab_id=vocab.id,
                language=vocab.language,
                lemma=vocab.lemma,
                display_form=vocab.display_form,
                pos=vocab.pos,
                cefr_level=vocab.cefr_level,
                ipa=vocab.ipa,
                meaning_vi=vocab.meaning_vi,
                meaning_en=vocab.meaning_en,
                usage_note=vocab.usage_note,
                collocations=_safe_json(vocab.collocations_json, []),
                card_type=card.card_type,  # type: ignore[arg-type]
                prompt=_safe_json(card.prompt_json, {}),
                answer=_safe_json(card.answer_json, {}),
                state=card.state,
                reps=card.reps,
                lapses=card.lapses,
                due_at=card.due_at,
                interval_previews=previews,
            )
        )

    return DueQueueResponse(
        due_total=due_total,
        new_today_remaining=new_remaining,
        cards=out_cards,
    )


@router.post("/review", response_model=SrsReviewResponse)
def submit_review(payload: SrsReviewRequest, db: Session = Depends(get_db)):
    card = db.get(SrsCard, payload.card_id)
    if card is None:
        raise HTTPException(status_code=404, detail="Không tìm thấy thẻ SRS.")

    now = datetime.now(timezone.utc)
    fsrs_dict = _safe_json(card.fsrs_card_json, {})
    was_review = card.state == "Review"
    updated_dict, next_due, next_state, log_dict = review_card(
        fsrs_dict,
        rating=payload.rating,
        now=now,
        response_ms=payload.response_ms,
    )

    card.fsrs_card_json = json.dumps(updated_dict)
    card.due_at = next_due
    card.state = next_state
    card.reps += 1
    if payload.rating == 1 and was_review:
        card.lapses += 1

    db.add(
        ReviewLog(
            card_id=card.id,
            rating=payload.rating,
            response_ms=payload.response_ms,
            fsrs_log_json=json.dumps(log_dict),
            reviewed_at=now,
        )
    )
    db.commit()

    return SrsReviewResponse(
        card_id=card.id,
        state=card.state,
        due_at=card.due_at,
        reps=card.reps,
        lapses=card.lapses,
        next_interval_label=format_interval_vi(now, next_due),
    )


def _match_answer_casing(word: str, correct_answer: str) -> str:
    """Match sentence-start capitalization when correct_answer is Title-cased."""
    if (
        word
        and len(correct_answer) >= 2
        and correct_answer[0].isupper()
        and correct_answer[1:].islower()
        and word[0].islower()
    ):
        return word[0].upper() + word[1:]
    return word


def _pick_distractors(
    vocab: VocabItem,
    correct_answer: str,
    pool_by_lang: dict[str, list[tuple[int, str]]],
) -> list[str]:
    """Choose 3 distinct same-language distractor words from DB, topping up from curated fallback."""
    excluded = {
        correct_answer.strip().lower(),
        vocab.display_form.strip().lower(),
        vocab.lemma.strip().lower(),
    }
    distractors: list[str] = []
    seen_lower = set(excluded)

    same_lang_candidates = [
        (vid, display_form)
        for vid, display_form in pool_by_lang.get(vocab.language, [])
        if vid != vocab.id
    ]
    random.shuffle(same_lang_candidates)
    for _, display_form in same_lang_candidates:
        word = _match_answer_casing(display_form.strip(), correct_answer)
        if word and word.lower() not in seen_lower:
            seen_lower.add(word.lower())
            distractors.append(word)
            if len(distractors) == 3:
                return distractors

    fallback_pool = list(
        _FALLBACK_DISTRACTORS.get(vocab.language, _DEFAULT_FALLBACK_DISTRACTORS)
    )
    random.shuffle(fallback_pool)
    for raw_word in fallback_pool:
        word = _match_answer_casing(raw_word, correct_answer)
        if word.lower() not in seen_lower:
            seen_lower.add(word.lower())
            distractors.append(word)
            if len(distractors) == 3:
                return distractors

    return distractors


def _compute_streaks(
    review_timestamps: list[datetime],
    today_utc: date,
) -> tuple[int, int]:
    """Compute (current_streak_days, longest_streak_days) from ReviewLog UTC dates."""
    if not review_timestamps:
        return 0, 0

    review_dates = {
        (dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc))
        .astimezone(timezone.utc)
        .date()
        for dt in review_timestamps
    }
    sorted_dates = sorted(review_dates)

    longest = 0
    run = 0
    prev_date: date | None = None
    for d in sorted_dates:
        if prev_date is not None and d == prev_date + timedelta(days=1):
            run += 1
        else:
            run = 1
        if run > longest:
            longest = run
        prev_date = d

    if today_utc in review_dates:
        anchor = today_utc
    elif (today_utc - timedelta(days=1)) in review_dates:
        anchor = today_utc - timedelta(days=1)
    else:
        return 0, longest

    current = 0
    cursor = anchor
    while cursor in review_dates:
        current += 1
        cursor -= timedelta(days=1)

    return current, longest


@router.get("/quiz", response_model=QuizResponse)
def get_srs_quiz(
    limit: int = Query(default=10, ge=1, le=50),
    document_id: str | None = Query(default=None),
    db: Session = Depends(get_db),
):
    """Build contextual cloze multiple-choice quiz questions with zero LLM calls."""
    parsed_doc_id: int | None = None
    if document_id is not None and document_id.strip() != "":
        try:
            parsed_doc_id = int(document_id)
        except ValueError as exc:
            raise HTTPException(
                status_code=422, detail="document_id phải là số nguyên."
            ) from exc
        if db.get(Document, parsed_doc_id) is None:
            raise HTTPException(status_code=404, detail="Không tìm thấy tài liệu.")

    candidates: list[tuple[VocabItem, VocabOccurrence, DocumentSentence]] = []
    if parsed_doc_id is not None:
        rows = db.execute(
            select(VocabItem, VocabOccurrence, DocumentSentence)
            .join(VocabOccurrence, VocabOccurrence.vocab_id == VocabItem.id)
            .join(UserVocabState, UserVocabState.vocab_id == VocabItem.id)
            .join(DocumentSentence, VocabOccurrence.sentence_id == DocumentSentence.id)
            .where(
                VocabOccurrence.document_id == parsed_doc_id,
                UserVocabState.status != "ignored",
            )
            .order_by(
                (UserVocabState.status == "learning").desc(),
                VocabOccurrence.priority_score.desc(),
            )
        ).all()
        candidates = [(v, occ, sent) for v, occ, sent in rows]
    else:
        learning_vocabs = list(
            db.scalars(
                select(VocabItem)
                .join(UserVocabState, UserVocabState.vocab_id == VocabItem.id)
                .where(UserVocabState.status == "learning")
                .order_by(VocabItem.updated_at.desc(), VocabItem.id.desc())
            ).all()
        )
        best_by_vocab: dict[int, tuple[VocabOccurrence, DocumentSentence]] = {}
        learning_ids = [v.id for v in learning_vocabs]
        for i in range(0, len(learning_ids), 400):
            chunk = learning_ids[i : i + 400]
            occ_rows = db.execute(
                select(VocabOccurrence, DocumentSentence)
                .join(DocumentSentence, VocabOccurrence.sentence_id == DocumentSentence.id)
                .where(VocabOccurrence.vocab_id.in_(chunk))
                .order_by(
                    VocabOccurrence.priority_score.desc(),
                    VocabOccurrence.id.desc(),
                )
            ).all()
            for occ, sent in occ_rows:
                if occ.vocab_id not in best_by_vocab and sent.text.strip():
                    best_by_vocab[occ.vocab_id] = (occ, sent)

        for vocab in learning_vocabs:
            pair = best_by_vocab.get(vocab.id)
            if pair is not None:
                candidates.append((vocab, pair[0], pair[1]))

    if not candidates:
        return QuizResponse(total=0, questions=[])

    if len(candidates) > limit:
        selected = random.sample(candidates, limit)
    else:
        selected = list(candidates)
        random.shuffle(selected)

    languages_needed = {v.language for v, _, _ in selected}
    pool_by_lang: dict[str, list[tuple[int, str]]] = {lang: [] for lang in languages_needed}
    if languages_needed:
        pool_rows = db.execute(
            select(VocabItem.language, VocabItem.id, VocabItem.display_form).where(
                VocabItem.language.in_(languages_needed)
            )
        ).all()
        for lang, vid, display_form in pool_rows:
            pool_by_lang[lang].append((int(vid), str(display_form)))

    questions: list[QuizQuestionOut] = []
    for vocab, occ, sent in selected:
        adapter = get_adapter(vocab.language, allow_disabled=True)
        prompt_sentence, correct_answer = adapter.make_cloze(
            sent.text,
            [occ.surface_form, vocab.display_form, vocab.lemma],
        )
        distractors = _pick_distractors(vocab, correct_answer, pool_by_lang)
        options = [correct_answer] + distractors
        random.shuffle(options)
        meaning_vi = occ.contextual_meaning_vi or vocab.meaning_vi

        questions.append(
            QuizQuestionOut(
                vocab_id=vocab.id,
                lemma=vocab.lemma,
                display_form=vocab.display_form,
                language=vocab.language,
                cefr_level=vocab.cefr_level,
                ipa=vocab.ipa,
                prompt_sentence=prompt_sentence,
                correct_answer=correct_answer,
                options=options,
                meaning_vi=meaning_vi,
            )
        )

    return QuizResponse(total=len(questions), questions=questions)


@router.get("/stats", response_model=SrsStatsResponse)
def get_srs_stats(db: Session = Depends(get_db)):
    now = datetime.now(timezone.utc)
    today_start = _start_of_utc_day(now)

    due_now = (
        db.scalar(
            select(func.count(SrsCard.id))
            .join(UserVocabState, UserVocabState.vocab_id == SrsCard.vocab_id)
            .where(UserVocabState.status == "learning", SrsCard.due_at <= now)
        )
        or 0
    )
    reviewed_today = (
        db.scalar(
            select(func.count(ReviewLog.id)).where(ReviewLog.reviewed_at >= today_start)
        )
        or 0
    )
    total_cards = db.scalar(select(func.count(SrsCard.id))) or 0

    status_rows = db.execute(
        select(UserVocabState.status, func.count(UserVocabState.vocab_id)).group_by(
            UserVocabState.status
        )
    ).all()
    status_counts = {s: int(c) for s, c in status_rows}
    vocab_total = sum(status_counts.values())

    cefr_rows = db.execute(
        select(VocabItem.cefr_level, func.count(VocabItem.id)).group_by(
            VocabItem.cefr_level
        )
    ).all()
    cefr_breakdown = {lvl: int(c) for lvl, c in cefr_rows}

    total_logs = db.scalar(select(func.count(ReviewLog.id))) or 0
    passed_logs = (
        db.scalar(select(func.count(ReviewLog.id)).where(ReviewLog.rating >= 2)) or 0
    )
    retention_rate = round((passed_logs / total_logs) * 100.0, 1) if total_logs > 0 else 100.0

    all_review_dts = list(db.scalars(select(ReviewLog.reviewed_at)).all())
    current_streak_days, longest_streak_days = _compute_streaks(
        all_review_dts, today_start.date()
    )

    # 14-day review counts
    start_14 = today_start - timedelta(days=13)
    day_buckets: dict[str, int] = {
        (start_14 + timedelta(days=i)).strftime("%Y-%m-%d"): 0 for i in range(14)
    }
    for dt in all_review_dts:
        dt_utc = dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)
        if dt_utc < start_14:
            continue
        key = dt_utc.astimezone(timezone.utc).strftime("%Y-%m-%d")
        if key in day_buckets:
            day_buckets[key] += 1

    return SrsStatsResponse(
        due_now=int(due_now),
        reviewed_today=int(reviewed_today),
        total_cards=int(total_cards),
        vocab_total=vocab_total,
        vocab_new=status_counts.get("new", 0),
        vocab_learning=status_counts.get("learning", 0),
        vocab_known=status_counts.get("known", 0),
        vocab_ignored=status_counts.get("ignored", 0),
        retention_rate=retention_rate,
        current_streak_days=current_streak_days,
        longest_streak_days=longest_streak_days,
        cefr_breakdown=cefr_breakdown,
        daily_reviews=[DailyReviewPoint(date=d, count=c) for d, c in day_buckets.items()],
    )
