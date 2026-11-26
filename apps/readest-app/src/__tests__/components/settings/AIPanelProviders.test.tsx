// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_AI_SETTINGS } from '@/services/ai/constants';

const h = vi.hoisted(() => ({
  settings: { aiSettings: {} as Record<string, unknown> },
  saveSettings: vi.fn(async () => {}),
}));

vi.mock('@/hooks/useTranslation', () => ({ useTranslation: () => (key: string) => key }));
vi.mock('@/context/EnvContext', () => ({ useEnv: () => ({ envConfig: {}, appService: {} }) }));
vi.mock('@/store/settingsStore', () => ({
  useSettingsStore: () => ({
    settings: h.settings,
    setSettings: vi.fn(),
    saveSettings: h.saveSettings,
  }),
}));
vi.mock('@/services/environment', () => ({ isTauriAppPlatform: () => true }));
vi.mock('@/services/reedy/instrumentation', () => ({ exportReedyMetricsBundle: vi.fn() }));
vi.mock('@/services/ai/providers/OpenRouterProvider', () => ({
  fetchOpenRouterModels: vi.fn(async () => []),
}));

import AIPanel from '@/components/settings/AIPanel';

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

  it('fills in the OpenAI endpoint from its preset', () => {
    renderPanel({ provider: 'openrouter' });

    fireEvent.click(screen.getByRole('button', { name: 'OpenAI' }));

    expect(screen.getByDisplayValue('https://api.openai.com/v1')).toBeTruthy();
  });
});
