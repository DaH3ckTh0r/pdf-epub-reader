import { createAnthropic } from '@ai-sdk/anthropic';
import type { LanguageModel, EmbeddingModel } from 'ai';
import type { AIProvider, AISettings, AIProviderName } from '../types';
import { aiLogger } from '../logger';
import { AI_TIMEOUTS } from '../utils/retry';
import { getAIFetch } from '../utils/httpFetch';
import { OllamaProvider } from './OllamaProvider';
import { OpenRouterProvider } from './OpenRouterProvider';
import { embeddingModelIdFor, embeddingSourceFor } from '../embeddingSource';

const ANTHROPIC_API = 'https://api.anthropic.com/v1';
const DEFAULT_MODEL = 'claude-opus-5-5';

/**
 * Claude through the Anthropic API, with the user's own API key.
 *
 * Chat goes to Claude; Anthropic has no embeddings API, so indexing a book
 * uses Ollama or an OpenAI-compatible server such as LM Studio
 * (`anthropicEmbeddingSource`), with that provider's settings.
 *
 * Like the other providers, HTTP goes through {@link getAIFetch}: in the Tauri
 * app that is the Rust HTTP transport, so no browser CORS applies.
 */
export class AnthropicProvider implements AIProvider {
  id: AIProviderName = 'anthropic';
  name = 'Claude (Anthropic)';
  requiresAuth = true;

  private settings: AISettings;
  private apiKey: string;
  private httpFetch: typeof fetch;
  private client: ReturnType<typeof createAnthropic>;

  constructor(settings: AISettings) {
    if (!settings.anthropicApiKey) {
      throw new Error('Anthropic API key required');
    }
    this.settings = settings;
    this.apiKey = settings.anthropicApiKey;
    this.httpFetch = getAIFetch();
    this.client = createAnthropic({ apiKey: this.apiKey, fetch: this.httpFetch });
    aiLogger.provider.init('anthropic', settings.anthropicModel || DEFAULT_MODEL);
  }

  getModel(): LanguageModel {
    return this.client(this.settings.anthropicModel || DEFAULT_MODEL);
  }

  getEmbeddingModel(): EmbeddingModel {
    return embeddingSourceFor(this.settings) === 'openai-compatible'
      ? new OpenRouterProvider(this.settings).getEmbeddingModel()
      : new OllamaProvider(this.settings).getEmbeddingModel();
  }

  getEmbeddingModelId(): string {
    return embeddingModelIdFor(this.settings);
  }

  async isAvailable(): Promise<boolean> {
    return !!this.apiKey;
  }

  // Listing models checks the key without spending tokens.
  async healthCheck(): Promise<boolean> {
    try {
      const response = await this.httpFetch(`${ANTHROPIC_API}/models`, {
        method: 'GET',
        headers: { 'x-api-key': this.apiKey, 'anthropic-version': '2023-06-01' },
        signal: AbortSignal.timeout(AI_TIMEOUTS.HEALTH_CHECK),
      });
      if (!response.ok) throw new Error(`Health check failed: ${response.status}`);
      return true;
    } catch (e) {
      aiLogger.provider.error('anthropic', `healthCheck failed: ${(e as Error).message}`);
      return false;
    }
  }
}
