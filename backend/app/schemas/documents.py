from datetime import datetime
from pydantic import BaseModel, Field


class DocumentTextCreate(BaseModel):
    title: str = Field(..., min_length=1, max_length=255)
    text: str = Field(..., min_length=10)
    language: str = Field(default="en", min_length=2, max_length=16)


class DocumentSummary(BaseModel):
    id: int
    title: str
    filename: str
    source_type: str
    language: str
    status: str
    error_message: str | None = None
    page_count: int
    word_count: int
    created_at: datetime
    vocab_total: int = 0
    vocab_new: int = 0
    vocab_learning: int = 0
    vocab_known: int = 0


class VocabOccurrenceOut(BaseModel):
    vocab_id: int
    document_id: int
    language: str
    lemma: str
    display_form: str
    surface_form: str
    pos: str | None = None
    cefr_level: str
    zipf_score: float
    ipa: str | None = None
    meaning_vi: str | None = None
    meaning_en: str | None = None
    contextual_meaning_vi: str | None = None
    usage_note: str | None = None
    collocations: list[str] = Field(default_factory=list)
    grammar_meta: dict = Field(default_factory=dict)
    enriched_by: str
    status: str
    doc_frequency: int
    priority_score: float
    sentence_id: int
    sentence_text: str
    page_no: int


class DocumentDetail(BaseModel):
    document: DocumentSummary
    vocab: list[VocabOccurrenceOut]
    total_filtered: int


class SeedSamplesResponse(BaseModel):
    documents_added: int
    documents_skipped: int
    starter_vocab_enriched: int
    cards_created: int
    total_documents: int
