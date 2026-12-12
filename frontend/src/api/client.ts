import type {
  DocumentDetail,
  DocumentSummary,
  DueQueueResponse,
  QuizResponse,
  SettingsOut,
  SrsStats,
  VocabBankItem,
  VocabStatus,
  VocabUpdatePayload,
} from "../types";

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  if (!res.ok) {
    let message = `Lỗi HTTP ${res.status}`;
    try {
      const data = await res.json();
      if (data?.detail) {
        message = typeof data.detail === "string" ? data.detail : JSON.stringify(data.detail);
      }
    } catch {
      // ignore json parse failure
    }
    throw new Error(message);
  }
  return res.json() as Promise<T>;
}

export const api = {
  getSettings(): Promise<SettingsOut> {
    return request<SettingsOut>("/api/settings");
  },

  updateSettings(payload: {
    llm_provider?: string;
    llm_model?: string;
    openai_base_url?: string;
    gemini_api_key?: string;
    openai_api_key?: string;
    default_min_cefr?: string;
    daily_new_limit?: number;
  }): Promise<SettingsOut> {
    return request<SettingsOut>("/api/settings", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
  },

  listDocuments(): Promise<DocumentSummary[]> {
    return request<DocumentSummary[]>("/api/documents");
  },

  uploadDocument(file: File, language: string, title?: string): Promise<DocumentSummary> {
    const form = new FormData();
    form.append("file", file);
    form.append("language", language);
    if (title?.trim()) {
      form.append("title", title.trim());
    }
    return request<DocumentSummary>("/api/documents/upload", {
      method: "POST",
      body: form,
    });
  },

  createTextDocument(payload: {
    title: string;
    text: string;
    language: string;
  }): Promise<DocumentSummary> {
    return request<DocumentSummary>("/api/documents/text", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
  },

  getDocumentDetail(
    id: number,
    params?: { status?: string; cefr?: string; q?: string; sort?: string }
  ): Promise<DocumentDetail> {
    const qs = new URLSearchParams();
    if (params?.status) qs.set("status", params.status);
    if (params?.cefr) qs.set("cefr", params.cefr);
    if (params?.q) qs.set("q", params.q);
    if (params?.sort) qs.set("sort", params.sort);
    const query = qs.toString();
    return request<DocumentDetail>(`/api/documents/${id}${query ? `?${query}` : ""}`);
  },

  deleteDocument(id: number): Promise<{ deleted: boolean }> {
    return request<{ deleted: boolean }>(`/api/documents/${id}`, {
      method: "DELETE",
    });
  },

  enrichVocab(vocab_ids: number[], document_id?: number): Promise<{
    enriched_count: number;
    provider_used: string;
    items: VocabBankItem[];
    warning: string | null;
  }> {
    return request("/api/vocab/enrich", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ vocab_ids, document_id }),
    });
  },

  triageVocab(
    vocab_ids: number[],
    status: VocabStatus,
    document_id?: number
  ): Promise<{ updated_count: number; status: VocabStatus; cards_created: number }> {
    return request("/api/vocab/triage", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ vocab_ids, status, document_id }),
    });
  },

  listVocabBank(params?: {
    status?: string;
    cefr?: string;
    language?: string;
    q?: string;
  }): Promise<VocabBankItem[]> {
    const qs = new URLSearchParams();
    if (params?.status) qs.set("status", params.status);
    if (params?.cefr) qs.set("cefr", params.cefr);
    if (params?.language) qs.set("language", params.language);
    if (params?.q) qs.set("q", params.q);
    const query = qs.toString();
    return request<VocabBankItem[]>(`/api/vocab${query ? `?${query}` : ""}`);
  },

  updateVocab(vocabId: number, payload: VocabUpdatePayload): Promise<VocabBankItem> {
    return request<VocabBankItem>(`/api/vocab/${vocabId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
  },

  getDueCards(limit = 30): Promise<DueQueueResponse> {
    return request<DueQueueResponse>(`/api/srs/due?limit=${limit}`);
  },

  getQuiz(limit = 10, documentId?: number): Promise<QuizResponse> {
    const qs = new URLSearchParams();
    qs.set("limit", String(limit));
    if (documentId !== undefined) {
      qs.set("document_id", String(documentId));
    }
    return request<QuizResponse>(`/api/srs/quiz?${qs.toString()}`);
  },

  reviewCard(payload: {
    card_id: number;
    rating: number;
    response_ms: number;
  }): Promise<{
    card_id: number;
    state: string;
    due_at: string;
    reps: number;
    lapses: number;
    next_interval_label: string;
  }> {
    return request("/api/srs/review", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
  },

  getSrsStats(): Promise<SrsStats> {
    return request<SrsStats>("/api/srs/stats");
  },
};
