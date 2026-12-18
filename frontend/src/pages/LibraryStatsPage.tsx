import { useCallback, useEffect, useRef, useState } from "react";
import { Download, Flame, Pencil, Search, Trophy, Volume2, X } from "lucide-react";
import { api } from "../api/client";
import type { SrsStats, VocabBankItem, VocabStatus } from "../types";
import { playVocabAudio } from "../utils/audio";
import { cefrBadgeClass } from "../utils/format";
import { VocabEditModal } from "../components/VocabEditModal";

export function LibraryStatsPage() {
  const [stats, setStats] = useState<SrsStats | null>(null);
  const [items, setItems] = useState<VocabBankItem[]>([]);
  const [statusFilter, setStatusFilter] = useState("");
  const [cefrFilter, setCefrFilter] = useState("");
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [statsError, setStatsError] = useState<string | null>(null);
  const [vocabError, setVocabError] = useState<string | null>(null);
  const [banner, setBanner] = useState<string | null>(null);
  const [updatingId, setUpdatingId] = useState<number | null>(null);
  const [editingVocab, setEditingVocab] = useState<VocabBankItem | null>(null);
  const statsAbortRef = useRef<AbortController | null>(null);
  const statsReqIdRef = useRef(0);
  const vocabAbortRef = useRef<AbortController | null>(null);
  const vocabReqIdRef = useRef(0);

  const loadStats = useCallback(async () => {
    statsAbortRef.current?.abort();
    const controller = new AbortController();
    statsAbortRef.current = controller;
    const reqId = ++statsReqIdRef.current;

    setStatsError(null);
    try {
      const s = await api.getSrsStats(controller.signal);
      if (reqId !== statsReqIdRef.current) return;
      setStats(s);
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") return;
      if (reqId !== statsReqIdRef.current) return;
      setStatsError(
        err instanceof Error
          ? err.message
          : "Không thể tải thống kê ôn tập."
      );
    }
  }, []);

  const loadVocabBank = useCallback(async () => {
    vocabAbortRef.current?.abort();
    const controller = new AbortController();
    vocabAbortRef.current = controller;
    const reqId = ++vocabReqIdRef.current;

    setLoading(true);
    setVocabError(null);
    try {
      const v = await api.listVocabBank(
        {
          status: statusFilter || undefined,
          cefr: cefrFilter || undefined,
          q: search.trim() || undefined,
          limit: 500,
        },
        controller.signal
      );
      if (reqId !== vocabReqIdRef.current) return;
      setItems(v);
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") return;
      if (reqId !== vocabReqIdRef.current) return;
      setVocabError(
        err instanceof Error
          ? err.message
          : "Không thể tải kho từ vựng."
      );
    } finally {
      if (reqId === vocabReqIdRef.current) {
        setLoading(false);
      }
    }
  }, [statusFilter, cefrFilter, search]);

  useEffect(() => {
    void loadStats();
    return () => {
      statsAbortRef.current?.abort();
    };
  }, [loadStats]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadVocabBank();
    }, 150);
    return () => {
      clearTimeout(timer);
      vocabAbortRef.current?.abort();
    };
  }, [loadVocabBank]);

  const handleStatusChange = async (vocabId: number, status: VocabStatus) => {
    setUpdatingId(vocabId);
    setVocabError(null);
    try {
      await api.triageVocab([vocabId], status);
      await Promise.all([loadStats(), loadVocabBank()]);
    } catch (err) {
      setVocabError(
        err instanceof Error ? err.message : "Không thể cập nhật trạng thái từ vựng."
      );
    } finally {
      setUpdatingId(null);
    }
  };

  const maxDaily = stats
    ? Math.max(1, ...stats.daily_reviews.map((d) => d.count))
    : 1;

  const currentStreak = stats?.current_streak_days ?? 0;
  const longestStreak = stats?.longest_streak_days ?? 0;
  const exportStatus = statusFilter || "all";
  const exportHref = `/api/export/csv?status=${encodeURIComponent(exportStatus)}`;
  const exportLabel =
    statusFilter === "learning"
      ? "Xuất CSV (Đang học)"
      : statusFilter === "known"
      ? "Xuất CSV (Đã biết)"
      : statusFilter === "new"
      ? "Xuất CSV (Mới)"
      : statusFilter === "ignored"
      ? "Xuất CSV (Bỏ qua)"
      : "Xuất CSV (Tất cả)";

  return (
    <div className="space-y-6">
      {statsError && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
          <span>{statsError}</span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void loadStats()}
              className="rounded-lg bg-rose-600 px-3 py-1 text-xs font-semibold text-white hover:bg-rose-700"
            >
              Thử lại
            </button>
            <button
              type="button"
              onClick={() => setStatsError(null)}
              aria-label="Đóng thông báo lỗi thống kê"
              className="rounded p-1 text-rose-500 hover:bg-rose-100"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

      {vocabError && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
          <span>{vocabError}</span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void loadVocabBank()}
              className="rounded-lg bg-rose-600 px-3 py-1 text-xs font-semibold text-white hover:bg-rose-700"
            >
              Thử lại
            </button>
            <button
              type="button"
              onClick={() => setVocabError(null)}
              aria-label="Đóng thông báo lỗi kho từ vựng"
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

      {stats && (
        <>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <p className="text-xs font-medium text-slate-500">Cần ôn hôm nay</p>
              <p className="mt-1 text-2xl font-bold text-indigo-600">{stats.due_now}</p>
              <p className="mt-1 text-xs text-slate-400">
                Đã ôn hôm nay: {stats.reviewed_today} lượt
              </p>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <p className="text-xs font-medium text-slate-500">Từ đang học (SRS)</p>
              <p className="mt-1 text-2xl font-bold text-slate-900">{stats.vocab_learning}</p>
              <p className="mt-1 text-xs text-slate-400">
                Tổng thẻ SRS: {stats.total_cards}
              </p>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <p className="text-xs font-medium text-slate-500">Từ đã biết</p>
              <p className="mt-1 text-2xl font-bold text-emerald-600">{stats.vocab_known}</p>
              <p className="mt-1 text-xs text-slate-400">
                Tổng kho từ: {stats.vocab_total}
              </p>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <p className="text-xs font-medium text-slate-500">Tỷ lệ ghi nhớ</p>
              <p className="mt-1 text-2xl font-bold text-sky-600">{stats.retention_rate}%</p>
              <p className="mt-1 text-xs text-slate-400">Dựa trên ReviewLog FSRS</p>
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="flex items-center justify-between rounded-2xl border border-amber-200 bg-gradient-to-br from-amber-50 to-orange-50/70 p-5 shadow-sm">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-amber-700">
                  Chuỗi học hiện tại
                </p>
                <p className="mt-1 text-2xl font-bold text-amber-900">
                  {currentStreak} ngày
                </p>
                <p className="mt-1 text-xs text-amber-700/80">
                  {currentStreak > 0
                    ? "Tiếp tục duy trì ôn tập mỗi ngày nhé!"
                    : "Ôn ít nhất 1 thẻ hôm nay để bắt đầu chuỗi ngày."}
                </p>
              </div>
              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-amber-100 text-amber-600">
                <Flame className="h-6 w-6" />
              </div>
            </div>

            <div className="flex items-center justify-between rounded-2xl border border-indigo-200 bg-gradient-to-br from-indigo-50 to-sky-50/70 p-5 shadow-sm">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-indigo-700">
                  Kỷ lục chuỗi dài nhất
                </p>
                <p className="mt-1 text-2xl font-bold text-indigo-950">
                  {longestStreak} ngày
                </p>
                <p className="mt-1 text-xs text-indigo-700/80">
                  Thành tích liên tiếp cao nhất từ trước đến nay
                </p>
              </div>
              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-indigo-100 text-indigo-600">
                <Trophy className="h-6 w-6" />
              </div>
            </div>
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <h3 className="text-sm font-semibold text-slate-900">
                Lượt ôn tập 14 ngày gần nhất
              </h3>
              <div className="mt-4 flex h-32 items-end gap-1.5">
                {stats.daily_reviews.map((pt) => (
                  <div key={pt.date} className="flex flex-1 flex-col items-center gap-1">
                    <div
                      className={`w-full rounded-t transition-all ${
                        pt.count === 0 ? "bg-slate-200" : "bg-indigo-500/85"
                      }`}
                      style={{
                        height:
                          pt.count === 0
                            ? "4px"
                            : `${Math.max(4, Math.round((pt.count / maxDaily) * 100))}%`,
                      }}
                      title={`${pt.date}: ${pt.count} lượt`}
                    />
                    <span className="text-[10px] text-slate-400">
                      {pt.date.slice(8)}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <h3 className="text-sm font-semibold text-slate-900">
                Phân bố từ vựng theo CEFR
              </h3>
              <div className="mt-4 space-y-2.5">
                {["A1", "A2", "B1", "B2", "C1", "C2"].map((lvl) => {
                  const count = stats.cefr_breakdown[lvl] ?? 0;
                  const pct = stats.vocab_total
                    ? Math.round((count / stats.vocab_total) * 100)
                    : 0;
                  return (
                    <div key={lvl} className="flex items-center gap-3 text-xs">
                      <span className="w-7 font-semibold text-slate-700">{lvl}</span>
                      <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-slate-100">
                        <div
                          className="h-full rounded-full bg-indigo-500"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                      <span className="w-12 text-right text-slate-500">{count}</span>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </>
      )}

      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
          <div>
            <h3 className="text-base font-semibold text-slate-900">
              Kho từ vựng ({items.length})
            </h3>
            {items.length >= 500 && (
              <p className="mt-0.5 text-xs text-amber-700">
                Đang hiển thị tối đa 500 từ gần nhất. Hãy dùng tìm kiếm hoặc bộ lọc để thu hẹp kết quả.
              </p>
            )}
          </div>
          <a
            href={exportHref}
            className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-100"
          >
            <Download className="h-3.5 w-3.5" />
            {exportLabel}
          </a>
        </div>

        <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
          <div className="relative w-full sm:min-w-[200px] sm:flex-1">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Tìm từ vựng hoặc nghĩa..."
              className="w-full rounded-lg border border-slate-300 py-1.5 pl-9 pr-3 text-sm focus:border-indigo-500 focus:outline-none"
            />
          </div>
          <div className="grid grid-cols-2 gap-2 sm:flex sm:items-center sm:gap-3">
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm"
            >
              <option value="">Mọi trạng thái</option>
              <option value="learning">Đang học (SRS)</option>
              <option value="known">Đã biết</option>
              <option value="new">Mới</option>
              <option value="ignored">Bỏ qua</option>
            </select>
            <select
              value={cefrFilter}
              onChange={(e) => setCefrFilter(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm"
            >
              <option value="">Mọi CEFR</option>
              {["A1", "A2", "B1", "B2", "C1", "C2"].map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="mt-4">
          {loading ? (
            <p className="py-6 text-center text-sm text-slate-500">Đang tải...</p>
          ) : items.length === 0 ? (
            <p className="py-8 text-center text-sm text-slate-500">
              Chưa có từ vựng nào phù hợp.
            </p>
          ) : (
            <>
              {/* Mobile card view */}
              <div className="space-y-3 sm:hidden">
                {items.map((item) => (
                  <div
                    key={item.vocab_id}
                    className="rounded-xl border border-slate-200 p-3.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-semibold text-slate-900">
                            {item.display_form}
                          </span>
                          <span
                            className={`rounded border px-1.5 py-0.5 text-[11px] font-semibold ${cefrBadgeClass(
                              item.cefr_level
                            )}`}
                          >
                            {item.cefr_level}
                          </span>
                          {item.pos && (
                            <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px] text-slate-600">
                              {item.pos}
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
                            aria-label="Nghe phát âm"
                            className="p-1 text-indigo-500 hover:text-indigo-700"
                          >
                            <Volume2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                        {item.ipa && (
                          <div className="font-mono text-xs text-slate-400">
                            {item.ipa}
                          </div>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => setEditingVocab(item)}
                        className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-slate-200 px-2 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                      >
                        <Pencil className="h-3 w-3" />
                        Sửa
                      </button>
                    </div>

                    <div className="mt-2 text-sm text-slate-800">
                      {item.meaning_vi || "—"}
                    </div>
                    {item.example_sentence && (
                      <div className="mt-1 text-xs text-slate-500 line-clamp-2">
                        {item.example_sentence}
                      </div>
                    )}

                    <div className="mt-3 flex justify-end">
                      <select
                        value={item.status}
                        disabled={updatingId === item.vocab_id}
                        onChange={(e) =>
                          void handleStatusChange(
                            item.vocab_id,
                            e.target.value as VocabStatus
                          )
                        }
                        className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium disabled:opacity-50"
                      >
                        <option value="new">Mới</option>
                        <option value="learning">Đang học</option>
                        <option value="known">Đã biết</option>
                        <option value="ignored">Bỏ qua</option>
                      </select>
                    </div>
                  </div>
                ))}
              </div>

              {/* Desktop table view */}
              <div className="hidden overflow-x-auto sm:block">
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 text-xs uppercase text-slate-500">
                      <th className="py-2 pr-3">Từ vựng</th>
                      <th className="py-2 pr-3">CEFR</th>
                      <th className="py-2 pr-3">Nghĩa & Ví dụ</th>
                      <th className="py-2 text-right">Thao tác</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {items.map((item) => (
                      <tr key={item.vocab_id} className="hover:bg-slate-50/70">
                        <td className="py-3 pr-3 align-top">
                          <div className="flex items-center gap-1.5 font-semibold text-slate-900">
                            {item.display_form}
                            {item.pos && (
                              <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px] font-medium text-slate-600">
                                {item.pos}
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
                              aria-label="Nghe phát âm"
                              className="text-indigo-500 hover:text-indigo-700"
                            >
                              <Volume2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                          {item.ipa && (
                            <div className="font-mono text-xs text-slate-400">
                              {item.ipa}
                            </div>
                          )}
                        </td>
                        <td className="py-3 pr-3 align-top">
                          <span
                            className={`rounded border px-1.5 py-0.5 text-xs font-semibold ${cefrBadgeClass(
                              item.cefr_level
                            )}`}
                          >
                            {item.cefr_level}
                          </span>
                        </td>
                        <td className="py-3 pr-3 align-top">
                          <div className="text-slate-800">
                            {item.meaning_vi || "—"}
                          </div>
                          {item.meaning_en && (
                            <div className="text-xs text-slate-500">
                              {item.meaning_en}
                            </div>
                          )}
                          {item.example_sentence && (
                            <div className="mt-1 text-xs text-slate-500 line-clamp-2">
                              {item.example_sentence}
                            </div>
                          )}
                          {item.collocations.length > 0 && (
                            <div className="mt-1.5 flex flex-wrap gap-1">
                              {item.collocations.map((col) => (
                                <span
                                  key={col}
                                  className="rounded-full bg-indigo-50 px-2 py-0.5 text-[11px] text-indigo-700"
                                >
                                  {col}
                                </span>
                              ))}
                            </div>
                          )}
                        </td>
                        <td className="py-3 text-right align-top">
                          <div className="inline-flex items-center justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => setEditingVocab(item)}
                              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                              title="Chỉnh sửa thông tin từ vựng"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                              Sửa
                            </button>
                            <select
                              value={item.status}
                              disabled={updatingId === item.vocab_id}
                              onChange={(e) =>
                                void handleStatusChange(
                                  item.vocab_id,
                                  e.target.value as VocabStatus
                                )
                              }
                              className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs font-medium disabled:opacity-50"
                            >
                              <option value="new">Mới</option>
                              <option value="learning">Đang học</option>
                              <option value="known">Đã biết</option>
                              <option value="ignored">Bỏ qua</option>
                            </select>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      </section>

      {editingVocab && (
        <VocabEditModal
          vocab={editingVocab}
          onClose={() => setEditingVocab(null)}
          onSaved={async (updated) => {
            setBanner(`Đã cập nhật thông tin từ "${updated.display_form}".`);
            await loadVocabBank();
          }}
        />
      )}
    </div>
  );
}
