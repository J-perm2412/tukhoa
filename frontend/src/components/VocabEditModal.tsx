import { useEffect, useState, type FormEvent } from "react";
import { Save, X } from "lucide-react";
import { api } from "../api/client";
import type { VocabBankItem } from "../types";

export interface EditableVocabItem {
  vocab_id: number;
  display_form: string;
  lemma?: string;
  cefr_level?: string;
  meaning_vi: string | null;
  meaning_en: string | null;
  ipa: string | null;
  pos: string | null;
  usage_note: string | null;
  collocations: string[];
}

interface Props {
  vocab: EditableVocabItem;
  onClose: () => void;
  onSaved: (updated: VocabBankItem) => void | Promise<void>;
}

export function VocabEditModal({ vocab, onClose, onSaved }: Props) {
  const [meaningVi, setMeaningVi] = useState(vocab.meaning_vi ?? "");
  const [meaningEn, setMeaningEn] = useState(vocab.meaning_en ?? "");
  const [ipa, setIpa] = useState(vocab.ipa ?? "");
  const [pos, setPos] = useState(vocab.pos ?? "");
  const [usageNote, setUsageNote] = useState(vocab.usage_note ?? "");
  const [collocationsText, setCollocationsText] = useState(
    (vocab.collocations ?? []).join(", ")
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !saving) {
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose, saving]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const collocations = collocationsText
        .split(",")
        .map((c) => c.trim())
        .filter((c) => c.length > 0);

      const updated = await api.updateVocab(vocab.vocab_id, {
        meaning_vi: meaningVi.trim(),
        meaning_en: meaningEn.trim(),
        ipa: ipa.trim(),
        pos: pos.trim(),
        usage_note: usageNote.trim(),
        collocations,
      });
      await onSaved(updated);
      onClose();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Không thể cập nhật thông tin từ vựng."
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-3 sm:p-4">
      <div
        role="dialog"
        aria-modal="true"
        className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl bg-white p-5 shadow-xl sm:p-6"
      >
        <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3">
          <div>
            <h2 className="text-lg font-bold text-slate-900">
              Chỉnh sửa từ vựng: {vocab.display_form}
            </h2>
            {(vocab.lemma || vocab.cefr_level) && (
              <p className="mt-0.5 text-xs text-slate-500">
                {vocab.lemma ? `Từ gốc: ${vocab.lemma}` : ""}
                {vocab.lemma && vocab.cefr_level ? " · " : ""}
                {vocab.cefr_level ? `CEFR: ${vocab.cefr_level}` : ""}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            aria-label="Đóng"
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 disabled:opacity-50"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-4 space-y-4">
          {error && (
            <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700">
              {error}
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold uppercase text-slate-500">
              Nghĩa tiếng Việt
            </label>
            <input
              type="text"
              value={meaningVi}
              onChange={(e) => setMeaningVi(e.target.value)}
              placeholder="Ví dụ: kiên trì, bền bỉ"
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold uppercase text-slate-500">
              Nghĩa tiếng Anh (tuỳ chọn)
            </label>
            <input
              type="text"
              value={meaningEn}
              onChange={(e) => setMeaningEn(e.target.value)}
              placeholder="Ví dụ: continuing firmly despite difficulty"
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-semibold uppercase text-slate-500">
                Phiên âm IPA
              </label>
              <input
                type="text"
                value={ipa}
                onChange={(e) => setIpa(e.target.value)}
                placeholder="/pərˈsɪst/"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm focus:border-indigo-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold uppercase text-slate-500">
                Từ loại (POS)
              </label>
              <input
                type="text"
                value={pos}
                onChange={(e) => setPos(e.target.value)}
                placeholder="noun, verb, adj..."
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold uppercase text-slate-500">
              Cụm từ đi kèm (Collocations — cách nhau bởi dấu phẩy)
            </label>
            <input
              type="text"
              value={collocationsText}
              onChange={(e) => setCollocationsText(e.target.value)}
              placeholder="persist in doing, persistent effort"
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold uppercase text-slate-500">
              Ghi chú cách dùng
            </label>
            <textarea
              rows={3}
              value={usageNote}
              onChange={(e) => setUsageNote(e.target.value)}
              placeholder="Lưu ý ngữ pháp, sắc thái hoặc ví dụ mở rộng..."
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
            />
          </div>

          <div className="flex flex-wrap justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              disabled={saving}
              className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              Huỷ
            </button>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
            >
              <Save className="h-4 w-4" />
              {saving ? "Đang lưu..." : "Lưu thay đổi"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
