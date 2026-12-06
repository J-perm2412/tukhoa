# Kiến Trúc Hệ Thống TuKhoa (Phase 1 MVP)

## 1. Tổng quan kiến trúc

```text
+-------------------------------------------------------------------+
|                     FRONTEND (React + Vite + TS)                  |
|  [Tài liệu]   [Duyệt từ vựng]   [Ôn tập FSRS]   [Kho từ & Stats]  |
+---------------------------------+---------------------------------+
                                  | REST JSON + Audio MP3 (/api/*)
+---------------------------------v---------------------------------+
|                        BACKEND API (FastAPI)                      |
|   documents  |  vocab  |  srs  |  settings  |  export             |
+--------+------------------------+------------------------+--------+
         |                        |                        |
+--------v----------+   +---------v---------+   +----------v--------+
| Document Parsers  |   | Hybrid NLP + LLM  |   |   SRS & Audio     |
| - PyMuPDF (.pdf)  |   | - LanguageAdapter |   | - FSRS Scheduler  |
| - python-docx     |   | - wordfreq / CEFR |   | - Flashcard/Cloze |
| - SRT / TXT / MD  |   | - Gemini/OpenAI/  |   | - Edge-TTS cache  |
|                   |   |   OfflineFallback |   | - Anki CSV export |
+--------+----------+   +---------+---------+   +----------+--------+
         |                        |                        |
+--------v------------------------v------------------------v--------+
|                    STORAGE LAYER (Local-First)                    |
|   SQLite (data/tukhoa.db)   |   Cached TTS Audio (data/audio/)    |
+-------------------------------------------------------------------+
```

---

## 2. Mô hình dữ liệu (Tách Note & Card chuẩn Anki)

- `documents`: Metadata tài liệu (`title`, `filename`, `source_type`, `language`, `status`, `page_count`, `word_count`).
- `document_sentences`: Từng câu trích xuất kèm `page_no` và `sentence_index`.
- `vocab_items` *(Note)*: Lưu duy nhất theo `(language, lemma)` gồm `display_form`, `pos`, `cefr_level`, `zipf_score`, `ipa`, `meaning_vi`, `meaning_en`, `usage_note`, `collocations_json`, `grammar_meta_json`, `audio_path`, `enriched_by`.
- `vocab_occurrences`: Liên kết N-N giữa `vocab_items` và `documents` + câu đại diện (`sentence_id`, `surface_form`, `doc_frequency`, `priority_score`, `contextual_meaning_vi`).
- `user_vocab_states`: Trạng thái học tập xuyên suốt mọi tài liệu (`new` | `learning` | `known` | `ignored`). Giúp tài liệu mới tự động nhận diện các từ đã biết.
- `srs_cards` *(Card)*: Mỗi từ `learning` tạo tối đa 2 thẻ (`flashcard` và `cloze`), lưu trạng thái FSRS (`fsrs_card_json`, `due_at`, `state`, `reps`, `lapses`).
- `review_logs`: Lịch sử ôn tập phục vụ thống kê retention và tối ưu FSRS ở các phase sau.
- `app_settings`: Cấu hình runtime (LLM provider, API key, model, CEFR tối thiểu, giới hạn thẻ mới/ngày).

---

## 3. Pipeline Lọc Từ Vựng 3 Tầng (Hybrid)

1. **Tầng 1 — Extract & Sentence Split**: Đọc văn bản theo trang/khối từ PDF/DOCX/SRT/TXT, giữ nguyên câu gốc.
2. **Tầng 2 — Local NLP Filter & Rank (0 chi phí API)**:
   - Chuẩn hoá token qua `LanguageAdapter.lemmatize`.
   - Loại bỏ stop-words và từ ngắn/nhiễu.
   - Tra tần suất Zipf từ `wordfreq` để gán band CEFR (`A1`–`C2`).
   - Tính `priority_score` ưu tiên từ hiếm/trung cấp (`B1`–`C2`) xuất hiện có ý nghĩa trong tài liệu, giảm điểm `A1`/`A2`.
   - Chọn câu ngữ cảnh đại diện có độ dài vừa phải (8–30 từ).
3. **Tầng 3 — Batch LLM Enrichment (Theo lựa chọn người dùng)**:
   - Chỉ gửi các từ người dùng chọn (batch 15 từ kèm câu gốc) lên **Gemini** hoặc **OpenAI/Ollama** để lấy nghĩa tiếng Việt đúng ngữ cảnh, IPA, từ loại, collocations và `grammar_meta`.
   - Khi chưa có API key, hệ thống tự dùng **Offline Fallback** để không chặn luồng tạo thẻ & ôn tập.

---

## 4. Checklist kích hoạt Tiếng Nga (`ru`) cho Phase 2

Khung `RussianAdapter` đã được chuẩn bị sẵn trong `backend/app/services/nlp/russian.py`. Để kích hoạt đầy đủ trong Phase 2:

1. Đổi `enabled = True` trong `RussianAdapter` (`backend/app/services/nlp/russian.py`).
2. Kiểm tra quy tắc tách câu tiếng Nga (viết tắt `т.д.`, `т.п.`, `г.`, `ул.`) và chuẩn hoá chữ `ё` → `е` khi đối chiếu lemma nếu cần.
3. Mở rộng `grammar_meta_json` trong prompt LLM cho tiếng Nga:
   - `gender`: `masc` | `fem` | `neut` (cho danh từ)
   - `aspect`: `impf` | `pf` + `aspect_pair` (cho động từ chưa hoàn thành / hoàn thành thể)
   - `stress_word`: dạng từ có dấu trọng âm (`молоко́`) lưu vào `display_form` hoặc `ipa`.
4. Kiểm tra giọng đọc `edge-tts` (`ru-RU-SvetlanaNeural` / `ru-RU-DmitryNeural`) và fallback `ru-RU` trên Web Speech API ở frontend.
