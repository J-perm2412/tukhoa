import json
from pathlib import Path
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.config import PROJECT_ROOT
from app.db.models import Document, UserVocabState, VocabItem, VocabOccurrence
from app.services.nlp.extractor import ingest_parsed_document
from app.services.parsers.extract_text import parse_document
from app.services.srs.cards import ensure_srs_cards_for_vocab, refresh_card_content_for_vocab

SAMPLES_DIR: Path = PROJECT_ROOT / "samples"

SAMPLE_SPECS: tuple[tuple[str, str, str], ...] = (
    ("01_memory_and_learning.pdf", "en", "How Spaced Repetition Rewires Long-Term Memory"),
    ("02_future_of_work.docx", "en", "Navigating Automation and Asynchronous Collaboration"),
    ("03_podcast_transcript.srt", "en", "Why Procrastination Is Rarely About Laziness"),
    ("04_deep_work_essay.txt", "en", "Cultivating Deep Focus in an Age of Perpetual Distraction"),
    ("05_russian_memory_ru.txt", "ru", "Интервальное повторение и активное воспроизведение"),
    ("06_russian_tech_ru.docx", "ru", "Модульная архитектура и локальные ИИ-инструменты"),
)

STARTER_VOCAB_DATA: dict[tuple[str, str], dict] = {
    ("en", "retrieval"): {
        "pos": "noun",
        "ipa": "/rɪˈtriːvəl/",
        "meaning_vi": "sự truy xuất, gợi nhớ lại thông tin",
        "meaning_en": "the process of recalling or recovering stored information from memory",
        "contextual_meaning_vi": "sự truy xuất chủ động từ trí nhớ",
        "usage_note": "Thường dùng trong tâm lý học nhận thức (retrieval practice) và công nghệ thông tin.",
        "collocations": ["effortful retrieval", "retrieval practice", "information retrieval"],
    },
    ("en", "augment"): {
        "pos": "verb",
        "ipa": "/ɔːɡˈment/",
        "meaning_vi": "tăng cường, bổ trợ, mở rộng",
        "meaning_en": "to make something greater or more effective by adding to it",
        "contextual_meaning_vi": "bổ trợ và nâng cao hiệu quả cho",
        "usage_note": "Khác với 'replace' (thay thế hoàn toàn), 'augment' nhấn mạnh việc AI hỗ trợ con người.",
        "collocations": ["augment capabilities", "augment routine tasks", "augmented intelligence"],
    },
    ("en", "procrastination"): {
        "pos": "noun",
        "ipa": "/prəˌkræstɪˈneɪʃən/",
        "meaning_vi": "sự trì hoãn",
        "meaning_en": "the action of delaying or postponing tasks despite knowing consequences",
        "contextual_meaning_vi": "thói quen trì hoãn công việc",
        "usage_note": "Danh từ không đếm được; động từ tương ứng là 'procrastinate'.",
        "collocations": ["overcome procrastination", "chronic procrastination", "procrastination cycle"],
    },
    ("en", "ubiquitous"): {
        "pos": "adj",
        "ipa": "/juːˈbɪk.wɪ.təs/",
        "meaning_vi": "có mặt ở khắp mọi nơi, phổ biến",
        "meaning_en": "present, appearing, or found everywhere",
        "contextual_meaning_vi": "xuất hiện dày đặc ở khắp mọi nơi",
        "usage_note": "Tính từ trang trọng hơn 'everywhere', thường dùng khi nói về công nghệ số.",
        "collocations": ["ubiquitous notifications", "ubiquitous presence", "become ubiquitous"],
    },
    ("ru", "воспроизведение"): {
        "pos": "noun",
        "ipa": "воспроизведе́ние /vəsprəɪzvʲɪˈdʲenʲɪje/",
        "meaning_vi": "sự tái hiện, sự hồi tưởng chủ động",
        "meaning_en": "reproduction; active recall of learned knowledge",
        "contextual_meaning_vi": "sự chủ động gợi nhớ lại kiến thức",
        "usage_note": "Danh từ giống trung; cụm 'активное воспроизведение' tương đương với 'active recall'.",
        "collocations": ["активное воспроизведение", "воспроизведение знаний", "точное воспроизведение"],
    },
    ("ru", "прием"): {
        "pos": "noun",
        "ipa": "приём /prʲɪˈjɵm/",
        "meaning_vi": "thủ thuật, phương pháp, mẹo",
        "meaning_en": "technique, method, or reception",
        "contextual_meaning_vi": "phương pháp / kỹ thuật (học tập)",
        "usage_note": "Chữ 'ё' luôn mang trọng âm (приём); viết không dấu trong văn bản thường gặp là 'прием'.",
        "collocations": ["простой приём", "эффективный приём", "приём запоминания"],
    },
    ("ru", "ежик"): {
        "pos": "noun",
        "ipa": "ёжик /ˈjoʐɨk/",
        "meaning_vi": "con nhím nhỏ",
        "meaning_en": "little hedgehog",
        "contextual_meaning_vi": "chú nhím nhỏ (hình ảnh gợi nhớ)",
        "usage_note": "Danh từ giống đực; chữ 'ё' ở đầu từ luôn đọc nhấn trọng âm /jo/.",
        "collocations": ["маленький ёжик", "лесной ёжик", "ёжик в тумане"],
    },
    ("ru", "архитектура"): {
        "pos": "noun",
        "ipa": "архитекту́ра /ɐrxʲɪtʲɪkˈturə/",
        "meaning_vi": "kiến trúc (phần mềm / công trình)",
        "meaning_en": "architecture; high-level structure of a software system",
        "contextual_meaning_vi": "kiến trúc hệ thống phần mềm",
        "usage_note": "Danh từ giống cái; trong CNTT thường đi với 'модульная' (kiến trúc mô-đun).",
        "collocations": ["модульная архитектура", "архитектура системы", "компонент архитектуры"],
    },
}


