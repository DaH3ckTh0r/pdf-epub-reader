// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_AI_SETTINGS } from '@/services/ai/constants';

const h = vi.hoisted(() => ({
  settings: { aiSettings: {} as Record<string, unknown> },
  saveSettings: vi.fn(async () => {}),
}));

vi.mock('@/hooks/useTranslation', () => ({
  useTranslation: () => (key: string, vars?: Record<string, string>) =>
    key.replace(/\{\{(\w+)\}\}/g, (_, k) => vars?.[k] ?? ''),
}));
const appService = vi.hoisted(() => ({ isDesktopApp: true }));
vi.mock('@/context/EnvContext', () => ({ useEnv: () => ({ envConfig: {}, appService }) }));
vi.mock('@/store/settingsStore', () => ({
  useSettingsStore: () => ({
    settings: h.settings,
    setSettings: vi.fn(),
    saveSettings: h.saveSettings,
  }),
}));
vi.mock('@/services/environment', () => ({ isTauriAppPlatform: () => true }));
vi.mock('@/services/reedy/instrumentation', () => ({ exportReedyMetricsBundle: vi.fn() }));
const mcp = vi.hoisted(() => ({
  text: '{\n  "mcpServers": {}\n}\n',
  saveMcpConfig: vi.fn(async (..._args: unknown[]) => {}),
}));
vi.mock('@/services/ai/mcp/mcpConfig', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/services/ai/mcp/mcpConfig')>()),
  readMcpConfig: vi.fn(async () => mcp.text),
  saveMcpConfig: mcp.saveMcpConfig,
}));
vi.mock('@/services/ai/providers/OpenRouterProvider', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/services/ai/providers/OpenRouterProvider')>()),
  fetchOpenRouterModels: vi.fn(async () => []),
}));

vi.mock('@/components/settings/OllamaServerRow', () => ({
  default: ({ baseUrl }: { baseUrl: string }) => <div data-testid='ollama-server'>{baseUrl}</div>,
}));
// Ollama's model list is fetched on mount; no server in tests.
vi.stubGlobal(
  'fetch',
  vi.fn(async () => {
    throw new Error('offline');
  }),
);

import AIPanel from '@/components/settings/AIPanel';
import { fetchOpenRouterModels } from '@/services/ai/providers/OpenRouterProvider';

const renderPanel = (ai: Record<string, unknown> = {}) => {
  h.settings.aiSettings = { ...DEFAULT_AI_SETTINGS, enabled: true, ...ai };
  return render(<AIPanel />);
};

