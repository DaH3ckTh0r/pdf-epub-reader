import type { LanguageModel, EmbeddingModel } from 'ai';
import type { AssistantRoleId } from './roles';
import type { CitationStyle } from '@/utils/citation';

export type AIProviderName = 'lmstudio' | 'ollama' | 'anthropic' | 'openrouter';

export type IndexGranularity = 'chapter' | 'book';

export interface AIProvider {
  id: AIProviderName;
  name: string;
  requiresAuth: boolean;

  getModel(): LanguageModel;
  getEmbeddingModel(): EmbeddingModel;
  /** Id of the model getEmbeddingModel() returns; stored with an index to detect model changes. */
  getEmbeddingModelId(): string;

  isAvailable(): Promise<boolean>;
  healthCheck(): Promise<boolean>;
}

export interface AISettings {
  enabled: boolean;
  provider: AIProviderName;

  // LM Studio's OpenAI-compatible server. Empty model ids mean "pick from what LM Studio lists".
  lmstudioBaseUrl?: string;
  lmstudioModel?: string;
  lmstudioEmbeddingModel?: string;

  ollamaBaseUrl: string;
  ollamaModel: string;
  ollamaEmbeddingModel: string;

  // Claude through the Anthropic API, with the user's own key. Anthropic has no
  // embeddings API: indexing uses the Ollama embedding settings above.
  anthropicApiKey?: string;
  anthropicModel?: string;
  // Where Claude's book embeddings come from: Ollama, or the OpenAI-compatible
  // provider's base URL / key / embedding model (LM Studio, OpenAI, ...).
  anthropicEmbeddingSource?: 'ollama' | 'openai-compatible';

  // OpenAI-compatible provider (OpenRouter, Together, Groq, vLLM, ...).
  // Default base URL is OpenRouter's, but any compatible endpoint works.
  openrouterApiKey?: string;
  openrouterBaseUrl?: string;
  openrouterModel?: string;
  openrouterEmbeddingModel?: string;

  spoilerProtection: boolean;
  /** Who the assistant is in the AI tab (default: Reading Companion). */
  assistantRole?: AssistantRoleId;
  /** How a passage shared from the book references its page. */
  citationStyle?: CitationStyle;
  maxContextChunks: number;
  indexingMode: 'on-demand' | 'background';
  /**
   * How a book is cut for indexing: 'chapter' (default) embeds one TOC chapter
   * at a time; 'book' reads it as one text, with passages running across
   * chapters, embedded in fixed-size batches.
   */
  indexGranularity?: IndexGranularity;
  /**
   * Where book indexes are kept. PostgreSQL (with pgvector) is desktop only;
   * its connection string is kept in the OS keychain (see indexStore.ts).
   */
  indexStorage?: 'indexeddb' | 'postgres';

  /**
   * Reedy MVP retrieval (Turso vector + Tantivy FTS + CFI citations).
   * MVP is desktop-only — the runtime gate in `selectBackend()` enforces
   * isTauri() regardless of this flag. UI in M1.8 disables the toggle on web.
   */
  reedy?: {
    enabled: boolean;
    /**
     * 'mvp' (default) keeps the Phase 1B path: lookupPassage tool wired
     * through @assistant-ui/react's adapter. 'agent' switches the
     * notebook AI tab to the Phase 4 ReedyAssistant (custom AgentRuntime
     * + thread UI). Requires `reedy.enabled && isTauri() &&
     * runtime === 'agent'` to engage.
     */
    runtime?: 'mvp' | 'agent';
  };
}

export interface TextChunk {
  id: string;
  bookHash: string;
  sectionIndex: number;
  chapterIndex: number; // position of the TOC chapter this chunk was embedded with
  chapterTitle: string;
  text: string;
  embedding?: number[];
  pageNumber: number; // page number using Omnilector's 1500 chars/page formula
}

export interface ScoredChunk extends TextChunk {
  score: number;
  searchMethod: 'bm25' | 'vector' | 'hybrid';
}

export interface BookIndexMeta {
  bookHash: string;
  bookTitle: string;
  authorName: string;
  totalSections: number;
  totalChunks: number;
  embeddingModel: string;
  lastUpdated: number;
  granularity?: IndexGranularity;
}

export interface IndexingState {
  bookHash: string;
  status: 'idle' | 'indexing' | 'complete' | 'error';
  progress: number;
  chunksProcessed: number;
  totalChunks: number;
  error?: string;
}

export interface EmbeddingProgress {
  current: number;
  total: number;
  phase: 'chunking' | 'embedding' | 'indexing';
  chapterTitle?: string;
  /** What `current`/`total` count while embedding: chapters (default) or batches. */
  unit?: 'chapter' | 'batch';
}

// stored AI conversation for a book
export interface AIConversation {
  id: string;
  bookHash: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  /** Summary the model gets in place of the first `summaryMessageCount` messages. */
  summary?: string;
  summaryMessageCount?: number;
  /** Folder path within the book's sessions ("Characters/Elizabeth"); none = top level. */
  folder?: string;
}

// tokens one reply took, as reported by the provider
export interface AITokenUsage {
  inputTokens: number;
  outputTokens: number;
}

// single message in an AI conversation
export interface AIMessage {
  id: string;
  conversationId: string;
  role: 'user' | 'assistant';
  content: string;
  createdAt: number;
  usage?: AITokenUsage;
}
