import { OllamaProvider } from './OllamaProvider';
import { AnthropicProvider } from './AnthropicProvider';
import { OpenRouterProvider } from './OpenRouterProvider';
import type { AIProvider, AISettings } from '../types';

export { OllamaProvider, AnthropicProvider, OpenRouterProvider };

export function getAIProvider(settings: AISettings): AIProvider {
  switch (settings.provider) {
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
