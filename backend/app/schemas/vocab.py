from datetime import datetime
from typing import Literal
from pydantic import BaseModel, Field


VocabStatus = Literal["new", "learning", "known", "ignored"]


class VocabEnrichRequest(BaseModel):
    vocab_ids: list[int] = Field(..., min_length=1, max_length=100)
    document_id: int | None = None


class VocabTriageRequest(BaseModel):
    vocab_ids: list[int] = Field(..., min_length=1, max_length=500)
    status: VocabStatus
    document_id: int | None = None


class VocabUpdateRequest(BaseModel):
    meaning_vi: str | None = None
    meaning_en: str | None = None
    ipa: str | None = None
    pos: str | None = None
    usage_note: str | None = None
    collocations: list[str] | None = None


class VocabBankItem(BaseModel):
    vocab_id: int
    language: str
    lemma: str
    display_form: str
    pos: str | None = None
    cefr_level: str
    zipf_score: float
    ipa: str | None = None
    meaning_vi: str | None = None
    meaning_en: str | None = None
    usage_note: str | None = None
    collocations: list[str] = Field(default_factory=list)
    grammar_meta: dict = Field(default_factory=dict)
    enriched_by: str
    status: str
    example_sentence: str | None = None
    document_title: str | None = None
    updated_at: datetime


class VocabEnrichResponse(BaseModel):
    enriched_count: int
    provider_used: str
    items: list[VocabBankItem]
    warning: str | None = None


class VocabTriageResponse(BaseModel):
    updated_count: int
    status: VocabStatus
    cards_created: int