describe('AIPanel providers', () => {
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it('offers Claude and no longer offers AI Gateway', () => {
    renderPanel();
    expect(screen.getByText('Claude (Anthropic)')).toBeTruthy();
    expect(screen.queryByText('AI Gateway (Cloud)')).toBeNull();
  });

  it('configures Claude with a key, the Claude models and Ollama embeddings', () => {
    renderPanel({ provider: 'anthropic' });

    expect(screen.getByText('Claude Configuration')).toBeTruthy();
    expect(screen.getByPlaceholderText('sk-ant-...')).toBeTruthy();
    const options = [...screen.getByDisplayValue('Claude Opus 5.5').querySelectorAll('option')];
    expect(options.map((o) => o.value)).toEqual([
      'claude-opus-5-5',
      'claude-sonnet-5-5',
      'claude-haiku-5-5',
    ]);
    expect(screen.getByText('Embeddings Server (Ollama)')).toBeTruthy();
    expect(screen.getByDisplayValue('nomic-embed-text')).toBeTruthy();
  });

  it('lets Claude take embeddings from LM Studio instead of Ollama', () => {
    renderPanel({ provider: 'anthropic' });

    fireEvent.change(screen.getByLabelText('Embeddings'), {
      target: { value: 'openai-compatible' },
    });
    expect(screen.queryByText('Embeddings Server (Ollama)')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'LM Studio' }));

    expect(screen.getByDisplayValue('http://127.0.0.1:1234/v1')).toBeTruthy();
    expect(h.saveSettings).toHaveBeenCalledWith(
      {},
      expect.objectContaining({
        aiSettings: expect.objectContaining({ anthropicEmbeddingSource: 'openai-compatible' }),
      }),
    );
  });

  it('defaults to LM Studio, with OpenRouter below as its fallback', async () => {
    vi.mocked(fetchOpenRouterModels).mockImplementation(async (baseUrl) =>
      baseUrl === 'http://127.0.0.1:1234/v1'
        ? [{ id: 'microsoft/phi-4' }, { id: 'text-embedding-nomic-embed-text-v1.5' }]
        : [],
    );
    renderPanel();

    expect(screen.getByText('LM Studio Configuration')).toBeTruthy();
    expect(screen.getByText('OpenRouter Fallback')).toBeTruthy();
    expect(screen.getByDisplayValue('https://openrouter.ai/api/v1')).toBeTruthy();
    // chat and embedding pickers each list their kind of model, after "Automatic"
    await waitFor(() => expect(screen.getAllByText('microsoft/phi-4')).toHaveLength(1));
    const [chat, embedding] = screen
      .getAllByDisplayValue('Automatic')
      .map((el) => [...el.querySelectorAll('option')].map((o) => o.value));
    expect(chat).toEqual(['', 'microsoft/phi-4']);
    expect(embedding).toEqual(['', 'text-embedding-nomic-embed-text-v1.5']);
  });

  it("says when LM Studio isn't reachable", async () => {
    vi.mocked(fetchOpenRouterModels).mockImplementation(async (baseUrl) => {
      if (baseUrl === 'http://127.0.0.1:1234/v1') throw new Error('offline');
      return [];
    });
    renderPanel();

    expect(
      await screen.findByText("LM Studio isn't reachable. OpenRouter is used while it's down."),
    ).toBeTruthy();
  });

  it('fills in the LM Studio endpoint from its preset', () => {
    renderPanel({ provider: 'openrouter' });

    fireEvent.click(screen.getByRole('button', { name: 'LM Studio' }));

    expect(screen.getByDisplayValue('http://127.0.0.1:1234/v1')).toBeTruthy();
  });

  // LM Studio needs no key: the model list loads from the URL alone.
  it('lists the models of a keyless endpoint', async () => {
    renderPanel({ provider: 'openrouter', openrouterBaseUrl: 'http://127.0.0.1:1234/v1' });

    await waitFor(() =>
      expect(fetchOpenRouterModels).toHaveBeenCalledWith('http://127.0.0.1:1234/v1', ''),
    );
  });

  // /v1/models does not say which models embed; picking a chat model such as
  // phi-4 makes LM Studio answer "No models loaded" when the book is indexed.
  it('lists embedding models first in the embedding picker', async () => {
    vi.mocked(fetchOpenRouterModels).mockResolvedValueOnce([
      { id: 'microsoft/phi-4' },
      { id: 'text-embedding-nomic-embed-text-v1.5' },
      { id: 'qwen/qwen3.5-9b' },
      { id: 'BAAI/bge-m3' },
    ]);
    renderPanel({ provider: 'openrouter', openrouterBaseUrl: 'http://127.0.0.1:1234/v1' });

    const picker = await screen.findByLabelText('Embedding Model');
    const groups = [...picker.querySelectorAll('optgroup')].map((g) => ({
      label: g.label,
      ids: [...g.querySelectorAll('option')].map((o) => o.value),
    }));
    expect(groups).toEqual([
      { label: 'Embedding models', ids: ['BAAI/bge-m3', 'text-embedding-nomic-embed-text-v1.5'] },
      { label: 'Other models', ids: ['microsoft/phi-4', 'qwen/qwen3.5-9b'] },
    ]);
  });

  it('fills in the OpenAI endpoint from its preset', () => {
    renderPanel({ provider: 'openrouter' });

    fireEvent.click(screen.getByRole('button', { name: 'OpenAI' }));

    expect(screen.getByDisplayValue('https://api.openai.com/v1')).toBeTruthy();
  });

  it('offers to start the Ollama server on this computer', async () => {
    renderPanel({ provider: 'ollama', ollamaBaseUrl: 'http://127.0.0.1:11434' });

    expect((await screen.findByTestId('ollama-server')).textContent).toBe('http://127.0.0.1:11434');
  });

  it('does not offer to start a server on another machine', () => {
    renderPanel({ provider: 'ollama', ollamaBaseUrl: 'http://gpu-box:11434' });

    expect(screen.queryByTestId('ollama-server')).toBeNull();
  });

  it('offers to start Ollama for Claude embeddings too', () => {
    renderPanel({ provider: 'anthropic', ollamaBaseUrl: 'http://localhost:11434' });

    expect(screen.getByTestId('ollama-server')).toBeTruthy();
  });

  // mcp.json is edited in the app: the system file manager can't open it
  // everywhere (on Linux, revealing a file crashes the opener plugin).
  it('edits mcp.json in the app and saves it', async () => {
    renderPanel();

    fireEvent.click(screen.getByRole('button', { name: 'Edit mcp.json' }));
    const editor = (await screen.findByLabelText('mcp.json')) as HTMLTextAreaElement;
    expect(editor.value).toBe(mcp.text);

    const next = '{ "mcpServers": { "huggingface": { "url": "https://huggingface.co/mcp" } } }';
    fireEvent.change(editor, { target: { value: next } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(mcp.saveMcpConfig).toHaveBeenCalledWith(appService, next));
    expect(await screen.findByText('Saved. Servers on: huggingface')).toBeTruthy();
    expect(screen.queryByLabelText('mcp.json')).toBeNull();
  });

  it('does not save mcp.json that is not valid', async () => {
    renderPanel();

    fireEvent.click(screen.getByRole('button', { name: 'Edit mcp.json' }));
    fireEvent.change(await screen.findByLabelText('mcp.json'), { target: { value: '{ "mcp' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(mcp.saveMcpConfig).not.toHaveBeenCalled();
    expect(screen.getByLabelText('mcp.json')).toBeTruthy();
  });
});
