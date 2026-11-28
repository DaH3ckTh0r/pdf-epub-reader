// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_AI_SETTINGS } from '@/services/ai/constants';

const h = vi.hoisted(() => ({
  settings: { aiSettings: {} as Record<string, unknown> },
  setSettings: vi.fn(),
  saveSettings: vi.fn(async () => {}),
  ollamaFetch: vi.fn(),
}));

vi.mock('@/hooks/useTranslation', () => ({ useTranslation: () => (key: string) => key }));
vi.mock('@/context/EnvContext', () => ({ useEnv: () => ({ envConfig: {} }) }));
vi.mock('@/store/settingsStore', () => ({
  useSettingsStore: () => ({
    settings: h.settings,
    setSettings: h.setSettings,
    saveSettings: h.saveSettings,
  }),
}));
vi.mock('@/services/ai/providers/OpenRouterProvider', () => ({
  fetchOpenRouterModels: vi.fn(async () => [
    { id: 'microsoft/phi-4' },
    { id: 'text-embedding-nomic-embed-text-v1.5' },
    { id: 'qwen/qwen3.5-9b' },
  ]),
}));
vi.mock('@/services/ai/utils/httpFetch', () => ({ getAIFetch: () => h.ollamaFetch }));

import ModelPicker from '@/app/reader/components/notebook/ModelPicker';

const renderPicker = (ai: Record<string, unknown>) => {
  h.settings.aiSettings = { ...DEFAULT_AI_SETTINGS, enabled: true, ...ai };
  return render(<ModelPicker />);
};
const picker = () => screen.getByLabelText('AI Model') as HTMLSelectElement;
const values = () => [...picker().querySelectorAll('option')].map((o) => o.value);
const savedAi = () =>
  (
    h.saveSettings.mock.calls.at(-1) as unknown as [
      unknown,
      { aiSettings: Record<string, unknown> },
    ]
  )[1].aiSettings;

// The AI tab picks the chat model of the provider set in Settings; the change
// is saved, so the next question goes to the new model.
describe('ModelPicker', () => {
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it('offers the Claude models and saves the one picked', async () => {
    renderPicker({ provider: 'anthropic', anthropicModel: 'claude-opus-5-5' });

    expect(values()).toEqual(['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5']);
    expect(picker().value).toBe('claude-opus-5-5');

    fireEvent.change(picker(), { target: { value: 'claude-haiku-5-5' } });

    await waitFor(() => expect(savedAi()['anthropicModel']).toBe('claude-haiku-5-5'));
  });

  it("lists an OpenAI-compatible server's chat models, not its embedding models", async () => {
    renderPicker({
      provider: 'openrouter',
      openrouterBaseUrl: 'http://127.0.0.1:1234/v1',
      openrouterModel: 'microsoft/phi-4',
    });

    await waitFor(() => expect(values()).toEqual(['microsoft/phi-4', 'qwen/qwen3.5-9b']));
    fireEvent.change(picker(), { target: { value: 'qwen/qwen3.5-9b' } });

    await waitFor(() => expect(savedAi()['openrouterModel']).toBe('qwen/qwen3.5-9b'));
  });

  it('lists the models of the Ollama server', async () => {
    h.ollamaFetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({ models: [{ name: 'llama3.2' }, { name: 'mistral' }] }),
    });
    renderPicker({ provider: 'ollama', ollamaModel: 'llama3.2' });

    await waitFor(() => expect(values()).toEqual(['llama3.2', 'mistral']));
    expect(h.ollamaFetch).toHaveBeenCalledWith(
      'http://127.0.0.1:11434/api/tags',
      expect.anything(),
    );
  });

  it('keeps showing the configured model when the list cannot be loaded', async () => {
    h.ollamaFetch.mockRejectedValueOnce(new Error('offline'));
    renderPicker({ provider: 'ollama', ollamaModel: 'llama3.2' });

    await waitFor(() => expect(h.ollamaFetch).toHaveBeenCalled());
    expect(values()).toEqual(['llama3.2']);
  });
});
