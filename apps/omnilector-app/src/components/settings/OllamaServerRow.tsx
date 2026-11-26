import React, { useCallback, useEffect, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { openUrl } from '@tauri-apps/plugin-opener';

import { useTranslation } from '@/hooks/useTranslation';
import { getAIFetch } from '@/services/ai/utils/httpFetch';
import { SettingsRow } from './primitives';

interface ServerStatus {
  /** The Ollama binary found, or null when Ollama is not installed. */
  path: string | null;
  /** Whether the app started the server (so it may stop it). */
  managed: boolean;
}

type State = { status: ServerStatus; reachable: boolean } | null;

const DOWNLOAD_URL = 'https://ollama.com/download';
const START_TIMEOUT_MS = 15000;

const isReachable = async (baseUrl: string) => {
  try {
    const response = await getAIFetch()(`${baseUrl}/api/version`, {
      signal: AbortSignal.timeout(2000),
    });
    return response.ok;
  } catch {
    return false;
  }
};

/**
 * Starts and stops a local Ollama server (`ollama serve`, run by the app and
 * stopped when it quits). A server running some other way is shown as running
 * and left alone; when Ollama is missing, links to its download page.
 */
const OllamaServerRow: React.FC<{ baseUrl: string; onStarted?: () => void }> = ({
  baseUrl,
  onStarted,
}) => {
  const _ = useTranslation();
  const [state, setState] = useState<State>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const refresh = useCallback(async () => {
    const [status, reachable] = await Promise.all([
      invoke<ServerStatus>('ollama_server_status'),
      isReachable(baseUrl),
    ]);
    setState({ status, reachable });
    return reachable;
  }, [baseUrl]);

  useEffect(() => {
    void refresh().catch(() => setState(null));
  }, [refresh]);

  const handleStart = async () => {
    setBusy(true);
    setError('');
    try {
      await invoke('start_ollama_server');
      const deadline = Date.now() + START_TIMEOUT_MS;
      while (!(await refresh())) {
        if (Date.now() > deadline) throw new Error(_('The server did not start'));
        await new Promise((r) => setTimeout(r, 500));
      }
      onStarted?.();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const handleStop = async () => {
    setBusy(true);
    try {
      await invoke('stop_ollama_server');
      await refresh();
    } finally {
      setBusy(false);
    }
  };

  if (!state) return null;
  const { status, reachable } = state;

  const description = error
    ? error
    : !status.path && !reachable
      ? _('Ollama is not installed')
      : reachable
        ? _('Running')
        : _('Not running');

  return (
    <SettingsRow label={_('Local Server')} description={description}>
      {!status.path && !reachable ? (
        <button
          type='button'
          className='btn btn-ghost btn-sm eink-bordered'
          onClick={() => void openUrl(DOWNLOAD_URL)}
        >
          {_('Download Ollama')}
        </button>
      ) : reachable && status.managed ? (
        <button
          type='button'
          className='btn btn-ghost btn-sm eink-bordered'
          disabled={busy}
          onClick={() => void handleStop()}
        >
          {_('Stop')}
        </button>
      ) : !reachable ? (
        <button
          type='button'
          className='btn btn-contrast btn-sm'
          disabled={busy}
          onClick={() => void handleStart()}
        >
          {busy ? <span className='loading loading-spinner loading-xs' /> : _('Start')}
        </button>
      ) : null}
    </SettingsRow>
  );
};

export default OllamaServerRow;
