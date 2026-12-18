export type VocabStatus = "new" | "learning" | "known" | "ignored";

export interface LanguageInfo {
  code: string;
  name: string;
  enabled: boolean;
  tts_voice: string;
  note: string;
}

export interface SettingsOut {
  llm_provider: string;
  llm_model: string;
  openai_base_url: string;
  has_gemini_key: boolean;
  has_openai_key: boolean;
  gemini_key_masked: string;
  openai_key_masked: string;
  default_min_cefr: string;
  daily_new_limit: number;
  languages: LanguageInfo[];
}

export interface DocumentSummary {
  id: number;
  title: string;
  filename: string;
  source_type: string;
  language: string;
  status: string;
  error_message: string | null;
  page_count: number;
  word_count: number;
  created_at: string;
  vocab_total: number;
  vocab_new: number;
  vocab_learning: number;
  vocab_known: number;
}

export interface VocabOccurrence {
  vocab_id: number;
  document_id: number;
  language: string;
  lemma: string;
  display_form: string;
  surface_form: string;
  pos: string | null;
  cefr_level: string;
  zipf_score: number;
  ipa: string | null;
  meaning_vi: string | null;
  meaning_en: string | null;
  contextual_meaning_vi: string | null;
  usage_note: string | null;
  collocations: string[];
  grammar_meta: Record<string, unknown>;
  enriched_by: string;
  status: VocabStatus;
  doc_frequency: number;
  priority_score: number;
  sentence_id: number;
  sentence_text: string;
  page_no: number;
}

export interface DocumentDetail {
  document: DocumentSummary;
  vocab: VocabOccurrence[];
  total_filtered: number;
}

export interface VocabBankItem {
  vocab_id: number;
  language: string;
  lemma: string;
  display_form: string;
  pos: string | null;
  cefr_level: string;
  zipf_score: number;
  ipa: string | null;
  meaning_vi: string | null;
  meaning_en: string | null;
  usage_note: string | null;
  collocations: string[];
  grammar_meta: Record<string, unknown>;
  enriched_by: string;
  status: VocabStatus;
  example_sentence: string | null;
  document_title: string | null;
  updated_at: string;
}

export interface DueCard {
  card_id: number;
  vocab_id: number;
  language: string;
  lemma: string;
  display_form: string;
  pos: string | null;
  cefr_level: string;
  ipa: string | null;
  meaning_vi: string | null;
  meaning_en: string | null;
  usage_note: string | null;
  collocations: string[];
  card_type: "flashcard" | "cloze";
  prompt: {
    word?: string;
    cloze_sentence?: string;
    hint_vi?: string;
    context_sentence?: string;
    surface_form?: string;
  };
  answer: {
    word?: string;
    completed_sentence?: string;
    meaning_vi?: string;
    meaning_en?: string;
    ipa?: string;
    pos?: string;
  };
  state: string;
  reps: number;
  lapses: number;
  due_at: string;
  interval_previews: Record<string, string>;
}

export interface DueQueueResponse {
  due_total: number;
  new_today_remaining: number;
  cards: DueCard[];
}

export interface SrsStats {
  due_now: number;
  reviewed_today: number;
  total_cards: number;
  vocab_total: number;
  vocab_new: number;
  vocab_learning: number;
  vocab_known: number;
  vocab_ignored: number;
  retention_rate: number;
  current_streak_days?: number;
  longest_streak_days?: number;
  cefr_breakdown: Record<string, number>;
  daily_reviews: { date: string; count: number }[];
}

export interface VocabUpdatePayload {
  meaning_vi?: string;
  meaning_en?: string;
  ipa?: string;
  pos?: string;
  usage_note?: string;
  collocations?: string[];
}

export interface QuizQuestion {
  vocab_id: number;
  lemma: string;
  display_form: string;
  language: string;
  cefr_level: string;
  ipa: string | null;
  prompt_sentence: string;
  correct_answer: string;
  options: string[];
  meaning_vi: string | null;
}

export interface QuizResponse {
  total: number;
  questions: QuizQuestion[];
}

export interface SeedSamplesResponse {
  documents_added: number;
  documents_skipped: number;
  starter_vocab_enriched: number;
  cards_created: number;
  total_documents: number;
}
