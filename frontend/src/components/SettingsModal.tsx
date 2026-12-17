import { useEffect, useState, type FormEvent } from "react";
import { X, Save } from "lucide-react";
import { api } from "../api/client";
import type { SettingsOut } from "../types";

interface Props {
  settings: SettingsOut;
  onClose: () => void;
  onSaved: (next: SettingsOut) => void;
}

export function SettingsModal({ settings, onClose, onSaved }: Props) {
  const [provider, setProvider] = useState(settings.llm_provider);
  const [model, setModel] = useState(settings.llm_model);
  const [baseUrl, setBaseUrl] = useState(settings.openai_base_url);
  const [geminiKey, setGeminiKey] = useState("");
  const [openaiKey, setOpenaiKey] = useState("");
  const [minCefr, setMinCefr] = useState(settings.default_min_cefr);
  const [dailyLimit, setDailyLimit] = useState(String(settings.daily_new_limit));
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
    const trimmedLimit = dailyLimit.trim();
    const parsedLimit = Number.parseInt(trimmedLimit, 10);
    if (!trimmedLimit || !/^\d+$/.test(trimmedLimit) || Number.isNaN(parsedLimit)) {
      setError("Thẻ mới / ngày phải là số nguyên từ 1 đến 200.");
      return;
    }
    const clampedLimit = Math.max(1, Math.min(200, parsedLimit));
    setSaving(true);
    setError(null);
    try {
      const payload: Parameters<typeof api.updateSettings>[0] = {
        llm_provider: provider,
        llm_model: model.trim(),
        openai_base_url: baseUrl.trim(),
        default_min_cefr: minCefr,
        daily_new_limit: clampedLimit,
      };
      if (geminiKey.trim()) payload.gemini_api_key = geminiKey.trim();
      if (openaiKey.trim()) payload.openai_api_key = openaiKey.trim();
      const updated = await api.updateSettings(payload);
      onSaved(updated);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Không thể lưu cài đặt.");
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
        <div className="flex items-center justify-between border-b border-slate-100 pb-3">
          <h2 className="text-lg font-bold text-slate-900">
            Cài đặt AI & Lộ trình học
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng"
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-4 space-y-4">
          {error && (
            <div className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">
              {error}
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold uppercase text-slate-500">
              Nguồn làm giàu AI (LLM Provider)
            </label>
            <select
              value={provider}
              onChange={(e) => {
                const next = e.target.value;
                setProvider(next);
                if (next === "gemini" && !model.includes("gemini")) {
                  setModel("gemini-3.5-flash-lite");
                } else if (next === "openai" && model.includes("gemini")) {
                  setModel("gpt-4o-mini");
                }
              }}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            >
              <option value="fallback">Offline Fallback (Không cần API key)</option>
              <option value="gemini">Google Gemini API</option>
              <option value="openai">OpenAI / Ollama / OpenRouter</option>
            </select>
          </div>

          {provider !== "fallback" && (
            <div>
              <label className="block text-xs font-semibold uppercase text-slate-500">
                Tên Model
              </label>
              <input
                type="text"
                value={model}
                onChange={(e) => setModel(e.target.value)}
                placeholder={provider === "gemini" ? "gemini-3.5-flash-lite" : "gpt-4o-mini"}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
              {provider === "gemini" && (
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {[
                    { id: "gemini-3.5-flash-lite", label: "gemini-3.5-flash-lite (Mặc định · Nhanh, miễn phí)" },
                    { id: "gemini-3.8-flash", label: "gemini-3.8-flash (Thông minh hơn, miễn phí)" },
                    { id: "gemini-4-hydrogen", label: "gemini-4-hydrogen (Gemini 4, miễn phí)" },
                  ].map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => setModel(preset.id)}
                      className={`rounded-md border px-2 py-1 text-[11px] font-medium transition ${
                        model === preset.id
                          ? "border-indigo-500 bg-indigo-50 text-indigo-700"
                          : "border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100"
                      }`}
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {provider === "gemini" && (
            <div>
              <label className="block text-xs font-semibold uppercase text-slate-500">
                Gemini API Key {settings.has_gemini_key ? `(Đã lưu: ${settings.gemini_key_masked})` : ""}
              </label>
              <input
                type="password"
                value={geminiKey}
                onChange={(e) => setGeminiKey(e.target.value)}
                placeholder="Nhập key mới nếu muốn cập nhật..."
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
          )}

          {provider === "openai" && (
            <>
              <div>
                <label className="block text-xs font-semibold uppercase text-slate-500">
                  OpenAI-compatible Base URL
                </label>
                <input
                  type="text"
                  value={baseUrl}
                  onChange={(e) => setBaseUrl(e.target.value)}
                  placeholder="https://api.openai.com/v1 hoặc http://localhost:11434/v1"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold uppercase text-slate-500">
                  API Key {settings.has_openai_key ? `(Đã lưu: ${settings.openai_key_masked})` : ""}
                </label>
                <input
                  type="password"
                  value={openaiKey}
                  onChange={(e) => setOpenaiKey(e.target.value)}
                  placeholder="Nhập key mới (hoặc để trống nếu dùng Ollama)"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
            </>
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-semibold uppercase text-slate-500">
                CEFR mặc định
              </label>
              <select
                value={minCefr}
                onChange={(e) => setMinCefr(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              >
                {["A1", "A2", "B1", "B2", "C1", "C2"].map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold uppercase text-slate-500">
                Thẻ mới / ngày
              </label>
              <input
                type="number"
                min={1}
                max={200}
                value={dailyLimit}
                onChange={(e) => setDailyLimit(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
          </div>

          <div className="rounded-xl bg-slate-50 p-3 text-xs text-slate-600">
            <div className="font-semibold text-slate-800">Ngôn ngữ hệ thống:</div>
            <ul className="mt-1 space-y-1">
              {settings.languages.map((lang) => (
                <li key={lang.code} className="flex items-center justify-between">
                  <span>{lang.name}</span>
                  <span
                    className={`rounded px-1.5 py-0.5 text-[11px] font-medium ${
                      lang.enabled
                        ? "bg-emerald-100 text-emerald-700"
                        : "bg-slate-200 text-slate-600"
                    }`}
                  >
                    {lang.enabled ? "Đang hoạt động" : "Phase 2"}
                  </span>
                </li>
              ))}
            </ul>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Đóng
            </button>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
            >
              <Save className="h-4 w-4" />
              {saving ? "Đang lưu..." : "Lưu cài đặt"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
