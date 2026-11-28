// @vitest-environment happy-dom
import { describe, test, expect, vi, beforeEach } from 'vitest';

// mock fetch for provider tests
const mockFetch = vi.fn();
vi.stubGlobal('fetch', mockFetch);

// mock logger
vi.mock('@/services/ai/logger', () => ({
  aiLogger: {
    provider: {
      init: vi.fn(),
      error: vi.fn(),
    },
  },
}));

// mock ai-sdk-ollama
vi.mock('ai-sdk-ollama', () => ({
  createOllama: vi.fn(() => {
    const ollamaFn = Object.assign(vi.fn(), {
      embeddingModel: vi.fn(),
    });
    return ollamaFn;
  }),
}));

// mock @ai-sdk/anthropic: the client is a function of the model id.
const anthropicClient = vi.hoisted(() => vi.fn((modelId: string) => ({ modelId })));
vi.mock('@ai-sdk/anthropic', () => ({
  createAnthropic: vi.fn(() => anthropicClient),
}));

// mock @ai-sdk/openai-compatible so OpenRouterProvider can be constructed
// without going over the network during unit tests.
vi.mock('@ai-sdk/openai-compatible', () => ({
  createOpenAICompatible: vi.fn(() => ({
    chatModel: vi.fn(),
    textEmbeddingModel: vi.fn(),
  })),
}));

import { OllamaProvider } from '@/services/ai/providers/OllamaProvider';
import { AnthropicProvider } from '@/services/ai/providers/AnthropicProvider';
import { createOllama } from 'ai-sdk-ollama';
import { createAnthropic } from '@ai-sdk/anthropic';
import { createOpenAICompatible } from '@ai-sdk/openai-compatible';
import { OpenRouterProvider } from '@/services/ai/providers/OpenRouterProvider';
import { getAIProvider } from '@/services/ai/providers';
import type { AISettings } from '@/services/ai/types';
import { DEFAULT_AI_SETTINGS } from '@/services/ai/constants';

describe('OllamaProvider', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  test('should create provider with default settings', () => {
    const settings: AISettings = { ...DEFAULT_AI_SETTINGS, enabled: true };
    const provider = new OllamaProvider(settings);

    expect(provider.id).toBe('ollama');
    expect(provider.name).toBe('Ollama (Local)');
    expect(provider.requiresAuth).toBe(false);
  });

  test('isAvailable should return true when Ollama responds', async () => {
    mockFetch.mockResolvedValueOnce({ ok: true });
    const settings: AISettings = { ...DEFAULT_AI_SETTINGS, enabled: true };
    const provider = new OllamaProvider(settings);

    const result = await provider.isAvailable();
    expect(result).toBe(true);
  });

  test('isAvailable should return false when Ollama not running', async () => {
    mockFetch.mockRejectedValueOnce(new Error('Connection refused'));
    const settings: AISettings = { ...DEFAULT_AI_SETTINGS, enabled: true };
    const provider = new OllamaProvider(settings);

    const result = await provider.isAvailable();
    expect(result).toBe(false);
  });

  test('healthCheck should verify model exists', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: () =>
        Promise.resolve({ models: [{ name: 'llama3.2:latest' }, { name: 'nomic-embed:latest' }] }),
    });
    const settings: AISettings = {
      ...DEFAULT_AI_SETTINGS,
      enabled: true,
      ollamaModel: 'llama3.2',
      ollamaEmbeddingModel: 'nomic-embed',
    };
    const provider = new OllamaProvider(settings);

    const result = await provider.healthCheck();
    expect(result).toBe(true);
  });

  test('healthCheck should return false if model not found', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: () =>
        Promise.resolve({ models: [{ name: 'other-model' }, { name: 'nomic-embed:latest' }] }),
    });
    const settings: AISettings = {
      ...DEFAULT_AI_SETTINGS,
      enabled: true,
      ollamaModel: 'llama3.2',
      ollamaEmbeddingModel: 'nomic-embed',
    };
    const provider = new OllamaProvider(settings);

    const result = await provider.healthCheck();
    expect(result).toBe(false);
  });
});

