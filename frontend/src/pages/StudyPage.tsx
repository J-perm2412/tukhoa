import { useCallback, useEffect, useRef, useState } from "react";
import { Volume2, RotateCw, CheckCircle2, Eye } from "lucide-react";
import { api } from "../api/client";
import type { DueCard } from "../types";
import { playVocabAudio } from "../utils/audio";
import { cefrBadgeClass, highlightWord } from "../utils/format";

interface Props {
  onGoDocuments: () => void;
}

const RATINGS = [
  { rating: 1, label: "Quên", key: "1", cls: "bg-rose-50 text-rose-700 border-rose-200 hover:bg-rose-100" },
  { rating: 2, label: "Khó", key: "2", cls: "bg-amber-50 text-amber-800 border-amber-200 hover:bg-amber-100" },
  { rating: 3, label: "Tốt", key: "3", cls: "bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100" },
  { rating: 4, label: "Dễ", key: "4", cls: "bg-sky-50 text-sky-700 border-sky-200 hover:bg-sky-100" },
];

export function StudyPage({ onGoDocuments }: Props) {
  const [cards, setCards] = useState<DueCard[]>([]);
  const [dueTotal, setDueTotal] = useState(0);
  const [newRemaining, setNewRemaining] = useState(0);
  const [idx, setIdx] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [showContextFront, setShowContextFront] = useState(false);
  const [clozeInput, setClozeInput] = useState("");
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [completedCount, setCompletedCount] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const shownAtRef = useRef<number>(Date.now());

  const loadQueue = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.getDueCards(30);
      setCards(res.cards);
      setDueTotal(res.due_total);
      setNewRemaining(res.new_today_remaining);
      setIdx(0);
      setFlipped(false);
      setShowContextFront(false);
      setClozeInput("");
      shownAtRef.current = Date.now();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Không thể tải hàng đợi ôn tập.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadQueue();
  }, [loadQueue]);

  const current = cards[idx] ?? null;

  const handleRate = useCallback(
    async (rating: number) => {
      if (!current || submitting) return;
      setSubmitting(true);
      try {
        const elapsed = Math.max(0, Date.now() - shownAtRef.current);
        await api.reviewCard({
          card_id: current.card_id,
          rating,
          response_ms: elapsed,
        });
        setCompletedCount((c) => c + 1);
        const nextIdx = idx + 1;
        if (nextIdx >= cards.length) {
          await loadQueue();
        } else {
          setIdx(nextIdx);
          setFlipped(false);
          setShowContextFront(false);
          setClozeInput("");
          shownAtRef.current = Date.now();
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : "Không thể lưu kết quả ôn tập.");
      } finally {
        setSubmitting(false);
      }
    },
    [current, submitting, idx, cards.length, loadQueue]
  );

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!current) return;
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA")) {
        if (e.key === "Enter" && !flipped) {
          e.preventDefault();
          setFlipped(true);
        }
        return;
      }
      if (e.code === "Space") {
        e.preventDefault();
        setFlipped((f) => !f);
      } else if (flipped && ["1", "2", "3", "4"].includes(e.key)) {
        e.preventDefault();
        void handleRate(Number(e.key));
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [current, flipped, handleRate]);

  if (loading) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-12 text-center text-sm text-slate-500">
        Đang chuẩn bị phiên ôn tập FSRS...
      </div>
    );
  }

  if (error) {
    return (
      <div className="rounded-2xl border border-rose-200 bg-rose-50 p-6 text-sm text-rose-700">
        {error}
      </div>
    );
  }

  if (!current) {
    return (
      <div className="mx-auto max-w-xl rounded-2xl border border-slate-200 bg-white p-10 text-center shadow-sm">
        <CheckCircle2 className="mx-auto h-12 w-12 text-emerald-500" />
        <h2 className="mt-3 text-xl font-bold text-slate-900">
          Tuyệt vời! Bạn đã hoàn thành các thẻ đến hạn
        </h2>
        <p className="mt-2 text-sm text-slate-600">
          {completedCount > 0
            ? `Bạn vừa ôn xong ${completedCount} thẻ trong phiên này.`
            : "Hiện chưa có thẻ nào đến hạn ôn tập hoặc cần thêm từ mới từ tài liệu."}
        </p>
        <div className="mt-6 flex justify-center gap-3">
          <button
            type="button"
            onClick={() => void loadQueue()}
            className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            Kiểm tra lại
          </button>
          <button
            type="button"
            onClick={onGoDocuments}
            className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700"
          >
            Chọn thêm từ từ tài liệu
          </button>
        </div>
      </div>
    );
  }

  const expectedCloze = (current.prompt.surface_form || current.display_form).trim();
  const clozeMatched =
    clozeInput.trim().length > 0 &&
    clozeInput.trim().toLowerCase() === expectedCloze.toLowerCase();

  return (
    <div className="mx-auto max-w-2xl space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-slate-500">
        <div className="flex items-center gap-2">
          <span className="rounded-full bg-indigo-100 px-2.5 py-1 font-semibold text-indigo-700">
            {current.card_type === "cloze" ? "Điền từ vào câu gốc (Cloze)" : "Flashcard"}
          </span>
          <span className={`rounded border px-2 py-0.5 font-semibold ${cefrBadgeClass(current.cefr_level)}`}>
            {current.cefr_level}
          </span>
          <span>Trạng thái: {current.state}</span>
        </div>
        <div>
          Thẻ {idx + 1}/{cards.length} · Tổng đến hạn: {dueTotal} · Thẻ mới hôm nay còn: {newRemaining}
        </div>
      </div>

      <div className="h-2 w-full overflow-hidden rounded-full bg-slate-200">
        <div
          className="h-full bg-indigo-600 transition-all"
          style={{ width: `${Math.round(((idx + (flipped ? 0.5 : 0)) / cards.length) * 100)}%` }}
        />
      </div>

      <div className="rounded-2xl border border-slate-200 bg-white p-7 shadow-sm">
        {/* FRONT */}
        {current.card_type === "flashcard" ? (
          <div className="text-center">
            <div className="flex items-center justify-center gap-3">
              <h2 className="text-3xl font-bold text-slate-900">
                {current.display_form}
              </h2>
              <button
                type="button"
                onClick={() =>
                  void playVocabAudio(
                    current.vocab_id,
                    current.display_form,
                    current.language
                  )
                }
                className="rounded-full bg-indigo-50 p-2 text-indigo-600 hover:bg-indigo-100"
                title="Phát âm"
              >
                <Volume2 className="h-5 w-5" />
              </button>
            </div>
            {current.ipa && (
              <p className="mt-1 font-mono text-sm text-slate-500">{current.ipa}</p>
            )}

            {!flipped && current.prompt.context_sentence && (
              <div className="mt-5">
                {showContextFront ? (
                  <p className="rounded-xl bg-slate-50 p-4 text-sm text-slate-700">
                    {highlightWord(
                      current.prompt.context_sentence,
                      current.prompt.surface_form || current.display_form
                    )}
                  </p>
                ) : (
                  <button
                    type="button"
                    onClick={() => setShowContextFront(true)}
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-indigo-600 hover:underline"
                  >
                    <Eye className="h-3.5 w-3.5" />
                    Xem câu ngữ cảnh gợi ý
                  </button>
                )}
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-4">
            <p className="text-lg leading-relaxed text-slate-800">
              {current.prompt.cloze_sentence}
            </p>
            {current.prompt.hint_vi && (
              <p className="text-sm text-indigo-700">
                Gợi ý nghĩa: {current.prompt.hint_vi}
              </p>
            )}
            {!flipped && (
              <div className="flex flex-wrap items-center gap-2 pt-2">
                <input
                  type="text"
                  value={clozeInput}
                  onChange={(e) => setClozeInput(e.target.value)}
                  placeholder="Gõ từ cần điền (tuỳ chọn) rồi bấm Enter..."
                  className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                />
              </div>
            )}
          </div>
        )}

        {/* BACK */}
        {flipped && (
          <div className="mt-6 space-y-4 border-t border-slate-100 pt-6">
            {current.card_type === "cloze" && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-emerald-50/70 px-4 py-3">
                <div>
                  <span className="text-xs font-medium text-emerald-700">Đáp án: </span>
                  <span className="text-base font-bold text-emerald-900">
                    {expectedCloze}
                  </span>
                  {clozeInput.trim() && (
                    <span
                      className={`ml-2 text-xs font-semibold ${
                        clozeMatched ? "text-emerald-700" : "text-rose-600"
                      }`}
                    >
                      {clozeMatched ? "✓ Chính xác" : `Bạn gõ: "${clozeInput}"`}
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() =>
                    void playVocabAudio(
                      current.vocab_id,
                      current.display_form,
                      current.language
                    )
                  }
                  className="rounded-full bg-white p-1.5 text-emerald-700 shadow-sm hover:bg-emerald-100"
                >
                  <Volume2 className="h-4 w-4" />
                </button>
              </div>
            )}

            <div>
              {current.pos && (
                <span className="mr-2 rounded bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-600">
                  {current.pos}
                </span>
              )}
              <span className="text-lg font-semibold text-slate-900">
                {current.answer.meaning_vi || current.meaning_vi || "Chưa có nghĩa tiếng Việt"}
              </span>
              {(current.answer.meaning_en || current.meaning_en) && (
                <p className="mt-1 text-sm text-slate-600">
                  {current.answer.meaning_en || current.meaning_en}
                </p>
              )}
            </div>

            {(current.answer.completed_sentence || current.prompt.context_sentence) && (
              <p className="rounded-xl bg-slate-50 p-3.5 text-sm text-slate-700">
                {highlightWord(
                  current.answer.completed_sentence ||
                    current.prompt.context_sentence ||
                    "",
                  current.prompt.surface_form || current.display_form
                )}
              </p>
            )}

            {current.usage_note && (
              <p className="text-xs text-slate-500">Ghi chú: {current.usage_note}</p>
            )}

            {current.collocations.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {current.collocations.map((col) => (
                  <span
                    key={col}
                    className="rounded-full bg-indigo-50 px-2.5 py-0.5 text-xs text-indigo-700"
                  >
                    {col}
                  </span>
                ))}
              </div>
            )}
          </div>
        )}

        {/* ACTIONS */}
        <div className="mt-7">
          {!flipped ? (
            <button
              type="button"
              onClick={() => setFlipped(true)}
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 py-3 text-sm font-semibold text-white shadow-sm hover:bg-indigo-700"
            >
              <RotateCw className="h-4 w-4" />
              Hiện đáp án (Space)
            </button>
          ) : (
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
              {RATINGS.map((r) => (
                <button
                  key={r.rating}
                  type="button"
                  disabled={submitting}
                  onClick={() => void handleRate(r.rating)}
                  className={`flex flex-col items-center rounded-xl border px-3 py-2.5 transition ${r.cls}`}
                >
                  <span className="text-sm font-bold">
                    {r.key}. {r.label}
                  </span>
                  <span className="mt-0.5 text-[11px] opacity-80">
                    {current.interval_previews[String(r.rating)] ?? ""}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
