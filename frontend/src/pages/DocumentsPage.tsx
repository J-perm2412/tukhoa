import { useRef, useState, type FormEvent } from "react";
import { Upload, FileText, Trash2, ArrowRight, Sparkles, BookOpen, RefreshCw, X } from "lucide-react";
import type { DocumentSummary, LanguageInfo, SeedSamplesResponse } from "../types";

const MAX_FILE_SIZE_MB = 20;
const MAX_FILE_SIZE_BYTES = MAX_FILE_SIZE_MB * 1024 * 1024;
const ALLOWED_EXTENSIONS = [".pdf", ".docx", ".srt", ".txt", ".md"];

interface Props {
  documents: DocumentSummary[];
  languages: LanguageInfo[];
  loading: boolean;
  onRefresh: () => Promise<void>;
  onOpenDocument: (docId: number) => void;
  onUploadFile: (file: File, language: string, title?: string) => Promise<void>;
  onSubmitText: (title: string, text: string, language: string) => Promise<void>;
  onDeleteDocument: (docId: number) => Promise<void>;
  onSeedSamples: () => Promise<SeedSamplesResponse>;
}

export function DocumentsPage({
  documents,
  languages,
  loading,
  onRefresh,
  onOpenDocument,
  onUploadFile,
  onSubmitText,
  onDeleteDocument,
  onSeedSamples,
}: Props) {
  const [tab, setTab] = useState<"file" | "paste">("file");
  const [language, setLanguage] = useState("en");
  const [title, setTitle] = useState("");
  const [pasteText, setPasteText] = useState("");
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [dragging, setDragging] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [seeding, setSeeding] = useState(false);
  const [deletingId, setDeletingId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [listError, setListError] = useState<string | null>(null);
  const [seedBanner, setSeedBanner] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const validateAndSetFile = (file: File | null) => {
    if (!file) {
      setSelectedFile(null);
      return;
    }
    const dotIdx = file.name.lastIndexOf(".");
    const ext = dotIdx >= 0 ? file.name.slice(dotIdx).toLowerCase() : "";
    if (!ALLOWED_EXTENSIONS.includes(ext)) {
      setError(
        `Định dạng tệp "${file.name}" không được hỗ trợ. Chỉ chấp nhận: ${ALLOWED_EXTENSIONS.join(", ")}.`
      );
      setSelectedFile(null);
      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }
      return;
    }
    if (file.size > MAX_FILE_SIZE_BYTES) {
      const sizeMb = (file.size / (1024 * 1024)).toFixed(1);
      setError(
        `Tệp "${file.name}" có dung lượng ${sizeMb} MB, vượt quá giới hạn tối đa ${MAX_FILE_SIZE_MB} MB.`
      );
      setSelectedFile(null);
      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }
      return;
    }
    setError(null);
    setSelectedFile(file);
  };

  const handleFileSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedFile) return;
    if (selectedFile.size > MAX_FILE_SIZE_BYTES) {
      const sizeMb = (selectedFile.size / (1024 * 1024)).toFixed(1);
      setError(
        `Tệp "${selectedFile.name}" có dung lượng ${sizeMb} MB, vượt quá giới hạn tối đa ${MAX_FILE_SIZE_MB} MB.`
      );
      return;
    }
    setError(null);
    setSubmitting(true);
    try {
      await onUploadFile(selectedFile, language, title);
      setSelectedFile(null);
      setTitle("");
      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Không thể tải tài liệu.");
    } finally {
      setSubmitting(false);
    }
  };

  const handlePasteSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!pasteText.trim()) return;
    setError(null);
    setSubmitting(true);
    try {
      await onSubmitText(
        title.trim() || "Đoạn văn ngoại ngữ",
        pasteText,
        language
      );
      setPasteText("");
      setTitle("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Không thể xử lý văn bản.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async (doc: DocumentSummary) => {
    if (deletingId !== null) return;
    if (!window.confirm(`Bạn có chắc chắn muốn xoá tài liệu "${doc.title}"?`)) {
      return;
    }
    setListError(null);
    setDeletingId(doc.id);
    try {
      await onDeleteDocument(doc.id);
    } catch (err) {
      setListError(err instanceof Error ? err.message : "Không thể xoá tài liệu.");
    } finally {
      setDeletingId(null);
    }
  };

  const handleSeedSamples = async () => {
    if (seeding) return;
    setListError(null);
    setSeedBanner(null);
    setSeeding(true);
    try {
      const res = await onSeedSamples();
      if (res.documents_added > 0) {
        const skippedPart =
          res.documents_skipped > 0
            ? ` (bỏ qua ${res.documents_skipped} tài liệu đã có)`
            : "";
        setSeedBanner(
          `Đã nạp ${res.documents_added} tài liệu mẫu (Anh + Nga)${skippedPart} và tạo ${res.cards_created} thẻ SRS khởi động.`
        );
      } else if (res.cards_created > 0) {
        setSeedBanner(
          `Tất cả tài liệu mẫu đã có sẵn trong thư viện; đã bổ sung ${res.cards_created} thẻ SRS khởi động.`
        );
      } else {
        setSeedBanner("Tất cả tài liệu mẫu đã có sẵn trong thư viện.");
      }
      await onRefresh();
    } catch (err) {
      setListError(
        err instanceof Error ? err.message : "Không thể nạp bộ tài liệu mẫu."
      );
    } finally {
      setSeeding(false);
    }
  };

  return (
    <div className="space-y-8">
      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 pb-4">
          <div>
            <h2 className="text-lg font-semibold text-slate-900">
              Nhập tài liệu để lọc từ vựng
            </h2>
            <p className="text-sm text-slate-500">
              Hỗ trợ PDF, DOCX, phụ đề SRT, TXT/MD (tối đa {MAX_FILE_SIZE_MB} MB) hoặc dán trực tiếp đoạn văn bản.
            </p>
          </div>
          <div className="flex items-center gap-2 rounded-lg bg-slate-100 p-1">
            <button
              type="button"
              onClick={() => {
                setTab("file");
                setError(null);
              }}
              className={`rounded-md px-3 py-1.5 text-sm font-medium transition ${
                tab === "file"
                  ? "bg-white text-slate-900 shadow-sm"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              Tải file lên
            </button>
            <button
              type="button"
              onClick={() => {
                setTab("paste");
                setError(null);
              }}
              className={`rounded-md px-3 py-1.5 text-sm font-medium transition ${
                tab === "paste"
                  ? "bg-white text-slate-900 shadow-sm"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              Dán văn bản
            </button>
          </div>
        </div>

        <div className="mt-5 grid gap-4 sm:grid-cols-2">
          <div>
            <label className="block text-xs font-medium uppercase tracking-wide text-slate-500">
              Ngôn ngữ tài liệu
            </label>
            <select
              value={language}
              onChange={(e) => setLanguage(e.target.value)}
              className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
            >
              {languages.map((lang) => (
                <option key={lang.code} value={lang.code} disabled={!lang.enabled}>
                  {lang.name} {!lang.enabled ? `(${lang.note})` : ""}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium uppercase tracking-wide text-slate-500">
              Tên tài liệu (tuỳ chọn)
            </label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Ví dụ: Chapter 1 - Atomic Habits"
              className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
            />
          </div>
        </div>

        {error && (
          <div className="mt-4 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
            {error}
          </div>
        )}

        {tab === "file" ? (
          <form onSubmit={handleFileSubmit} className="mt-4 space-y-4">
            <label
              onDragOver={(e) => {
                e.preventDefault();
                setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragging(false);
                const file = e.dataTransfer.files?.[0] ?? null;
                validateAndSetFile(file);
              }}
              className={`flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed p-6 text-center transition sm:p-8 ${
                dragging
                  ? "border-indigo-500 bg-indigo-50/50"
                  : "border-slate-300 bg-slate-50/60 hover:border-indigo-400"
              }`}
            >
              <Upload className="h-8 w-8 text-indigo-500" />
              <p className="mt-2 break-all text-sm font-medium text-slate-800">
                {selectedFile
                  ? `Đã chọn: ${selectedFile.name} (${
                      selectedFile.size >= 1024 * 1024
                        ? `${(selectedFile.size / (1024 * 1024)).toFixed(2)} MB`
                        : `${Math.max(1, Math.round(selectedFile.size / 1024))} KB`
                    })`
                  : "Kéo thả file vào đây hoặc bấm để chọn"}
              </p>
              <p className="mt-1 text-xs text-slate-500">
                Định dạng hỗ trợ: .pdf, .docx, .srt, .txt, .md · Tối đa {MAX_FILE_SIZE_MB} MB
              </p>
              <input
                ref={fileInputRef}
                type="file"
                accept=".pdf,.docx,.srt,.txt,.md"
                className="hidden"
                onChange={(e) => validateAndSetFile(e.target.files?.[0] ?? null)}
              />
            </label>

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={!selectedFile || submitting}
                className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white shadow-sm transition hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto"
              >
                <Sparkles className="h-4 w-4" />
                {submitting ? "Đang phân tích & lọc từ..." : "Tải lên & Lọc từ vựng"}
              </button>
            </div>
          </form>
        ) : (
          <form onSubmit={handlePasteSubmit} className="mt-4 space-y-4">
            <textarea
              rows={6}
              value={pasteText}
              onChange={(e) => setPasteText(e.target.value)}
              placeholder="Dán bài báo, đoạn sách, transcript bài giảng ngoại ngữ (tiếng Anh, tiếng Nga...) vào đây..."
              className="w-full rounded-xl border border-slate-300 p-3 text-sm focus:border-indigo-500 focus:outline-none"
            />
            <div className="flex justify-end">
              <button
                type="submit"
                disabled={pasteText.trim().length < 10 || submitting}
                className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white shadow-sm transition hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto"
              >
                <Sparkles className="h-4 w-4" />
                {submitting ? "Đang phân tích..." : "Trích xuất từ vựng"}
              </button>
            </div>
          </form>
        )}
      </section>

      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-base font-semibold text-slate-900">
            Tài liệu đã nhập ({documents.length})
          </h3>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void handleSeedSamples()}
              disabled={seeding || loading}
              className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-700 transition hover:bg-indigo-100 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Sparkles className={`h-3.5 w-3.5 ${seeding ? "animate-pulse" : ""}`} />
              {seeding ? "Đang nạp bộ tài liệu mẫu..." : "Nạp bộ tài liệu mẫu (Anh + Nga)"}
            </button>
            <button
              type="button"
              onClick={() => void onRefresh()}
              disabled={loading || seeding}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50 disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
              Làm mới
            </button>
          </div>
        </div>

        {seedBanner && (
          <div className="flex items-center justify-between gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
            <span>{seedBanner}</span>
            <button
              type="button"
              onClick={() => setSeedBanner(null)}
              aria-label="Đóng thông báo nạp tài liệu mẫu"
              className="rounded p-1 text-emerald-600 hover:bg-emerald-100"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        )}

        {listError && (
          <div className="flex items-center justify-between gap-2 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
            <span>{listError}</span>
            <button
              type="button"
              onClick={() => setListError(null)}
              aria-label="Đóng thông báo lỗi"
              className="rounded p-1 text-rose-500 hover:bg-rose-100"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        )}

        {loading ? (
          <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
            Đang tải danh sách tài liệu...
          </div>
        ) : documents.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-300 bg-white p-8 text-center sm:p-10">
            <BookOpen className="mx-auto h-9 w-9 text-slate-400" />
            <p className="mt-2 text-sm font-medium text-slate-700">
              Chưa có tài liệu nào
            </p>
            <p className="mt-1 text-xs text-slate-500">
              Hãy tải một file PDF/DOCX/TXT hoặc dán một đoạn văn ngoại ngữ ở trên để bắt đầu.
            </p>
            <button
              type="button"
              onClick={() => void handleSeedSamples()}
              disabled={seeding}
              className="mt-4 inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white shadow-sm transition hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Sparkles className={`h-4 w-4 ${seeding ? "animate-pulse" : ""}`} />
              {seeding ? "Đang nạp bộ tài liệu mẫu..." : "Nạp bộ tài liệu mẫu (Anh + Nga)"}
            </button>
          </div>
        ) : (
          <div className="grid gap-4 md:grid-cols-2">
            {documents.map((doc) => (
              <div
                key={doc.id}
                className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-4 shadow-sm transition hover:border-indigo-300 sm:p-5"
              >
                <div>
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex min-w-0 items-start gap-3">
                      <div className="shrink-0 rounded-lg bg-indigo-50 p-2 text-indigo-600">
                        <FileText className="h-5 w-5" />
                      </div>
                      <div className="min-w-0">
                        <h4 className="font-semibold text-slate-900 line-clamp-1">
                          {doc.title}
                        </h4>
                        <p className="break-all text-xs text-slate-500">
                          {doc.filename} · {doc.source_type.toUpperCase()} · {doc.language.toUpperCase()} ·{" "}
                          {doc.word_count.toLocaleString()} từ
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={deletingId === doc.id}
                      onClick={() => void handleDelete(doc)}
                      title="Xoá tài liệu"
                      aria-label="Xoá tài liệu"
                      className="shrink-0 rounded-md p-1.5 text-slate-400 transition hover:bg-rose-50 hover:text-rose-600 disabled:opacity-40"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>

                  <div className="mt-4 grid grid-cols-3 gap-2 text-center">
                    <div className="rounded-lg bg-slate-50 p-2">
                      <div className="text-base font-semibold text-slate-800">
                        {doc.vocab_new}
                      </div>
                      <div className="text-[11px] text-slate-500">Từ mới</div>
                    </div>
                    <div className="rounded-lg bg-indigo-50/70 p-2">
                      <div className="text-base font-semibold text-indigo-700">
                        {doc.vocab_learning}
                      </div>
                      <div className="text-[11px] text-indigo-600">Đang học</div>
                    </div>
                    <div className="rounded-lg bg-emerald-50/70 p-2">
                      <div className="text-base font-semibold text-emerald-700">
                        {doc.vocab_known}
                      </div>
                      <div className="text-[11px] text-emerald-600">Đã biết</div>
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => onOpenDocument(doc.id)}
                  className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-lg border border-indigo-200 bg-indigo-50/60 px-3 py-2 text-sm font-medium text-indigo-700 transition hover:bg-indigo-100"
                >
                  Duyệt {doc.vocab_total} từ vựng
                  <ArrowRight className="h-4 w-4" />
                </button>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
