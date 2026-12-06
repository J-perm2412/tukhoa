from datetime import datetime, timedelta, timezone
import json
from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.db.database import get_db
from app.db.models import ReviewLog, SrsCard, UserVocabState, VocabItem
from app.schemas.srs import (
    DailyReviewPoint,
    DueCardOut,
    DueQueueResponse,
    SrsReviewRequest,
    SrsReviewResponse,
    SrsStatsResponse,
)
from app.services.settings_service import get_effective_settings
from app.services.srs.scheduler import format_interval_vi, preview_intervals, review_card

router = APIRouter(prefix="/api/srs", tags=["srs"])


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

    # Count distinct new cards introduced today (first review today)
    reviewed_new_today = db.scalar(
        select(func.count(func.distinct(ReviewLog.card_id))).where(
            ReviewLog.reviewed_at >= today_start,
            ReviewLog.fsrs_log_json.contains('"review_duration"'),
        )
    )
    # Better: count cards whose earliest review was today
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
    del reviewed_new_today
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
    if payload.rating == 1 and card.reps > 1:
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

    # 14-day review counts
    start_14 = today_start - timedelta(days=13)
    recent_logs = db.scalars(
        select(ReviewLog.reviewed_at).where(ReviewLog.reviewed_at >= start_14)
    ).all()
    day_buckets: dict[str, int] = {
        (start_14 + timedelta(days=i)).strftime("%Y-%m-%d"): 0 for i in range(14)
    }
    for dt in recent_logs:
        dt_utc = dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)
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
        cefr_breakdown=cefr_breakdown,
        daily_reviews=[DailyReviewPoint(date=d, count=c) for d, c in day_buckets.items()],
    )
