from datetime import datetime, timezone
from sqlalchemy import (
    DateTime,
    Float,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.database import Base


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


class Document(Base):
    __tablename__ = "documents"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    title: Mapped[str] = mapped_column(String(255), nullable=False)
    filename: Mapped[str] = mapped_column(String(255), nullable=False)
    source_type: Mapped[str] = mapped_column(String(32), nullable=False)  # pdf, docx, txt, srt, paste
    language: Mapped[str] = mapped_column(String(16), nullable=False, default="en")
    status: Mapped[str] = mapped_column(String(32), nullable=False, default="ready")
    error_message: Mapped[str | None] = mapped_column(Text, nullable=True)
    page_count: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    word_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)

    sentences: Mapped[list["DocumentSentence"]] = relationship(
        back_populates="document", cascade="all, delete-orphan"
    )
    occurrences: Mapped[list["VocabOccurrence"]] = relationship(
        back_populates="document", cascade="all, delete-orphan"
    )


class DocumentSentence(Base):
    __tablename__ = "document_sentences"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    document_id: Mapped[int] = mapped_column(
        ForeignKey("documents.id", ondelete="CASCADE"), nullable=False, index=True
    )
    page_no: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    sentence_index: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    text: Mapped[str] = mapped_column(Text, nullable=False)

    document: Mapped["Document"] = relationship(back_populates="sentences")
    occurrences: Mapped[list["VocabOccurrence"]] = relationship(back_populates="sentence")


class VocabItem(Base):
    __tablename__ = "vocab_items"
    __table_args__ = (UniqueConstraint("language", "lemma", name="uq_vocab_lang_lemma"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    language: Mapped[str] = mapped_column(String(16), nullable=False, index=True)
    lemma: Mapped[str] = mapped_column(String(128), nullable=False, index=True)
    display_form: Mapped[str] = mapped_column(String(128), nullable=False)
    pos: Mapped[str | None] = mapped_column(String(64), nullable=True)
    cefr_level: Mapped[str] = mapped_column(String(8), nullable=False, default="B2", index=True)
    zipf_score: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    ipa: Mapped[str | None] = mapped_column(String(128), nullable=True)
    meaning_vi: Mapped[str | None] = mapped_column(Text, nullable=True)
    meaning_en: Mapped[str | None] = mapped_column(Text, nullable=True)
    usage_note: Mapped[str | None] = mapped_column(Text, nullable=True)
    collocations_json: Mapped[str] = mapped_column(Text, nullable=False, default="[]")
    grammar_meta_json: Mapped[str] = mapped_column(Text, nullable=False, default="{}")
    audio_path: Mapped[str | None] = mapped_column(String(512), nullable=True)
    enriched_by: Mapped[str] = mapped_column(String(32), nullable=False, default="none")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False
    )

    occurrences: Mapped[list["VocabOccurrence"]] = relationship(
        back_populates="vocab", cascade="all, delete-orphan"
    )
    user_state: Mapped["UserVocabState | None"] = relationship(
        back_populates="vocab", uselist=False, cascade="all, delete-orphan"
    )
    cards: Mapped[list["SrsCard"]] = relationship(
        back_populates="vocab", cascade="all, delete-orphan"
    )


class VocabOccurrence(Base):
    __tablename__ = "vocab_occurrences"
    __table_args__ = (UniqueConstraint("vocab_id", "document_id", name="uq_vocab_doc"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    vocab_id: Mapped[int] = mapped_column(
        ForeignKey("vocab_items.id", ondelete="CASCADE"), nullable=False, index=True
    )
    document_id: Mapped[int] = mapped_column(
        ForeignKey("documents.id", ondelete="CASCADE"), nullable=False, index=True
    )
    sentence_id: Mapped[int] = mapped_column(
        ForeignKey("document_sentences.id", ondelete="CASCADE"), nullable=False
    )
    surface_form: Mapped[str] = mapped_column(String(128), nullable=False)
    doc_frequency: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    priority_score: Mapped[float] = mapped_column(Float, nullable=False, default=0.0, index=True)
    contextual_meaning_vi: Mapped[str | None] = mapped_column(Text, nullable=True)

    vocab: Mapped["VocabItem"] = relationship(back_populates="occurrences")
    document: Mapped["Document"] = relationship(back_populates="occurrences")
    sentence: Mapped["DocumentSentence"] = relationship(back_populates="occurrences")


class UserVocabState(Base):
    __tablename__ = "user_vocab_states"

    vocab_id: Mapped[int] = mapped_column(
        ForeignKey("vocab_items.id", ondelete="CASCADE"), primary_key=True
    )
    status: Mapped[str] = mapped_column(
        String(32), nullable=False, default="new", index=True
    )  # new | learning | known | ignored
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False
    )

    vocab: Mapped["VocabItem"] = relationship(back_populates="user_state")


class SrsCard(Base):
    __tablename__ = "srs_cards"
    __table_args__ = (
        UniqueConstraint("vocab_id", "card_type", name="uq_srs_vocab_card_type"),
        Index("ix_srs_cards_due_at", "due_at"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    vocab_id: Mapped[int] = mapped_column(
        ForeignKey("vocab_items.id", ondelete="CASCADE"), nullable=False, index=True
    )
    source_sentence_id: Mapped[int | None] = mapped_column(
        ForeignKey("document_sentences.id", ondelete="SET NULL"), nullable=True
    )
    card_type: Mapped[str] = mapped_column(String(32), nullable=False)  # flashcard | cloze
    prompt_json: Mapped[str] = mapped_column(Text, nullable=False)
    answer_json: Mapped[str] = mapped_column(Text, nullable=False)
    fsrs_card_json: Mapped[str] = mapped_column(Text, nullable=False)
    due_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    state: Mapped[str] = mapped_column(String(32), nullable=False, default="New")  # New|Learning|Review|Relearning
    reps: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    lapses: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)

    vocab: Mapped["VocabItem"] = relationship(back_populates="cards")
    review_logs: Mapped[list["ReviewLog"]] = relationship(
        back_populates="card", cascade="all, delete-orphan"
    )


class ReviewLog(Base):
    __tablename__ = "review_logs"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    card_id: Mapped[int] = mapped_column(
        ForeignKey("srs_cards.id", ondelete="CASCADE"), nullable=False, index=True
    )
    rating: Mapped[int] = mapped_column(Integer, nullable=False)  # 1=Again, 2=Hard, 3=Good, 4=Easy
    response_ms: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    fsrs_log_json: Mapped[str] = mapped_column(Text, nullable=False, default="{}")
    reviewed_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False, index=True)

    card: Mapped["SrsCard"] = relationship(back_populates="review_logs")


class AppSetting(Base):
    __tablename__ = "app_settings"

    key: Mapped[str] = mapped_column(String(64), primary_key=True)
    value: Mapped[str] = mapped_column(Text, nullable=False, default="")
