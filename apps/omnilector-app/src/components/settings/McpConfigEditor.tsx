import React, { useState } from 'react';

import { useTranslation } from '@/hooks/useTranslation';
import {
  mcpConfigError,
  parseMcpConfig,
  readMcpConfig,
  saveMcpConfig,
} from '@/services/ai/mcp/mcpConfig';
import type { AppService } from '@/types/system';
import { SettingLabel } from './primitives';

// mcp.json, edited in place: the system file manager can't open it on every
// platform. Only valid JSON with an "mcpServers" object is saved.
const McpConfigEditor: React.FC<{ appService: AppService; disabled: boolean }> = ({
  appService,
  disabled,
}) => {
  const _ = useTranslation();
  const [text, setText] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');

  const handleEdit = async () => {
    setStatus('');
    setError('');
    try {
      setText(await readMcpConfig(appService));
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const handleSave = async () => {
    if (text === null) return;
    const problem = mcpConfigError(text);
    if (problem) return setError(problem);
    try {
      await saveMcpConfig(appService, text);
      const on = parseMcpConfig(text).map((s) => s.name);
      setStatus(
        on.length
          ? _('Saved. Servers on: {{names}}', { names: on.join(', ') })
          : _('Saved. No server is on.'),
      );
      setText(null);
      setError('');
    } catch (e) {
      setError((e as Error).message);
    }
  };

  return (
    <div className='flex flex-col gap-2 py-2 pe-4'>
      <div className='flex min-h-10 items-center justify-between gap-3'>
        <div className='flex min-w-0 flex-col gap-0.5'>
          <SettingLabel>mcp.json</SettingLabel>
          {status && <span className='text-base-content/60 text-xs'>{status}</span>}
        </div>
        {text === null && (
          <button
            type='button'
            className='btn btn-outline btn-sm'
            aria-label={_('Edit mcp.json')}
            disabled={disabled}
            onClick={() => void handleEdit()}
          >
            {_('Edit')}
          </button>
        )}
      </div>
      {text !== null && (
        <>
          <textarea
            aria-label='mcp.json'
            className='textarea textarea-bordered eink-bordered min-h-64 w-full font-mono text-xs leading-5'
            spellCheck={false}
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              setError('');
            }}
          />
          {error && (
            <p role='alert' className='text-error text-xs'>
              {error}
            </p>
          )}
          <div className='flex justify-end gap-2'>
            <button
              type='button'
              className='btn btn-ghost btn-sm eink-bordered'
              onClick={() => {
                setText(null);
                setError('');
              }}
            >
              {_('Cancel')}
            </button>
            <button
              type='button'
              className='btn btn-contrast btn-sm'
              onClick={() => void handleSave()}
            >
              {_('Save')}
            </button>
          </div>
        </>
      )}
    </div>
  );
};

export default McpConfigEditor;
