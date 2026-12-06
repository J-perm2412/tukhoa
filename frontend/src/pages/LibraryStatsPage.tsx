import { useCallback, useEffect, useState } from "react";
import { Download, Search, Volume2 } from "lucide-react";
import { api } from "../api/client";
import type { SrsStats, VocabBankItem, VocabStatus } from "../types";
import { playVocabAudio } from "../utils/audio";
import { cefrBadgeClass } from "../utils/format";

export function LibraryStatsPage() {
  const [stats, setStats] = useState<SrsStats | null>(null);
  const [items, setItems] = useState<VocabBankItem[]>([]);
  const [statusFilter, setStatusFilter] = useState("");
  const [cefrFilter, setCefrFilter] = useState("");
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [s, v] = await Promise.all([
        api.getSrsStats(),
        api.listVocabBank({
          status: statusFilter || undefined,
          cefr: cefrFilter || undefined,
          q: search.trim() || undefined,
        }),
      ]);
      setStats(s);
      setItems(v);
    } finally {
      setLoading(false);
    }
  }, [statusFilter, cefrFilter, search]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadAll();
    }, 150);
    return () => clearTimeout(timer);
  }, [loadAll]);

  const handleStatusChange = async (vocabId: number, status: VocabStatus) => {
    await api.triageVocab([vocabId], status);
    await loadAll();
  };

  const maxDaily = stats
    ? Math.max(1, ...stats.daily_reviews.map((d) => d.count))
    : 1;

  return (
    <div className="space-y-6">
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

          <div className="grid gap-4 lg:grid-cols-2">
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <h3 className="text-sm font-semibold text-slate-900">
                Lượt ôn tập 14 ngày gần nhất
              </h3>
              <div className="mt-4 flex h-32 items-end gap-1.5">
                {stats.daily_reviews.map((pt) => (
                  <div key={pt.date} className="flex flex-1 flex-col items-center gap-1">
                    <div
                      className="w-full rounded-t bg-indigo-500/85 transition-all"
                      style={{
                        height: `${Math.max(4, Math.round((pt.count / maxDaily) * 100))}%`,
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

      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
          <h3 className="text-base font-semibold text-slate-900">
            Kho từ vựng ({items.length})
          </h3>
          <a
            href="/api/export/csv"
            className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-100"
          >
            <Download className="h-3.5 w-3.5" />
            Xuất CSV cho Anki
          </a>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-3">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Tìm từ vựng hoặc nghĩa..."
              className="w-full rounded-lg border border-slate-300 py-1.5 pl-9 pr-3 text-sm focus:border-indigo-500 focus:outline-none"
            />
          </div>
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

        <div className="mt-4 overflow-x-auto">
          {loading ? (
            <p className="py-6 text-center text-sm text-slate-500">Đang tải...</p>
          ) : items.length === 0 ? (
            <p className="py-8 text-center text-sm text-slate-500">
              Chưa có từ vựng nào phù hợp.
            </p>
          ) : (
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-xs uppercase text-slate-500">
                  <th className="py-2 pr-3">Từ vựng</th>
                  <th className="py-2 pr-3">CEFR</th>
                  <th className="py-2 pr-3">Nghĩa & Ví dụ</th>
                  <th className="py-2 text-right">Trạng thái</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {items.map((item) => (
                  <tr key={item.vocab_id} className="hover:bg-slate-50/70">
                    <td className="py-3 pr-3 align-top">
                      <div className="flex items-center gap-1.5 font-semibold text-slate-900">
                        {item.display_form}
                        <button
                          type="button"
                          onClick={() =>
                            void playVocabAudio(
                              item.vocab_id,
                              item.display_form,
                              item.language
                            )
                          }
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
                      {item.example_sentence && (
                        <div className="mt-1 text-xs text-slate-500 line-clamp-2">
                          {item.example_sentence}
                        </div>
                      )}
                    </td>
                    <td className="py-3 text-right align-top">
                      <select
                        value={item.status}
                        onChange={(e) =>
                          void handleStatusChange(
                            item.vocab_id,
                            e.target.value as VocabStatus
                          )
                        }
                        className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs font-medium"
                      >
                        <option value="new">Mới</option>
                        <option value="learning">Đang học</option>
                        <option value="known">Đã biết</option>
                        <option value="ignored">Bỏ qua</option>
                      </select>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </section>
    </div>
  );
}
