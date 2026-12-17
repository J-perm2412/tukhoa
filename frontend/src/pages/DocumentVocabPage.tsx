import { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  Check,
  PlusCircle,
  Search,
  Sparkles,
  Volume2,
  XCircle,
  AlertTriangle,
  Pencil,
  X,
} from "lucide-react";
import { api } from "../api/client";
import type { DocumentDetail, SettingsOut, VocabOccurrence, VocabStatus } from "../types";
import { playVocabAudio } from "../utils/audio";
import { cefrBadgeClass, highlightWord } from "../utils/format";
import { VocabEditModal } from "../components/VocabEditModal";

interface Props {
  documentId: number;
  settings: SettingsOut | null;
  onBack: () => void;
  onOpenSettings: () => void;
  onGoStudy: () => void;
}

const CEFR_OPTIONS = ["", "A1", "A2", "B1", "B2", "C1", "C2"];
const STATUS_TABS: { value: string; label: string }[] = [
  { value: "new", label: "Mới (Cần duyệt)" },
  { value: "learning", label: "Đang học (SRS)" },
  { value: "known", label: "Đã biết" },
  { value: "ignored", label: "Bỏ qua" },
  { value: "all", label: "Tất cả" },
];

export function DocumentVocabPage({
  documentId,
  settings,
  onBack,
  onOpenSettings,
  onGoStudy,
}: Props) {
  const [detail, setDetail] = useState<DocumentDetail | null>(null);
  const [statusFilter, setStatusFilter] = useState<string>("new");
  const [cefrFilter, setCefrFilter] = useState<string>("");
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState("priority");
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [banner, setBanner] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editingVocab, setEditingVocab] = useState<VocabOccurrence | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const requestIdRef = useRef(0);

  const loadDetail = useCallback(async () => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const reqId = ++requestIdRef.current;

    setLoading(true);
    setError(null);
    try {
      const data = await api.getDocumentDetail(
        documentId,
        {
          status: statusFilter,
          cefr: cefrFilter || undefined,
          q: search.trim() || undefined,
          sort,
        },
        controller.signal
      );
      if (reqId !== requestIdRef.current) return;
      setDetail(data);
      setSelectedIds([]);
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") return;
      if (reqId !== requestIdRef.current) return;
      setError(err instanceof Error ? err.message : "Không thể tải chi tiết tài liệu.");
    } finally {
      if (reqId === requestIdRef.current) {
        setLoading(false);
      }
    }
  }, [documentId, statusFilter, cefrFilter, search, sort]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadDetail();
    }, 150);
    return () => {
      clearTimeout(timer);
      abortRef.current?.abort();
    };
  }, [loadDetail]);

  const toggleId = (id: number) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const selectAllVisible = () => {
    if (!detail) return;
    const allIds = detail.vocab.map((v) => v.vocab_id);
    if (selectedIds.length === allIds.length) {
      setSelectedIds([]);
    } else {
      setSelectedIds(allIds);
    }
  };

  const handleBulkEnrich = async (ids: number[]) => {
    if (ids.length === 0) return;
    setBusy(true);
    setBanner(null);
    setError(null);
    try {
      const res = await api.enrichVocab(ids, documentId);
      setBanner(
        res.warning ||
          `Đã làm giàu ${res.enriched_count} từ bằng ${res.provider_used.toUpperCase()}.`
      );
      await loadDetail();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Lỗi làm giàu AI.");
    } finally {
      setBusy(false);
    }
  };

  const handleBulkTriage = async (ids: number[], status: VocabStatus) => {
    if (ids.length === 0) return;
    setBusy(true);
    setBanner(null);
    setError(null);
    try {
      const res = await api.triageVocab(ids, status, documentId);
      const label =
        status === "learning"
          ? `Đã thêm ${res.updated_count} từ vào SRS (tạo ${res.cards_created} thẻ mới).`
          : status === "known"
          ? `Đã đánh dấu ${res.updated_count} từ là Đã biết.`
          : `Đã cập nhật ${res.updated_count} từ.`;
      setBanner(label);
      await loadDetail();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Lỗi cập nhật trạng thái.");
    } finally {
      setBusy(false);
    }
  };

  const isLocalOpenAi = /localhost|127\.0\.0\.1/i.test(settings?.openai_base_url ?? "");
  const noAiKey =
    !settings ||
    settings.llm_provider === "fallback" ||
    (settings.llm_provider === "gemini" && !settings.has_gemini_key) ||
    (settings.llm_provider === "openai" && !settings.has_openai_key && !isLocalOpenAi);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-slate-900"
        >
          <ArrowLeft className="h-4 w-4" />
          Quay lại danh sách tài liệu
        </button>

        <button
          type="button"
          onClick={onGoStudy}
          className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-3.5 py-2 text-sm font-medium text-white shadow-sm hover:bg-emerald-700"
        >
          Vào phòng ôn tập SRS
        </button>
      </div>

      {detail && (
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="min-w-0">
              <h2 className="break-words text-xl font-bold text-slate-900">
                {detail.document.title}
              </h2>
              <p className="text-xs text-slate-500">
                Tổng {detail.document.vocab_total} từ trích xuất · Mới:{" "}
                {detail.document.vocab_new} · Đang học:{" "}
                {detail.document.vocab_learning} · Đã biết:{" "}
                {detail.document.vocab_known}
              </p>
            </div>
          </div>

          {noAiKey && (
            <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
              <div className="flex items-start gap-2 sm:items-center">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 sm:mt-0" />
                <span>
                  Chưa cấu hình AI key (đang chạy chế độ Offline Fallback). Bạn vẫn tạo thẻ SRS bình thường, hoặc thêm Gemini/OpenAI key để dịch ngữ cảnh tự động.
                </span>
              </div>
              <button
                type="button"
                onClick={onOpenSettings}
                className="rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-700"
              >
                Mở Cài đặt AI
              </button>
            </div>
          )}

          <div className="mt-4 flex flex-wrap items-center gap-2 border-b border-slate-100 pb-4">
            {STATUS_TABS.map((t) => (
              <button
                key={t.value}
                type="button"
                onClick={() => setStatusFilter(t.value)}
                className={`rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                  statusFilter === t.value
                    ? "bg-indigo-600 text-white"
                    : "bg-slate-100 text-slate-700 hover:bg-slate-200"
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative w-full sm:w-56">
                <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Tìm từ hoặc câu..."
                  className="w-full rounded-lg border border-slate-300 py-1.5 pl-9 pr-3 text-sm focus:border-indigo-500 focus:outline-none"
                />
              </div>
              <div className="flex flex-wrap items-center gap-1">
                {CEFR_OPTIONS.map((lvl) => (
                  <button
                    key={lvl || "all"}
                    type="button"
                    onClick={() => setCefrFilter(lvl)}
                    className={`rounded-md border px-2 py-1 text-xs font-medium ${
                      cefrFilter === lvl
                        ? "border-indigo-600 bg-indigo-50 text-indigo-700"
                        : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                    }`}
                  >
                    {lvl || "Mọi CEFR"}
                  </button>
                ))}
              </div>
            </div>

            <select
              value={sort}
              onChange={(e) => setSort(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 sm:w-auto"
            >
              <option value="priority">Ưu tiên đáng học nhất</option>
              <option value="frequency">Tần suất xuất hiện</option>
              <option value="alpha">Theo bảng chữ cái</option>
            </select>
          </div>
        </div>
      )}

      {error && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
          <span>{error}</span>
          <div className="flex items-center gap-2">
            {!detail && (
              <button
                type="button"
                onClick={() => void loadDetail()}
                className="rounded-lg bg-rose-600 px-3 py-1 text-xs font-semibold text-white hover:bg-rose-700"
              >
                Thử lại
              </button>
            )}
            <button
              type="button"
              onClick={() => setError(null)}
              aria-label="Đóng thông báo lỗi"
              className="rounded p-1 text-rose-500 hover:bg-rose-100"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

      {banner && (
        <div className="flex items-center justify-between gap-2 rounded-xl border border-indigo-200 bg-indigo-50 px-4 py-3 text-sm text-indigo-800">
          <span>{banner}</span>
          <button
            type="button"
            onClick={() => setBanner(null)}
            aria-label="Đóng thông báo"
            className="rounded p-1 text-indigo-500 hover:bg-indigo-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {detail && detail.vocab.length > 0 && (
        <div className="sticky top-2 z-10 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white/95 px-4 py-3 shadow-sm backdrop-blur">
          <label className="flex cursor-pointer items-center gap-2 text-sm font-medium text-slate-700">
            <input
              type="checkbox"
              checked={
                detail.vocab.length > 0 &&
                selectedIds.length === detail.vocab.length
              }
              onChange={selectAllVisible}
              className="h-4 w-4 rounded border-slate-300 text-indigo-600"
            />
            Chọn tất cả ({selectedIds.length}/{detail.vocab.length})
          </label>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={selectedIds.length === 0 || busy}
              onClick={() => handleBulkEnrich(selectedIds)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-100 disabled:opacity-40"
            >
              <Sparkles className="h-3.5 w-3.5" />
              Làm giàu AI ({selectedIds.length})
            </button>
            <button
              type="button"
              disabled={selectedIds.length === 0 || busy}
              onClick={() => handleBulkTriage(selectedIds, "learning")}
              className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-40"
            >
              <PlusCircle className="h-3.5 w-3.5" />
              Thêm vào SRS
            </button>
            <button
              type="button"
              disabled={selectedIds.length === 0 || busy}
              onClick={() => handleBulkTriage(selectedIds, "known")}
              className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-700 hover:bg-emerald-100 disabled:opacity-40"
            >
              <Check className="h-3.5 w-3.5" />
              Đã biết
            </button>
          </div>
        </div>
      )}

      {loading ? (
        <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
          Đang tải danh sách từ vựng...
        </div>
      ) : !detail || detail.vocab.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-300 bg-white p-10 text-center text-sm text-slate-500">
          {error ? "Không thể hiển thị danh sách từ vựng." : "Không có từ vựng nào khớp với bộ lọc hiện tại."}
        </div>
      ) : (
        <div className="space-y-3">
          {detail.vocab.map((item) => {
            const checked = selectedIds.includes(item.vocab_id);
            const meaning = item.contextual_meaning_vi || item.meaning_vi;
            return (
              <div
                key={item.vocab_id}
                className={`rounded-xl border bg-white p-4 shadow-sm transition ${
                  checked ? "border-indigo-400 ring-1 ring-indigo-200" : "border-slate-200"
                }`}
              >
                <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-start">
                  <div className="flex min-w-0 flex-1 items-start gap-3">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleId(item.vocab_id)}
                      className="mt-1 h-4 w-4 shrink-0 rounded border-slate-300 text-indigo-600"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-lg font-bold text-slate-900">
                          {item.display_form}
                        </span>
                        {item.lemma !== item.display_form.toLowerCase() && (
                          <span className="text-xs text-slate-400">
                            (gốc: {item.lemma})
                          </span>
                        )}
                        {item.pos && (
                          <span className="rounded bg-slate-100 px-1.5 py-0.5 text-xs font-medium text-slate-600">
                            {item.pos}
                          </span>
                        )}
                        <span
                          className={`rounded border px-1.5 py-0.5 text-xs font-semibold ${cefrBadgeClass(
                            item.cefr_level
                          )}`}
                        >
                          {item.cefr_level}
                        </span>
                        {item.ipa && (
                          <span className="font-mono text-xs text-slate-500">
                            {item.ipa}
                          </span>
                        )}
                        <button
                          type="button"
                          onClick={() =>
                            void playVocabAudio(
                              item.vocab_id,
                              item.display_form,
                              item.language
                            )
                          }
                          title="Nghe phát âm"
                          className="rounded-full p-1 text-indigo-600 hover:bg-indigo-50"
                        >
                          <Volume2 className="h-4 w-4" />
                        </button>
                        <span className="text-xs text-slate-400">
                          ×{item.doc_frequency} trong tài liệu
                        </span>
                      </div>

                      {meaning ? (
                        <p className="mt-1 text-sm font-medium text-indigo-900">
                          {meaning}
                        </p>
                      ) : (
                        <p className="mt-1 text-xs italic text-slate-400">
                          Chưa dịch nghĩa — bấm "AI" hoặc "Sửa" để cập nhật nghĩa.
                        </p>
                      )}

                      {item.meaning_en && (
                        <p className="mt-0.5 text-xs text-slate-500">
                          {item.meaning_en}
                        </p>
                      )}

                      <p className="mt-2 rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-700">
                        {highlightWord(item.sentence_text, item.surface_form)}
                        <span className="ml-2 text-[11px] text-slate-400">
                          (Trang {item.page_no})
                        </span>
                      </p>

                      {item.usage_note && (
                        <p className="mt-1.5 text-xs text-slate-500">
                          Ghi chú: {item.usage_note}
                        </p>
                      )}

                      {item.collocations.length > 0 && (
                        <div className="mt-2 flex flex-wrap gap-1.5">
                          {item.collocations.map((c) => (
                            <span
                              key={c}
                              className="rounded-full bg-indigo-50 px-2.5 py-0.5 text-xs text-indigo-700"
                            >
                              {c}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="flex shrink-0 flex-wrap items-center gap-1.5 pl-7 sm:pl-0">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => setEditingVocab(item)}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                      title="Chỉnh sửa thông tin từ vựng"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                      Sửa
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleBulkEnrich([item.vocab_id])}
                      className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                      title="Làm giàu nghĩa ngữ cảnh"
                    >
                      AI
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        void handleBulkTriage([item.vocab_id], "learning")
                      }
                      className={`rounded-lg px-2.5 py-1.5 text-xs font-semibold ${
                        item.status === "learning"
                          ? "bg-indigo-100 text-indigo-700"
                          : "bg-indigo-600 text-white hover:bg-indigo-700"
                      }`}
                    >
                      + SRS
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleBulkTriage([item.vocab_id], "known")}
                      className="rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-xs font-medium text-emerald-700 hover:bg-emerald-100"
                      title="Đánh dấu đã biết"
                    >
                      Đã biết
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        void handleBulkTriage([item.vocab_id], "ignored")
                      }
                      className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                      title="Bỏ qua"
                    >
                      <XCircle className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {editingVocab && (
        <VocabEditModal
          vocab={editingVocab}
          onClose={() => setEditingVocab(null)}
          onSaved={async (updated) => {
            setBanner(`Đã cập nhật thông tin từ "${updated.display_form}".`);
            await loadDetail();
          }}
        />
      )}
    </div>
  );
}
