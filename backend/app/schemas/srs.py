from datetime import datetime
from typing import Literal
from pydantic import BaseModel, Field


class DueCardOut(BaseModel):
    card_id: int
    vocab_id: int
    language: str
    lemma: str
    display_form: str
    pos: str | None = None
    cefr_level: str
    ipa: str | None = None
    meaning_vi: str | None = None
    meaning_en: str | None = None
    usage_note: str | None = None
    collocations: list[str] = Field(default_factory=list)
    card_type: Literal["flashcard", "cloze"]
    prompt: dict
    answer: dict
    state: str
    reps: int
    lapses: int
    due_at: datetime
    interval_previews: dict[int, str]


class DueQueueResponse(BaseModel):
    due_total: int
    new_today_remaining: int
    cards: list[DueCardOut]


class SrsReviewRequest(BaseModel):
    card_id: int
    rating: int = Field(..., ge=1, le=4)
    response_ms: int = Field(default=0, ge=0)


class SrsReviewResponse(BaseModel):
    card_id: int
    state: str
    due_at: datetime
    reps: int
    lapses: int
    next_interval_label: str


class DailyReviewPoint(BaseModel):
    date: str
    count: int


class QuizQuestionOut(BaseModel):
    vocab_id: int
    lemma: str
    display_form: str
    language: str
    cefr_level: str
    ipa: str | None = None
    prompt_sentence: str
    correct_answer: str
    options: list[str]
    meaning_vi: str | None = None


class QuizResponse(BaseModel):
    total: int
    questions: list[QuizQuestionOut]


class SrsStatsResponse(BaseModel):
    due_now: int
    reviewed_today: int
    total_cards: int
    vocab_total: int
    vocab_new: int
    vocab_learning: int
    vocab_known: int
    vocab_ignored: int
    retention_rate: float
    current_streak_days: int = 0
    longest_streak_days: int = 0
    cefr_breakdown: dict[str, int]
    daily_reviews: list[DailyReviewPoint]