describe('AnthropicProvider', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  const claude = (overrides: Partial<AISettings> = {}): AISettings => ({
    ...DEFAULT_AI_SETTINGS,
    enabled: true,
    provider: 'anthropic',
    anthropicApiKey: 'sk-ant-test',
    ...overrides,
  });

  test('throws without an API key', () => {
    expect(() => new AnthropicProvider(claude({ anthropicApiKey: '' }))).toThrow(
      'Anthropic API key required',
    );
  });

  test('is a keyed provider named Claude', () => {
    const provider = new AnthropicProvider(claude());
    expect(provider.id).toBe('anthropic');
    expect(provider.name).toBe('Claude (Anthropic)');
    expect(provider.requiresAuth).toBe(true);
    expect(createAnthropic).toHaveBeenCalledWith(
      expect.objectContaining({ apiKey: 'sk-ant-test' }),
    );
  });

  test('chats with Claude Opus 5.5 unless another model is chosen', () => {
    expect(new AnthropicProvider(claude()).getModel()).toEqual({ modelId: 'claude-opus-5-5' });
    expect(
      new AnthropicProvider(claude({ anthropicModel: 'claude-haiku-5-5' })).getModel(),
    ).toEqual({ modelId: 'claude-haiku-5-5' });
  });

  // Anthropic has no embeddings API: indexing a book uses the local Ollama
  // embedding model from the Ollama settings.
  test('takes embeddings from the Ollama settings', () => {
    new AnthropicProvider(
      claude({ ollamaBaseUrl: 'http://10.0.0.5:11434', ollamaEmbeddingModel: 'bge-m3' }),
    ).getEmbeddingModel();

    expect(createOllama).toHaveBeenCalledWith(
      expect.objectContaining({ baseURL: 'http://10.0.0.5:11434' }),
    );
    const ollama = vi.mocked(createOllama).mock.results.at(-1)!.value as {
      embeddingModel: ReturnType<typeof vi.fn>;
    };
    expect(ollama.embeddingModel).toHaveBeenCalledWith('bge-m3');
  });

  test('can take embeddings from LM Studio or another OpenAI-compatible server', () => {
    new AnthropicProvider(
      claude({
        anthropicEmbeddingSource: 'openai-compatible',
        openrouterBaseUrl: 'http://127.0.0.1:1234/v1',
        openrouterEmbeddingModel: 'text-embedding-nomic-embed-text-v1.5',
      }),
    ).getEmbeddingModel();

    expect(createOpenAICompatible).toHaveBeenCalledWith(
      expect.objectContaining({ baseURL: 'http://127.0.0.1:1234/v1' }),
    );
    const client = vi.mocked(createOpenAICompatible).mock.results.at(-1)!.value as {
      textEmbeddingModel: ReturnType<typeof vi.fn>;
    };
    expect(client.textEmbeddingModel).toHaveBeenCalledWith('text-embedding-nomic-embed-text-v1.5');
    expect(createOllama).not.toHaveBeenCalled();
  });

  test('healthCheck lists models with the key, spending no tokens', async () => {
    mockFetch.mockResolvedValueOnce({ ok: true });
    const result = await new AnthropicProvider(claude()).healthCheck();

    expect(result).toBe(true);
    expect(mockFetch).toHaveBeenCalledWith(
      'https://api.anthropic.com/v1/models',
      expect.objectContaining({
        method: 'GET',
        headers: expect.objectContaining({ 'x-api-key': 'sk-ant-test' }),
      }),
    );
  });

  test('healthCheck fails on a rejected key', async () => {
    mockFetch.mockResolvedValueOnce({ ok: false, status: 401 });
    expect(await new AnthropicProvider(claude()).healthCheck()).toBe(false);
  });
});

