import { useCallback, useEffect, useRef, useState } from "react";
import {
  Volume2,
  RotateCw,
  CheckCircle2,
  XCircle,
  Eye,
  Zap,
  GraduationCap,
  RotateCcw,
  Trophy,
  ArrowRight,
} from "lucide-react";
import { api } from "../api/client";
import type { DueCard, QuizQuestion } from "../types";
import { playVocabAudio } from "../utils/audio";
import { cefrBadgeClass, highlightWord } from "../utils/format";

interface Props {
  onGoDocuments: () => void;
}

type StudyMode = "fsrs" | "quiz";

interface QuizResultEntry {
  question: QuizQuestion;
  selectedOption: string;
  isCorrect: boolean;
}

const RATINGS = [
  { rating: 1, label: "Quên", key: "1", cls: "bg-rose-50 text-rose-700 border-rose-200 hover:bg-rose-100" },
  { rating: 2, label: "Khó", key: "2", cls: "bg-amber-50 text-amber-800 border-amber-200 hover:bg-amber-100" },
  { rating: 3, label: "Tốt", key: "3", cls: "bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100" },
  { rating: 4, label: "Dễ", key: "4", cls: "bg-sky-50 text-sky-700 border-sky-200 hover:bg-sky-100" },
];

export function StudyPage({ onGoDocuments }: Props) {
  const [mode, setMode] = useState<StudyMode>("fsrs");

  // FSRS state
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

  // Quick Quiz state
  const [quizQuestions, setQuizQuestions] = useState<QuizQuestion[]>([]);
  const [quizIdx, setQuizIdx] = useState(0);
  const [quizLoading, setQuizLoading] = useState(false);
  const [quizError, setQuizError] = useState<string | null>(null);
  const [quizInitialized, setQuizInitialized] = useState(false);
  const [selectedOption, setSelectedOption] = useState<string | null>(null);
  const [showQuizHint, setShowQuizHint] = useState(false);
  const [quizResults, setQuizResults] = useState<QuizResultEntry[]>([]);
  const [quizFinished, setQuizFinished] = useState(false);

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

  const loadQuiz = useCallback(async () => {
    setQuizLoading(true);
    setQuizError(null);
    setQuizInitialized(true);
    try {
      const res = await api.getQuiz(10);
      setQuizQuestions(res.questions);
      setQuizIdx(0);
      setSelectedOption(null);
      setShowQuizHint(false);
      setQuizResults([]);
      setQuizFinished(false);
    } catch (err) {
      setQuizError(
        err instanceof Error ? err.message : "Không thể tạo bài trắc nghiệm nhanh."
      );
    } finally {
      setQuizLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadQueue();
  }, [loadQueue]);

  useEffect(() => {
    if (mode === "fsrs") {
      shownAtRef.current = Date.now();
    } else if (!quizInitialized) {
      void loadQuiz();
    }
  }, [mode, quizInitialized, loadQuiz]);

  const current = cards[idx] ?? null;
  const currentQuiz = quizQuestions[quizIdx] ?? null;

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

  const handleSelectQuizOption = useCallback(
    (option: string) => {
      if (!currentQuiz || selectedOption !== null) return;
      const isCorrect =
        option.trim().toLowerCase() === currentQuiz.correct_answer.trim().toLowerCase();
      setSelectedOption(option);
      setQuizResults((prev) => [
        ...prev,
        { question: currentQuiz, selectedOption: option, isCorrect },
      ]);
    },
    [currentQuiz, selectedOption]
  );

  const handleNextQuizQuestion = useCallback(() => {
    if (!currentQuiz || selectedOption === null) return;
    if (quizIdx + 1 >= quizQuestions.length) {
      setQuizFinished(true);
    } else {
      setQuizIdx((i) => i + 1);
      setSelectedOption(null);
      setShowQuizHint(false);
    }
  }, [currentQuiz, selectedOption, quizIdx, quizQuestions.length]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (document.querySelector('[role="dialog"]') !== null) {
        return;
      }
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === "SELECT" || target.isContentEditable)) {
        return;
      }
      const isTyping =
        target !== null &&
        (target.tagName === "INPUT" || target.tagName === "TEXTAREA");

      if (mode === "fsrs") {
        if (!current) return;
        if (isTyping) {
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
        return;
      }

      if (mode === "quiz" && currentQuiz && !quizFinished && !isTyping) {
        if (selectedOption === null && ["1", "2", "3", "4"].includes(e.key)) {
          const optIdx = Number(e.key) - 1;
          const option = currentQuiz.options[optIdx];
          if (option !== undefined) {
            e.preventDefault();
            handleSelectQuizOption(option);
          }
        } else if (
          selectedOption !== null &&
          (e.key === "Enter" || e.code === "Space")
        ) {
          e.preventDefault();
          handleNextQuizQuestion();
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    mode,
    current,
    flipped,
    handleRate,
    currentQuiz,
    quizFinished,
    selectedOption,
    handleSelectQuizOption,
    handleNextQuizQuestion,
  ]);

  const quizScore = quizResults.filter((r) => r.isCorrect).length;

  const renderModeSwitcher = () => (
    <div className="mx-auto mb-6 flex max-w-2xl flex-wrap items-center justify-between gap-3">
      <div className="inline-flex w-full rounded-xl bg-slate-200/70 p-1 sm:w-auto">
        <button
          type="button"
          onClick={() => setMode("fsrs")}
          className={`inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg px-3.5 py-2 text-sm font-medium transition sm:flex-initial ${
            mode === "fsrs"
              ? "bg-white text-indigo-700 shadow-sm"
              : "text-slate-600 hover:text-slate-900"
          }`}
        >
          <GraduationCap className="h-4 w-4" />
          Ôn tập FSRS
        </button>
        <button
          type="button"
          onClick={() => setMode("quiz")}
          className={`inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg px-3.5 py-2 text-sm font-medium transition sm:flex-initial ${
            mode === "quiz"
              ? "bg-white text-indigo-700 shadow-sm"
              : "text-slate-600 hover:text-slate-900"
          }`}
        >
          <Zap className="h-4 w-4" />
          Trắc nghiệm nhanh
        </button>
      </div>
    </div>
  );

  if (mode === "quiz") {
    return (
      <div>
        {renderModeSwitcher()}

        {quizLoading ? (
          <div className="mx-auto max-w-2xl rounded-2xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500 sm:p-12">
            Đang tạo bài trắc nghiệm nhanh...
          </div>
        ) : quizError ? (
          <div className="mx-auto flex max-w-2xl flex-wrap items-center justify-between gap-3 rounded-2xl border border-rose-200 bg-rose-50 p-5 text-sm text-rose-700">
            <span>{quizError}</span>
            <button
              type="button"
              onClick={() => void loadQuiz()}
              className="rounded-lg bg-rose-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-rose-700"
            >
              Thử lại
            </button>
          </div>
        ) : quizQuestions.length === 0 ? (
          <div className="mx-auto max-w-xl rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-sm sm:p-10">
            <Zap className="mx-auto h-11 w-11 text-indigo-400" />
            <h2 className="mt-3 text-xl font-bold text-slate-900">
              Chưa có câu hỏi trắc nghiệm
            </h2>
            <p className="mt-2 text-sm text-slate-600">
              Hãy thêm ít nhất một số từ vào trạng thái &ldquo;Đang học (SRS)&rdquo; từ tài liệu để bắt đầu làm trắc nghiệm nhanh.
            </p>
            <div className="mt-6 flex flex-wrap justify-center gap-3">
              <button
                type="button"
                onClick={() => void loadQuiz()}
                className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                Tải lại
              </button>
              <button
                type="button"
                onClick={onGoDocuments}
                className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700"
              >
                Chọn từ từ tài liệu
              </button>
            </div>
          </div>
        ) : quizFinished ? (
          <div className="mx-auto max-w-2xl space-y-5">
            <div className="rounded-2xl border border-slate-200 bg-white p-6 text-center shadow-sm sm:p-8">
              <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-amber-100 text-amber-600">
                <Trophy className="h-7 w-7" />
              </div>
              <h2 className="mt-4 text-2xl font-bold text-slate-900">
                Hoàn thành Trắc nghiệm nhanh!
              </h2>
              <p className="mt-2 text-base text-slate-700">
                Điểm của bạn:{" "}
                <span className="font-bold text-indigo-600">
                  {quizScore}/{quizQuestions.length}
                </span>{" "}
                ({Math.round((quizScore / quizQuestions.length) * 100)}%)
              </p>
              <p className="mt-1 text-sm text-slate-500">
                {quizScore === quizQuestions.length
                  ? "Xuất sắc! Bạn nắm vững toàn bộ từ vựng trong lượt này."
                  : quizScore >= Math.ceil(quizQuestions.length * 0.7)
                  ? "Rất tốt! Tiếp tục ôn tập để ghi nhớ lâu dài hơn."
                  : "Cố lên! Hãy thử làm lại hoặc ôn kỹ hơn trong chế độ FSRS."}
              </p>

              <div className="mt-6 flex flex-wrap justify-center gap-3">
                <button
                  type="button"
                  onClick={() => void loadQuiz()}
                  className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-indigo-700"
                >
                  <RotateCcw className="h-4 w-4" />
                  Làm lại bài mới
                </button>
                <button
                  type="button"
                  onClick={() => setMode("fsrs")}
                  className="rounded-xl border border-slate-300 px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  Chuyển sang Ôn tập FSRS
                </button>
              </div>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <h3 className="text-sm font-semibold text-slate-900">
                Chi tiết kết quả ({quizResults.length} câu)
              </h3>
              <div className="mt-3 divide-y divide-slate-100">
                {quizResults.map((entry, i) => (
                  <div
                    key={`${entry.question.vocab_id}-${i}`}
                    className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        {entry.isCorrect ? (
                          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                        ) : (
                          <XCircle className="h-4 w-4 shrink-0 text-rose-600" />
                        )}
                        <span className="font-semibold text-slate-900">
                          {entry.question.correct_answer}
                        </span>
                        {entry.question.ipa && (
                          <span className="font-mono text-xs text-slate-400">
                            {entry.question.ipa}
                          </span>
                        )}
                        <button
                          type="button"
                          onClick={() =>
                            void playVocabAudio(
                              entry.question.vocab_id,
                              entry.question.display_form,
                              entry.question.language
                            )
                          }
                          aria-label="Nghe phát âm"
                          className="rounded-full p-1 text-indigo-600 hover:bg-indigo-50"
                        >
                          <Volume2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                      {entry.question.meaning_vi && (
                        <p className="mt-0.5 pl-6 text-xs text-slate-600">
                          {entry.question.meaning_vi}
                        </p>
                      )}
                      {!entry.isCorrect && (
                        <p className="mt-0.5 pl-6 text-xs text-rose-600">
                          Bạn chọn: {entry.selectedOption}
                        </p>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        ) : currentQuiz ? (
          <div className="mx-auto max-w-2xl space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded-full bg-indigo-100 px-2.5 py-1 font-semibold text-indigo-700">
                  Trắc nghiệm ngữ cảnh
                </span>
                <span
                  className={`rounded border px-2 py-0.5 font-semibold ${cefrBadgeClass(
                    currentQuiz.cefr_level
                  )}`}
                >
                  {currentQuiz.cefr_level}
                </span>
                <span className="rounded bg-slate-100 px-2 py-0.5 font-medium uppercase text-slate-600">
                  {currentQuiz.language}
                </span>
              </div>
              <div className="font-medium text-slate-600">
                Câu {quizIdx + 1}/{quizQuestions.length} · Đúng: {quizScore}
              </div>
            </div>

            <div className="h-2 w-full overflow-hidden rounded-full bg-slate-200">
              <div
                className="h-full bg-indigo-600 transition-all"
                style={{
                  width: `${Math.round(
                    ((quizIdx + (selectedOption !== null ? 1 : 0)) /
                      quizQuestions.length) *
                      100
                  )}%`,
                }}
              />
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-7">
              <div className="flex items-start justify-between gap-3">
                <p className="text-base leading-relaxed text-slate-800 sm:text-lg">
                  {currentQuiz.prompt_sentence}
                </p>
                <button
                  type="button"
                  onClick={() =>
                    void playVocabAudio(
                      currentQuiz.vocab_id,
                      currentQuiz.correct_answer || currentQuiz.display_form,
                      currentQuiz.language
                    )
                  }
                  title="Nghe phát âm"
                  className="shrink-0 rounded-full bg-indigo-50 p-2 text-indigo-600 hover:bg-indigo-100"
                >
                  <Volume2 className="h-4 w-4" />
                </button>
              </div>

              {currentQuiz.meaning_vi && selectedOption === null && (
                <div className="mt-3">
                  {showQuizHint ? (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-indigo-50/70 px-3 py-2 text-sm text-indigo-900">
                      <span>Gợi ý nghĩa: {currentQuiz.meaning_vi}</span>
                      <button
                        type="button"
                        onClick={() => setShowQuizHint(false)}
                        className="text-xs font-medium text-indigo-600 hover:underline"
                      >
                        Ẩn gợi ý
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setShowQuizHint(true)}
                      className="inline-flex items-center gap-1.5 text-xs font-medium text-indigo-600 hover:underline"
                    >
                      <Eye className="h-3.5 w-3.5" />
                      Xem gợi ý nghĩa tiếng Việt
                    </button>
                  )}
                </div>
              )}

              <div className="mt-5 grid gap-2.5 sm:grid-cols-2">
                {currentQuiz.options.map((opt, optIndex) => {
                  const isCorrectOpt =
                    opt.trim().toLowerCase() ===
                    currentQuiz.correct_answer.trim().toLowerCase();
                  const isSelected = selectedOption === opt;

                  let btnClass =
                    "border-slate-200 bg-white text-slate-800 hover:border-indigo-300 hover:bg-indigo-50/40";
                  if (selectedOption !== null) {
                    if (isCorrectOpt) {
                      btnClass =
                        "border-emerald-500 bg-emerald-50 text-emerald-900 ring-1 ring-emerald-200";
                    } else if (isSelected) {
                      btnClass =
                        "border-rose-500 bg-rose-50 text-rose-900 ring-1 ring-rose-200";
                    } else {
                      btnClass = "border-slate-200 bg-slate-50/60 text-slate-400";
                    }
                  }

                  return (
                    <button
                      key={`${opt}-${optIndex}`}
                      type="button"
                      disabled={selectedOption !== null}
                      onClick={() => handleSelectQuizOption(opt)}
                      className={`flex items-center justify-between gap-2 rounded-xl border px-4 py-3 text-left text-sm font-medium transition ${btnClass}`}
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-slate-100 text-xs font-bold text-slate-600">
                          {optIndex + 1}
                        </span>
                        <span className="truncate">{opt}</span>
                      </div>
                      {selectedOption !== null && isCorrectOpt && (
                        <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                      )}
                      {selectedOption !== null && isSelected && !isCorrectOpt && (
                        <XCircle className="h-4 w-4 shrink-0 text-rose-600" />
                      )}
                    </button>
                  );
                })}
              </div>

              {selectedOption !== null && (
                <div className="mt-5 space-y-4 border-t border-slate-100 pt-5">
                  {selectedOption.trim().toLowerCase() ===
                  currentQuiz.correct_answer.trim().toLowerCase() ? (
                    <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">
                      <span className="font-semibold">Chính xác!</span>{" "}
                      <span className="font-bold">{currentQuiz.correct_answer}</span>
                      {currentQuiz.ipa ? ` (${currentQuiz.ipa})` : ""}
                      {currentQuiz.meaning_vi ? ` — ${currentQuiz.meaning_vi}` : ""}
                    </div>
                  ) : (
                    <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-900">
                      <span className="font-semibold">Chưa đúng.</span> Đáp án đúng là{" "}
                      <span className="font-bold">{currentQuiz.correct_answer}</span>
                      {currentQuiz.ipa ? ` (${currentQuiz.ipa})` : ""}
                      {currentQuiz.meaning_vi ? ` — ${currentQuiz.meaning_vi}` : ""}
                    </div>
                  )}

                  <button
                    type="button"
                    onClick={handleNextQuizQuestion}
                    className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 py-3 text-sm font-semibold text-white shadow-sm hover:bg-indigo-700"
                  >
                    {quizIdx + 1 >= quizQuestions.length
                      ? "Xem kết quả bài thi"
                      : "Câu tiếp theo (Enter / Space)"}
                    <ArrowRight className="h-4 w-4" />
                  </button>
                </div>
              )}

              {selectedOption === null && (
                <p className="mt-4 text-center text-xs text-slate-400">
                  Mẹo: Bấm phím <kbd className="rounded border px-1">1</kbd>–
                  <kbd className="rounded border px-1">4</kbd> trên bàn phím để chọn nhanh đáp án.
                </p>
              )}
            </div>
          </div>
        ) : null}
      </div>
    );
  }

  return (
    <div>
      {renderModeSwitcher()}

      {loading ? (
        <div className="mx-auto max-w-2xl rounded-2xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500 sm:p-12">
          Đang chuẩn bị phiên ôn tập FSRS...
        </div>
      ) : error ? (
        <div className="mx-auto flex max-w-2xl flex-wrap items-center justify-between gap-3 rounded-2xl border border-rose-200 bg-rose-50 p-6 text-sm text-rose-700">
          <span>{error}</span>
          <button
            type="button"
            onClick={() => void loadQueue()}
            className="rounded-lg bg-rose-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-rose-700"
          >
            Thử lại
          </button>
        </div>
      ) : !current ? (
        <div className="mx-auto max-w-xl rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-sm sm:p-10">
          <CheckCircle2 className="mx-auto h-12 w-12 text-emerald-500" />
          <h2 className="mt-3 text-xl font-bold text-slate-900">
            Tuyệt vời! Bạn đã hoàn thành các thẻ đến hạn
          </h2>
          <p className="mt-2 text-sm text-slate-600">
            {completedCount > 0
              ? `Bạn vừa ôn xong ${completedCount} thẻ trong phiên này.`
              : "Hiện chưa có thẻ nào đến hạn ôn tập hoặc cần thêm từ mới từ tài liệu."}
          </p>
          <div className="mt-6 flex flex-wrap justify-center gap-3">
            <button
              type="button"
              onClick={() => void loadQueue()}
              className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Kiểm tra lại
            </button>
            <button
              type="button"
              onClick={() => setMode("quiz")}
              className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50 px-4 py-2 text-sm font-medium text-indigo-700 hover:bg-indigo-100"
            >
              <Zap className="h-4 w-4" />
              Làm Trắc nghiệm nhanh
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
      ) : (
        (() => {
          const expectedCloze = (
            current.prompt.surface_form || current.display_form
          ).trim();
          const normalizeCloze = (val: string) => {
            const lower = val.trim().toLowerCase();
            return current.language === "ru" ? lower.replace(/ё/g, "е") : lower;
          };
          const clozeMatched =
            clozeInput.trim().length > 0 &&
            normalizeCloze(clozeInput) === normalizeCloze(expectedCloze);

          return (
            <div className="mx-auto max-w-2xl space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-slate-500">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded-full bg-indigo-100 px-2.5 py-1 font-semibold text-indigo-700">
                    {current.card_type === "cloze"
                      ? "Điền từ vào câu gốc (Cloze)"
                      : "Flashcard"}
                  </span>
                  <span
                    className={`rounded border px-2 py-0.5 font-semibold ${cefrBadgeClass(
                      current.cefr_level
                    )}`}
                  >
                    {current.cefr_level}
                  </span>
                  <span>Trạng thái: {current.state}</span>
                </div>
                <div>
                  Thẻ {idx + 1}/{cards.length} · Tổng đến hạn: {dueTotal} · Thẻ mới hôm nay còn:{" "}
                  {newRemaining}
                </div>
              </div>

              <div className="h-2 w-full overflow-hidden rounded-full bg-slate-200">
                <div
                  className="h-full bg-indigo-600 transition-all"
                  style={{
                    width: `${Math.round(
                      ((idx + (flipped ? 0.5 : 0)) / cards.length) * 100
                    )}%`,
                  }}
                />
              </div>

              <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-7">
                {/* FRONT */}
                {current.card_type === "flashcard" ? (
                  <div className="text-center">
                    <div className="flex items-center justify-center gap-3">
                      <h2 className="text-2xl font-bold text-slate-900 sm:text-3xl">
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
                      <p className="mt-1 font-mono text-sm text-slate-500">
                        {current.ipa}
                      </p>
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
                    <p className="text-base leading-relaxed text-slate-800 sm:text-lg">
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
                          className="w-full flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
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
                          <span className="text-xs font-medium text-emerald-700">
                            Đáp án:{" "}
                          </span>
                          <span className="text-base font-bold text-emerald-900">
                            {expectedCloze}
                          </span>
                          {clozeInput.trim() && (
                            <span
                              className={`ml-2 text-xs font-semibold ${
                                clozeMatched ? "text-emerald-700" : "text-rose-600"
                              }`}
                            >
                              {clozeMatched
                                ? "✓ Chính xác"
                                : `Bạn gõ: "${clozeInput}"`}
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
                          aria-label="Nghe phát âm"
                          title="Nghe phát âm"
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
                        {current.answer.meaning_vi ||
                          current.meaning_vi ||
                          "Chưa có nghĩa tiếng Việt"}
                      </span>
                      {(current.answer.meaning_en || current.meaning_en) && (
                        <p className="mt-1 text-sm text-slate-600">
                          {current.answer.meaning_en || current.meaning_en}
                        </p>
                      )}
                    </div>

                    {(current.answer.completed_sentence ||
                      current.prompt.context_sentence) && (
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
                      <p className="text-xs text-slate-500">
                        Ghi chú: {current.usage_note}
                      </p>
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
        })()
      )}
    </div>
  );
}
