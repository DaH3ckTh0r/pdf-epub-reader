// @vitest-environment happy-dom
import { beforeEach, describe, expect, test, vi } from 'vitest';

const mockFetch = vi.fn();
vi.stubGlobal('fetch', mockFetch);

vi.mock('@/services/ai/logger', () => ({
  aiLogger: { provider: { init: vi.fn(), error: vi.fn() } },
}));

vi.mock('@ai-sdk/openai-compatible', () => ({
  createOpenAICompatible: vi.fn(() => ({
    chatModel: vi.fn((id: string) => ({ id })),
    textEmbeddingModel: vi.fn((id: string) => ({ id })),
  })),
}));

import { resolveAIProvider } from '@/services/ai/providers';
import { DEFAULT_AI_SETTINGS } from '@/services/ai/constants';
import type { AISettings } from '@/services/ai/types';

const lmStudioModels = (ids: string[]) => ({
  ok: true,
  status: 200,
  json: async () => ({ data: ids.map((id) => ({ id })) }),
});

const settings = (overrides: Partial<AISettings> = {}): AISettings => ({
  ...DEFAULT_AI_SETTINGS,
  enabled: true,
  ...overrides,
});

describe('LM Studio default with OpenRouter fallback', () => {
  beforeEach(() => {
    mockFetch.mockReset();
  });

  test('LM Studio is the default provider', () => {
    expect(DEFAULT_AI_SETTINGS.provider).toBe('lmstudio');
    expect(DEFAULT_AI_SETTINGS.lmstudioBaseUrl).toBe('http://127.0.0.1:1234/v1');
  });

  test('uses LM Studio when it answers, without needing an API key', async () => {
    mockFetch.mockResolvedValueOnce(
      lmStudioModels(['text-embedding-nomic-embed-text-v1.5', 'phi-4']),
    );
    const provider = await resolveAIProvider(settings());

    expect(provider.id).toBe('lmstudio');
    expect(mockFetch).toHaveBeenCalledWith(
      'http://127.0.0.1:1234/v1/models',
      expect.objectContaining({ method: 'GET' }),
    );
    // with no models chosen in settings, picks what LM Studio lists
    expect(provider.getEmbeddingModelId()).toBe('text-embedding-nomic-embed-text-v1.5');
    expect(provider.getModel()).toEqual({ id: 'phi-4' });
  });

  test('models chosen in settings win over the auto-picked ones', async () => {
    mockFetch.mockResolvedValueOnce(lmStudioModels(['phi-4', 'qwen3', 'nomic-embed', 'bge-embed']));
    const provider = await resolveAIProvider(
      settings({ lmstudioModel: 'qwen3', lmstudioEmbeddingModel: 'bge-embed' }),
    );

    expect(provider.getModel()).toEqual({ id: 'qwen3' });
    expect(provider.getEmbeddingModelId()).toBe('bge-embed');
  });

  test('falls back to OpenRouter when LM Studio is unreachable and a key is set', async () => {
    mockFetch.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    const provider = await resolveAIProvider(settings({ openrouterApiKey: 'sk-or-test' }));

    expect(provider.id).toBe('openrouter');
  });

  test('falls back to OpenRouter when LM Studio answers with an error', async () => {
    mockFetch.mockResolvedValueOnce({ ok: false, status: 500 });
    const provider = await resolveAIProvider(settings({ openrouterApiKey: 'sk-or-test' }));

    expect(provider.id).toBe('openrouter');
  });

  test('explains what to do when LM Studio is down and no OpenRouter key is set', async () => {
    mockFetch.mockRejectedValueOnce(new TypeError('Failed to fetch'));

    await expect(resolveAIProvider(settings())).rejects.toThrow(
      /LM Studio isn't reachable at http:\/\/127\.0\.0\.1:1234\/v1.*OpenRouter API key/,
    );
  });

  test('other providers are used as configured, with no LM Studio probe', async () => {
    const provider = await resolveAIProvider(settings({ provider: 'ollama' }));

    expect(provider.id).toBe('ollama');
    expect(mockFetch).not.toHaveBeenCalled();
  });
});