def seed_sample_documents(
    db: Session,
    with_starter_cards: bool = True,
    samples_dir: Path | None = None,
) -> dict[str, int]:
    """Idempotently ingest bundled EN+RU sample documents and optional starter SRS cards."""
    base_dir = samples_dir or SAMPLES_DIR
    existing_filenames = set(db.scalars(select(Document.filename)).all())

    documents_added = 0
    documents_skipped = 0

    for filename, language, title in SAMPLE_SPECS:
        if filename in existing_filenames:
            documents_skipped += 1
            continue

        file_path = base_dir / filename
        if not file_path.exists():
            raise FileNotFoundError(f"Không tìm thấy file mẫu: {file_path}")

        parsed = parse_document(filename, file_path.read_bytes(), language=language)
        ingest_parsed_document(
            db,
            title=title,
            filename=filename,
            language=language,
            parsed=parsed,
        )
        existing_filenames.add(filename)
        documents_added += 1

    starter_vocab_enriched = 0
    cards_created = 0

    if with_starter_cards:
        for (language, lemma), meta in STARTER_VOCAB_DATA.items():
            vocab = db.scalars(
                select(VocabItem).where(
                    VocabItem.language == language,
                    VocabItem.lemma == lemma,
                )
            ).first()
            if vocab is None:
                continue

            enriched_now = False
            if vocab.enriched_by in ("none", "fallback"):
                vocab.pos = meta["pos"]
                vocab.ipa = meta["ipa"]
                vocab.meaning_vi = meta["meaning_vi"]
                vocab.meaning_en = meta["meaning_en"]
                vocab.usage_note = meta["usage_note"]
                vocab.collocations_json = json.dumps(meta["collocations"], ensure_ascii=False)
                vocab.enriched_by = "seed"

                occurrences = db.scalars(
                    select(VocabOccurrence).where(VocabOccurrence.vocab_id == vocab.id)
                ).all()
                for occ in occurrences:
                    if not occ.contextual_meaning_vi:
                        occ.contextual_meaning_vi = meta["contextual_meaning_vi"]

                starter_vocab_enriched += 1
                enriched_now = True

            state = db.get(UserVocabState, vocab.id)
            if state is None:
                state = UserVocabState(vocab_id=vocab.id, status="learning")
                db.add(state)
            elif state.status == "new":
                state.status = "learning"

            if state.status == "learning":
                created = ensure_srs_cards_for_vocab(db, vocab)
                cards_created += created
                if enriched_now and created == 0:
                    refresh_card_content_for_vocab(db, vocab)

        db.commit()

    total_documents = int(db.scalar(select(func.count(Document.id))) or 0)
    return {
        "documents_added": documents_added,
        "documents_skipped": documents_skipped,
        "starter_vocab_enriched": starter_vocab_enriched,
        "cards_created": cards_created,
        "total_documents": total_documents,
    }
