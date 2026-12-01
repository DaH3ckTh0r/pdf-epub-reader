import type { AISettings } from './types';

export const ANTHROPIC_MODELS = [
  { id: 'claude-opus-5-5', label: 'Claude Opus 5.5' },
  { id: 'claude-sonnet-5-5', label: 'Claude Sonnet 5.5' },
  { id: 'claude-haiku-5-5', label: 'Claude Haiku 5.5' },
] as const;

export const DEFAULT_AI_SETTINGS: AISettings = {
  enabled: false,
  provider: 'lmstudio',

  lmstudioBaseUrl: 'http://127.0.0.1:1234/v1',
  lmstudioModel: '',
  lmstudioEmbeddingModel: '',

  ollamaBaseUrl: 'http://127.0.0.1:11434',
  ollamaModel: 'llama3.2',
  ollamaEmbeddingModel: 'nomic-embed-text',

  anthropicModel: 'claude-opus-5-5',

  openrouterBaseUrl: 'https://openrouter.ai/api/v1',
  openrouterModel: '',
  openrouterEmbeddingModel: '',

  spoilerProtection: true,
  assistantRole: 'companion',
  citationStyle: 'APA',
  maxContextChunks: 10,
  indexingMode: 'on-demand',
  reedy: { enabled: false },
};

export const getLMStudioBaseUrl = (settings: AISettings): string =>
  (settings.lmstudioBaseUrl || DEFAULT_AI_SETTINGS.lmstudioBaseUrl!).replace(/\/+$/, '');
