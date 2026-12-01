import type { AIProviderName, AISettings } from '../types';
import { AI_TIMEOUTS } from '../utils/retry';
import { getLMStudioBaseUrl } from '../constants';
import { isLikelyEmbeddingModel } from '../embeddingSource';
import { OpenRouterProvider, fetchOpenRouterModels } from './OpenRouterProvider';

/** Model ids LM Studio's server lists, or null when it can't be reached. */
export async function fetchLMStudioModels(settings: AISettings): Promise<string[] | null> {
  // Not AbortSignal.timeout: tauriFetch cancels from the signal's abort listener
  // without handling the result, so a timer firing after the request settled
  // leaves an unhandled "resource id is invalid" rejection.
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), AI_TIMEOUTS.HEALTH_CHECK);
  try {
    const models = await fetchOpenRouterModels(getLMStudioBaseUrl(settings), '', controller.signal);
    return models.map((m) => m.id);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * LM Studio's local server through the keyless OpenAI-compatible provider, with
 * its own base URL and models. Models left on "Automatic" are picked from what
 * the server lists.
 */
export class LMStudioProvider extends OpenRouterProvider {
  override id: AIProviderName = 'lmstudio';
  override name = 'LM Studio (Local)';
  override requiresAuth = false;

  constructor(settings: AISettings, availableModels: string[] = []) {
    super({
      ...settings,
      openrouterBaseUrl: getLMStudioBaseUrl(settings),
      openrouterApiKey: '',
      openrouterModel:
        settings.lmstudioModel || availableModels.find((id) => !isLikelyEmbeddingModel(id)) || '',
      openrouterEmbeddingModel:
        settings.lmstudioEmbeddingModel || availableModels.find(isLikelyEmbeddingModel) || '',
    });
  }
}
