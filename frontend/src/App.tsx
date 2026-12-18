import { useCallback, useEffect, useState } from "react";
import {
  BookOpen,
  GraduationCap,
  BarChart3,
  Settings,
  Languages,
} from "lucide-react";
import { api } from "./api/client";
import type { DocumentSummary, SettingsOut } from "./types";
import { DocumentsPage } from "./pages/DocumentsPage";
import { DocumentVocabPage } from "./pages/DocumentVocabPage";
import { StudyPage } from "./pages/StudyPage";
import { LibraryStatsPage } from "./pages/LibraryStatsPage";
import { SettingsModal } from "./components/SettingsModal";

type View = "documents" | "document-vocab" | "study" | "stats";

export default function App() {
  const [view, setView] = useState<View>("documents");
  const [selectedDocId, setSelectedDocId] = useState<number | null>(null);
  const [documents, setDocuments] = useState<DocumentSummary[]>([]);
  const [settings, setSettings] = useState<SettingsOut | null>(null);
  const [loadingDocs, setLoadingDocs] = useState(true);
  const [bootstrapError, setBootstrapError] = useState<string | null>(null);
  const [showSettings, setShowSettings] = useState(false);

  const loadBootstrap = useCallback(async () => {
    setLoadingDocs(true);
    setBootstrapError(null);
    try {
      const [docs, cfg] = await Promise.all([
        api.listDocuments(),
        api.getSettings(),
      ]);
      setDocuments(docs);
      setSettings(cfg);
    } catch (err) {
      setBootstrapError(
        err instanceof Error
          ? err.message
          : "Không thể kết nối máy chủ TuKhoa. Vui lòng thử lại."
      );
    } finally {
      setLoadingDocs(false);
    }
  }, []);

  const refreshDocuments = useCallback(async () => {
    try {
      const docs = await api.listDocuments();
      setDocuments(docs);
    } catch {
      // Keep existing list if background refresh fails
    }
  }, []);

  const goDocuments = useCallback(() => {
    if (view !== "documents") {
      void refreshDocuments();
    }
    setView("documents");
  }, [view, refreshDocuments]);

  useEffect(() => {
    void loadBootstrap();
  }, [loadBootstrap]);

  const handleUploadFile = async (file: File, language: string, title?: string) => {
    const doc = await api.uploadDocument(file, language, title);
    await loadBootstrap();
    setSelectedDocId(doc.id);
    setView("document-vocab");
  };

  const handleSubmitText = async (title: string, text: string, language: string) => {
    const doc = await api.createTextDocument({ title, text, language });
    await loadBootstrap();
    setSelectedDocId(doc.id);
    setView("document-vocab");
  };

  const handleDeleteDocument = async (docId: number) => {
    await api.deleteDocument(docId);
    if (selectedDocId === docId) {
      setSelectedDocId(null);
      setView("documents");
    }
    await loadBootstrap();
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-4 py-3.5 sm:px-6">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-600 text-white shadow-sm">
              <Languages className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-base font-bold leading-tight text-slate-900">
                TuKhoa SRS
              </h1>
              <p className="text-[11px] text-slate-500">
                Lọc từ vựng tài liệu & Ôn tập FSRS
              </p>
            </div>
          </div>

          <nav className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={goDocuments}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-sm font-medium transition ${
                view === "documents" || view === "document-vocab"
                  ? "bg-indigo-50 text-indigo-700"
                  : "text-slate-600 hover:bg-slate-100"
              }`}
            >
              <BookOpen className="h-4 w-4" />
              Tài liệu
            </button>
            <button
              type="button"
              onClick={() => setView("study")}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-sm font-medium transition ${
                view === "study"
                  ? "bg-indigo-50 text-indigo-700"
                  : "text-slate-600 hover:bg-slate-100"
              }`}
            >
              <GraduationCap className="h-4 w-4" />
              Ôn tập SRS
            </button>
            <button
              type="button"
              onClick={() => setView("stats")}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-sm font-medium transition ${
                view === "stats"
                  ? "bg-indigo-50 text-indigo-700"
                  : "text-slate-600 hover:bg-slate-100"
              }`}
            >
              <BarChart3 className="h-4 w-4" />
              Kho từ & Thống kê
            </button>
            <button
              type="button"
              onClick={() => setShowSettings(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              <Settings className="h-4 w-4" />
              Cài đặt
            </button>
          </nav>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 py-6 sm:px-6">
        {bootstrapError && (
          <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
            <span>{bootstrapError}</span>
            <button
              type="button"
              onClick={() => void loadBootstrap()}
              className="rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-rose-700"
            >
              Thử lại
            </button>
          </div>
        )}

        {view === "documents" && (
          <DocumentsPage
            documents={documents}
            languages={settings?.languages ?? [{ code: "en", name: "Tiếng Anh (English)", enabled: true, tts_voice: "en-US-AriaNeural", note: "" }]}
            loading={loadingDocs}
            onRefresh={loadBootstrap}
            onOpenDocument={(id) => {
              setSelectedDocId(id);
              setView("document-vocab");
            }}
            onUploadFile={handleUploadFile}
            onSubmitText={handleSubmitText}
            onDeleteDocument={handleDeleteDocument}
            onSeedSamples={() => api.seedSamples()}
          />
        )}

        {view === "document-vocab" && selectedDocId !== null && (
          <DocumentVocabPage
            documentId={selectedDocId}
            settings={settings}
            onBack={goDocuments}
            onOpenSettings={() => setShowSettings(true)}
            onGoStudy={() => setView("study")}
          />
        )}

        {view === "study" && (
          <StudyPage onGoDocuments={goDocuments} />
        )}

        {view === "stats" && <LibraryStatsPage />}
      </main>

      {showSettings && settings && (
        <SettingsModal
          settings={settings}
          onClose={() => setShowSettings(false)}
          onSaved={(updated) => setSettings(updated)}
        />
      )}
    </div>
  );
}
