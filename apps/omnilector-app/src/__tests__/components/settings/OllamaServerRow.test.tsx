// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  status: { path: '/usr/local/bin/ollama' as string | null, managed: false },
  reachable: false,
  invoke: vi.fn(),
  openUrl: vi.fn(async () => {}),
}));

vi.mock('@/hooks/useTranslation', () => ({ useTranslation: () => (key: string) => key }));
vi.mock('@tauri-apps/api/core', () => ({ invoke: h.invoke }));
vi.mock('@tauri-apps/plugin-opener', () => ({ openUrl: h.openUrl }));
vi.mock('@/services/ai/utils/httpFetch', () => ({
  getAIFetch: () => async () => {
    if (!h.reachable) throw new Error('connection refused');
    return { ok: true };
  },
}));

import OllamaServerRow from '@/components/settings/OllamaServerRow';

beforeEach(() => {
  h.status = { path: '/usr/local/bin/ollama', managed: false };
  h.reachable = false;
  h.invoke.mockImplementation(async (cmd: string) => {
    if (cmd === 'ollama_server_status') return { ...h.status };
    if (cmd === 'start_ollama_server') {
      h.status.managed = true;
      h.reachable = true;
    }
    if (cmd === 'stop_ollama_server') {
      h.status.managed = false;
      h.reachable = false;
    }
    return undefined;
  });
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const renderRow = (onStarted = vi.fn()) =>
  render(<OllamaServerRow baseUrl='http://127.0.0.1:11434' onStarted={onStarted} />);

// The Ollama settings start and stop a local `ollama serve`, so a reader with
// Ollama installed doesn't need a terminal to bring the server up.
describe('OllamaServerRow', () => {
  it('starts the installed server and reports it running', async () => {
    const onStarted = vi.fn();
    renderRow(onStarted);

    fireEvent.click(await screen.findByRole('button', { name: 'Start' }));

    await screen.findByText('Running');
    expect(h.invoke).toHaveBeenCalledWith('start_ollama_server');
    expect(onStarted).toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Stop' })).toBeTruthy();
  });

  it('stops the server it started', async () => {
    h.status.managed = true;
    h.reachable = true;
    renderRow();

    fireEvent.click(await screen.findByRole('button', { name: 'Stop' }));

    await screen.findByText('Not running');
    expect(h.invoke).toHaveBeenCalledWith('stop_ollama_server');
  });

  it('leaves a server running outside the app alone', async () => {
    h.reachable = true;
    renderRow();

    await screen.findByText('Running');
    expect(screen.queryByRole('button', { name: 'Start' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Stop' })).toBeNull();
  });

  it('links to the Ollama download when it is not installed', async () => {
    h.status.path = null;
    renderRow();

    fireEvent.click(await screen.findByRole('button', { name: 'Download Ollama' }));

    expect(screen.getByText('Ollama is not installed')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Start' })).toBeNull();
    await waitFor(() => expect(h.openUrl).toHaveBeenCalledWith('https://ollama.com/download'));
  });
});
