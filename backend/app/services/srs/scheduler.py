from datetime import datetime, timezone
from fsrs import Card, Rating, Scheduler, State


_SCHEDULER = Scheduler(enable_fuzzing=False)

_RATING_MAP = {
    1: Rating.Again,
    2: Rating.Hard,
    3: Rating.Good,
    4: Rating.Easy,
}


def _ensure_utc(dt: datetime) -> datetime:
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def _load_card(fsrs_card_dict: dict, ref_now: datetime) -> Card:
    if isinstance(fsrs_card_dict, dict) and fsrs_card_dict:
        try:
            card = Card.from_dict(dict(fsrs_card_dict))
            card.due = _ensure_utc(card.due)
            if card.last_review is not None:
                card.last_review = _ensure_utc(card.last_review)
            return card
        except (KeyError, ValueError, TypeError):
            pass
    return Card(due=ref_now)


def format_interval_vi(now: datetime, due: datetime) -> str:
    """Format delta between review time and next due time in Vietnamese."""
    delta_seconds = max(0, int((_ensure_utc(due) - _ensure_utc(now)).total_seconds()))
    if delta_seconds < 60:
        return "< 1 phút"
    minutes = round(delta_seconds / 60)
    if minutes < 60:
        return f"{minutes} phút"
    hours = round(delta_seconds / 3600)
    if hours < 24:
        return f"{hours} giờ"
    days = round(delta_seconds / 86400)
    if days < 30:
        return f"{days} ngày"
    months = round(days / 30)
    if months < 12:
        return f"{months} tháng"
    years = round(days / 365, 1)
    return f"{years:g} năm"


def create_initial_card_state(now: datetime | None = None) -> dict:
    """Create serialized initial FSRS card dict."""
    due = _ensure_utc(now) if now is not None else datetime.now(timezone.utc)
    card = Card(due=due)
    return card.to_dict()


def state_label(card_dict: dict) -> str:
    if card_dict.get("last_review") is None:
        return "New"
    try:
        return State(card_dict.get("state", 1)).name
    except ValueError:
        return "Learning"


def preview_intervals(fsrs_card_dict: dict, now: datetime | None = None) -> dict[int, str]:
    """Compute next interval labels for ratings 1..4 without mutating input."""
    ref_now = _ensure_utc(now) if now is not None else datetime.now(timezone.utc)

    previews: dict[int, str] = {}
    for rating_int, rating_enum in _RATING_MAP.items():
        card_copy = _load_card(fsrs_card_dict, ref_now)
        updated_card, _ = _SCHEDULER.review_card(card_copy, rating_enum, review_datetime=ref_now)
        previews[rating_int] = format_interval_vi(ref_now, _ensure_utc(updated_card.due))
    return previews


def review_card(
    fsrs_card_dict: dict,
    rating: int,
    now: datetime | None = None,
    response_ms: int | None = None,
) -> tuple[dict, datetime, str, dict]:
    """Apply FSRS review and return (updated_card_dict, due_at, state_label, review_log_dict)."""
    ref_now = _ensure_utc(now) if now is not None else datetime.now(timezone.utc)

    rating_enum = _RATING_MAP.get(rating)
    if rating_enum is None:
        raise ValueError("Rating phải nằm trong khoảng 1..4")

    card_obj = _load_card(fsrs_card_dict, ref_now)
    updated_card, log_obj = _SCHEDULER.review_card(
        card_obj,
        rating_enum,
        review_datetime=ref_now,
        review_duration=response_ms,
    )
    due = _ensure_utc(updated_card.due)
    updated_dict = updated_card.to_dict()
    return updated_dict, due, state_label(updated_dict), log_obj.to_dict()
