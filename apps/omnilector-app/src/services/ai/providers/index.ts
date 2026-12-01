import { OllamaProvider } from './OllamaProvider';
import { AnthropicProvider } from './AnthropicProvider';
import { OpenRouterProvider } from './OpenRouterProvider';
import { LMStudioProvider, fetchLMStudioModels } from './LMStudioProvider';
import { getLMStudioBaseUrl } from '../constants';
import { aiLogger } from '../logger';
import type { AIProvider, AISettings } from '../types';

export { OllamaProvider, AnthropicProvider, OpenRouterProvider, LMStudioProvider };

export function getAIProvider(settings: AISettings): AIProvider {
  switch (settings.provider) {
    case 'lmstudio':
      return new LMStudioProvider(settings);
    case 'ollama':
      return new OllamaProvider(settings);
    case 'anthropic':
      if (!settings.anthropicApiKey) {
        throw new Error('API key required for Claude');
      }
      return new AnthropicProvider(settings);
    case 'openrouter':
      // The key is optional: local servers such as LM Studio take none.
      return new OpenRouterProvider(settings);
    default:
      throw new Error(`Unknown provider: ${settings.provider}`);
  }
}

/**
 * The provider to use right now. For LM Studio, checks that its server answers
 * and falls back to OpenRouter (when an API key is set) if it doesn't.
 */
export async function resolveAIProvider(settings: AISettings): Promise<AIProvider> {
  if (settings.provider !== 'lmstudio') return getAIProvider(settings);

  const models = await fetchLMStudioModels(settings);
  if (models) return new LMStudioProvider(settings, models);

  const url = getLMStudioBaseUrl(settings);
  if (settings.openrouterApiKey) {
    aiLogger.provider.error('lmstudio', `not reachable at ${url}; falling back to OpenRouter`);
    return new OpenRouterProvider(settings);
  }
  throw new Error(
    `LM Studio isn't reachable at ${url}. Start its server, or add an OpenRouter API key in Settings → AI Assistant to use as a fallback.`,
  );
}
