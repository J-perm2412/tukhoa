# TuKhoa — Lọc Từ Vựng Ngoại Ngữ Từ Tài Liệu & Ôn Tập SRS

Ứng dụng web chạy cục bộ (local-first) giúp trích xuất từ vựng đáng học từ tài liệu (`.pdf`, `.docx`, `.txt`, `.srt`, hoặc dán văn bản), làm giàu nghĩa theo đúng ngữ cảnh câu gốc bằng AI/NLP và tạo bài tập lặp lại ngắt quãng (**FSRS**).

## Tính năng Phase 1 (MVP)

- **Nhập tài liệu đa định dạng**: PDF (PyMuPDF), DOCX, SRT phụ đề, TXT/MD hoặc dán văn bản trực tiếp; giữ nguyên câu gốc và số trang.
- **Lọc & xếp hạng từ vựng thông minh (Hybrid NLP + LLM)**:
  - Tiền xử lý cục bộ 0 chi phí API: tách câu, lemmatization (`simplemma`), loại stopwords, chấm điểm CEFR (`A1`–`C2`) qua `wordfreq`, tự động nhận diện từ đã đánh dấu **Đã biết**.
  - Kiến trúc `LanguageAdapter` đa ngôn ngữ: đã kích hoạt đầy đủ **Tiếng Anh (`en`)**, có sẵn khung chờ kích hoạt cho **Tiếng Nga (`ru`)**.
  - Làm giàu theo batch bằng **Gemini**, **OpenAI / Ollama**, hoặc chế độ **Offline Fallback** (vẫn học bình thường kể cả khi chưa nhập API key).
- **Duyệt từ (Triage)**: Lọc theo CEFR, trạng thái (`Mới`, `Đang học`, `Đã biết`, `Bỏ qua`), chọn hàng loạt để dịch ngữ cảnh hoặc thêm vào SRS.
- **Phòng ôn tập FSRS**:
  - Hỗ trợ 2 dạng thẻ cho mỗi từ: **Flashcard** (từ + phát âm + câu ngữ cảnh) và **Cloze** (điền từ vào câu gốc).
  - Thuật toán **FSRS** dự đoán chính xác khoảng thời gian ôn tiếp theo (`Quên`, `Khó`, `Tốt`, `Dễ`) + phím tắt (`Space`, `1`–`4`).
  - Phát âm bằng **Edge-TTS** (cache file `.mp3` cục bộ) và tự fallback sang Web Speech API của trình duyệt khi offline.
- **Kho từ, Thống kê & Xuất Anki**: Biểu đồ 14 ngày, phân bố CEFR, tỷ lệ nhớ và xuất CSV UTF-8 BOM cho Anki/Excel.

---

## Yêu cầu môi trường

- **Python 3.12+**
- **Node.js 20+** (trên Windows nếu PowerShell chặn `npm.ps1`, dùng `npm.cmd` và `npx.cmd`)

---

## Cài đặt & Chạy trên Windows PowerShell

### 1. Backend (FastAPI + SQLite)

```powershell
cd d:\project\tukhoa\backend
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
```

Tuỳ chọn: tạo file `.env` trong `d:\project\tukhoa\backend\.env` (hoặc cấu hình trực tiếp trên giao diện **Cài đặt** trong app):

```env
LLM_PROVIDER=gemini
GEMINI_API_KEY=your_gemini_api_key_here
LLM_MODEL=gemini-3.5-flash-lite
```

### Cấu hình Google Gemini API miễn phí (Free Tier)

- **Trạng thái `gemini-2.5-flash`**: Đã được Google đánh dấu **deprecated từ ngày 01/12/2026** và gỡ khỏi danh sách chọn mới trên Google AI Studio. Các request cũ gửi vào `gemini-2.5-flash` được tự động định tuyến sang `gemini-3.5-flash-lite`, đồng thời tham số `temperature` đã bị loại bỏ trên các model Gemini 3.5+/4.
- **Tạo API key miễn phí (\$0, không cần thẻ tín dụng)**: Truy cập [Google AI Studio](https://aistudio.google.com/apikey) → tạo API key rồi dán vào `.env` hoặc mục **Cài đặt** trên giao diện web.
- **Các model Gemini Free Tier khuyên dùng trong TuKhoa**:
  - `gemini-3.5-flash-lite` *(mặc định)* — phản hồi nhanh, chịu tải batch từ vựng tốt, tối ưu nhất cho lọc & dịch ngữ cảnh hàng loạt.
  - `gemini-3.8-flash` — suy luận sắc bén hơn khi gặp câu học thuật/văn học phức tạp.
  - `gemini-4-hydrogen` — model thế hệ Gemini 4 có hỗ trợ Free Tier.
- **Lưu ý giới hạn Free Tier**: Google áp dụng hạn mức động theo project trên 3 chiều **RPM** (request/phút), **TPM** (token/phút) và **RPD** (request/ngày, reset lúc nửa đêm giờ Thái Bình Dương) — bạn có thể xem quota trực tiếp trong dashboard của Google AI Studio. Trên gói Free Tier, Google có thể dùng dữ liệu prompt/phản hồi để cải thiện sản phẩm, vì vậy không nên gửi tài liệu nội bộ nhạy cảm (hoặc dùng **Ollama local** qua tuỳ chọn OpenAI-compatible).

Chạy backend server:

```powershell
cd d:\project\tukhoa\backend
.\.venv\Scripts\uvicorn.exe app.main:app --reload --port 8000
```

### 2. Frontend (React + Vite + TypeScript)

Mở terminal mới:

```powershell
cd d:\project\tukhoa\frontend
npm.cmd install
npm.cmd run dev
```

Mở trình duyệt tại: `http://localhost:5173`

---

## Chạy kiểm thử (Tests)

```powershell
cd d:\project\tukhoa\backend
.\.venv\Scripts\pytest.exe -v
```

Build production cho frontend:

```powershell
cd d:\project\tukhoa\frontend
npm.cmd run build
```