describe('OpenRouterProvider', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  // Local OpenAI-compatible servers (LM Studio, llama.cpp, vLLM) need no key.
  test('works without an API key for a local server such as LM Studio', async () => {
    const settings: AISettings = {
      ...DEFAULT_AI_SETTINGS,
      enabled: true,
      provider: 'openrouter',
      openrouterBaseUrl: 'http://127.0.0.1:1234/v1',
      openrouterApiKey: '',
    };
    const provider = new OpenRouterProvider(settings);
    mockFetch.mockResolvedValueOnce({ ok: true });

    expect(await provider.healthCheck()).toBe(true);
    const [url, init] = mockFetch.mock.calls.at(-1)! as [string, RequestInit];
    expect(url).toBe('http://127.0.0.1:1234/v1/models');
    expect(init.headers).not.toHaveProperty('Authorization');
  });

  test('should create provider with API key and default base URL', () => {
    const settings: AISettings = {
      ...DEFAULT_AI_SETTINGS,
      enabled: true,
      provider: 'openrouter',
      openrouterApiKey: 'sk-or-test',
    };
    const provider = new OpenRouterProvider(settings);

    expect(provider.id).toBe('openrouter');
    expect(provider.name).toBe('OpenRouter (Custom)');
    expect(provider.requiresAuth).toBe(true);
  });

  test('isAvailable should return true if key exists', async () => {
    const settings: AISettings = {
      ...DEFAULT_AI_SETTINGS,
      enabled: true,
      provider: 'openrouter',
      openrouterApiKey: 'sk-or-test',
    };
    const provider = new OpenRouterProvider(settings);

    expect(await provider.isAvailable()).toBe(true);
  });

  test('healthCheck succeeds when /models responds OK', async () => {
    mockFetch.mockResolvedValueOnce({ ok: true, status: 200 });
    const settings: AISettings = {
      ...DEFAULT_AI_SETTINGS,
      enabled: true,
      provider: 'openrouter',
      openrouterApiKey: 'sk-or-test',
      openrouterBaseUrl: 'https://openrouter.ai/api/v1',
    };
    const provider = new OpenRouterProvider(settings);

    expect(await provider.healthCheck()).toBe(true);
    // verifies we hit `${baseUrl}/models` with the Authorization header
    expect(mockFetch).toHaveBeenCalledWith(
      'https://openrouter.ai/api/v1/models',
      expect.objectContaining({
        method: 'GET',
        headers: expect.objectContaining({ Authorization: 'Bearer sk-or-test' }),
      }),
    );
  });

  test('healthCheck returns false when /models fails', async () => {
    mockFetch.mockResolvedValueOnce({ ok: false, status: 401 });
    const settings: AISettings = {
      ...DEFAULT_AI_SETTINGS,
      enabled: true,
      provider: 'openrouter',
      openrouterApiKey: 'sk-or-bad',
    };
    const provider = new OpenRouterProvider(settings);

    expect(await provider.healthCheck()).toBe(false);
  });

  test('healthCheck strips trailing slashes from base URL', async () => {
    mockFetch.mockResolvedValueOnce({ ok: true, status: 200 });
    const settings: AISettings = {
      ...DEFAULT_AI_SETTINGS,
      enabled: true,
      provider: 'openrouter',
      openrouterApiKey: 'sk-or-test',
      openrouterBaseUrl: 'https://example.com/v1////',
    };
    const provider = new OpenRouterProvider(settings);

    await provider.healthCheck();
    expect(mockFetch).toHaveBeenCalledWith('https://example.com/v1/models', expect.any(Object));
  });
});

describe('getAIProvider', () => {
  test('should return OllamaProvider for ollama', () => {
    const settings: AISettings = { ...DEFAULT_AI_SETTINGS, enabled: true, provider: 'ollama' };
    const provider = getAIProvider(settings);

    expect(provider.id).toBe('ollama');
  });

  test('should return AnthropicProvider for anthropic', () => {
    const settings: AISettings = {
      ...DEFAULT_AI_SETTINGS,
      enabled: true,
      provider: 'anthropic',
      anthropicApiKey: 'sk-ant-test',
    };
    expect(getAIProvider(settings).id).toBe('anthropic');
  });

  test('getAIProvider throws when Claude has no API key', () => {
    const settings: AISettings = { ...DEFAULT_AI_SETTINGS, enabled: true, provider: 'anthropic' };
    expect(() => getAIProvider(settings)).toThrow('API key required for Claude');
  });

  test('no longer knows the removed AI Gateway provider', () => {
    const settings = { ...DEFAULT_AI_SETTINGS, provider: 'ai-gateway' as unknown } as AISettings;
    expect(() => getAIProvider(settings)).toThrow('Unknown provider');
  });

  test('should return OpenRouterProvider for openrouter', () => {
    const settings: AISettings = {
      ...DEFAULT_AI_SETTINGS,
      enabled: true,
      provider: 'openrouter',
      openrouterApiKey: 'sk-or-test',
    };
    const provider = getAIProvider(settings);

    expect(provider.id).toBe('openrouter');
  });

  test('getAIProvider accepts an OpenAI-compatible endpoint without a key', () => {
    const settings: AISettings = {
      ...DEFAULT_AI_SETTINGS,
      enabled: true,
      provider: 'openrouter',
      openrouterBaseUrl: 'http://127.0.0.1:1234/v1',
    };
    expect(getAIProvider(settings).id).toBe('openrouter');
  });

  test('should throw for unknown provider', () => {
    const settings = {
      ...DEFAULT_AI_SETTINGS,
      enabled: true,
      provider: 'unknown' as unknown,
    } as AISettings;

    expect(() => getAIProvider(settings)).toThrow('Unknown provider');
  });
});
