import type { AISettings } from './types';

// Where book embeddings come from. Claude has no embeddings API, so with the
// Claude provider they come from Ollama or an OpenAI-compatible server (LM
// Studio, OpenAI, ...), configured with that provider's settings.
export type EmbeddingSource = 'ollama' | 'openai-compatible';

export const embeddingSourceFor = (settings: AISettings): EmbeddingSource => {
  if (settings.provider === 'openrouter') return 'openai-compatible';
  if (settings.provider === 'anthropic') return settings.anthropicEmbeddingSource ?? 'ollama';
  return 'ollama';
};

export const embeddingModelIdFor = (settings: AISettings): string =>
  embeddingSourceFor(settings) === 'ollama'
    ? settings.ollamaEmbeddingModel || 'nomic-embed-text'
    : settings.openrouterEmbeddingModel || 'openai/text-embedding-3-small';

// OpenAI-compatible /models listings (LM Studio included) do not say which
// models embed; go by name. Keeps the chat and embedding pickers apart.
export const isLikelyEmbeddingModel = (id: string) =>
  /embed|bge|(^|[/-])e5-|gte-|minilm|nomic/i.test(id);
