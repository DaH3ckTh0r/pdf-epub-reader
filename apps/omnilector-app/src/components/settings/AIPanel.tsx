import clsx from 'clsx';
import React, { useState, useEffect, useCallback, useRef } from 'react';
import { PiCheckCircle, PiWarningCircle, PiArrowsClockwise, PiSpinner } from 'react-icons/pi';

import { useTranslation } from '@/hooks/useTranslation';
import { useSettingsStore } from '@/store/settingsStore';
import { useEnv } from '@/context/EnvContext';
import McpConfigEditor from './McpConfigEditor';
import { getAIProvider } from '@/services/ai/providers';
import { fetchLMStudioModels } from '@/services/ai/providers/LMStudioProvider';
import {
  fetchOpenRouterModels,
  type OpenRouterModelInfo,
} from '@/services/ai/providers/OpenRouterProvider';
import { ANTHROPIC_MODELS, DEFAULT_AI_SETTINGS } from '@/services/ai/constants';
import { isLikelyEmbeddingModel } from '@/services/ai/embeddingSource';
import type { AISettings, AIProviderName, IndexGranularity } from '@/services/ai/types';
import { exportReedyMetricsBundle } from '@/services/reedy/instrumentation';
import { isTauriAppPlatform } from '@/services/environment';
import {
  loadPostgresUrl,
  savePostgresUrl,
  testPostgresIndex,
} from '@/services/ai/storage/indexStore';
import {
  BoxedList,
  SettingLabel,
  SettingsRow,
  SettingsSelect,
  SettingsSwitchRow,
} from './primitives';
import OllamaServerRow from './OllamaServerRow';

type ConnectionStatus = 'idle' | 'testing' | 'success' | 'error';

const OPENAI_COMPATIBLE_PRESETS = [
  { label: 'OpenAI', url: 'https://api.openai.com/v1' },
  { label: 'OpenRouter', url: 'https://openrouter.ai/api/v1' },
  { label: 'LM Studio', url: 'http://127.0.0.1:1234/v1' },
] as const;
// Only a server on this computer can be started from here (desktop app).
const LOCAL_URL = /^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?(\/|$)/;

const AIPanel: React.FC = () => {
  const _ = useTranslation();
  const { envConfig, appService } = useEnv();
  const { settings, setSettings, saveSettings } = useSettingsStore();

  const aiSettings: AISettings = settings?.aiSettings ?? DEFAULT_AI_SETTINGS;

  const [enabled, setEnabled] = useState(aiSettings.enabled);
  const [reedyEnabled, setReedyEnabled] = useState(aiSettings.reedy?.enabled ?? false);
  const [reedyAgentRuntime, setReedyAgentRuntime] = useState(
    (aiSettings.reedy?.runtime ?? 'mvp') === 'agent',
  );
  const [provider, setProvider] = useState<AIProviderName>(aiSettings.provider);
  const [lmstudioUrl, setLmstudioUrl] = useState(
    aiSettings.lmstudioBaseUrl ?? DEFAULT_AI_SETTINGS.lmstudioBaseUrl ?? '',
  );
  const [lmstudioModel, setLmstudioModel] = useState(aiSettings.lmstudioModel ?? '');
  const [lmstudioEmbeddingModel, setLmstudioEmbeddingModel] = useState(
    aiSettings.lmstudioEmbeddingModel ?? '',
  );
  // null = LM Studio not reachable
  const [lmstudioModels, setLmstudioModels] = useState<string[] | null>([]);
  const [lmstudioFetching, setLmstudioFetching] = useState(false);
  const [ollamaUrl, setOllamaUrl] = useState(aiSettings.ollamaBaseUrl);
  const [ollamaModel, setOllamaModel] = useState(aiSettings.ollamaModel);
  const [ollamaEmbeddingModel, setOllamaEmbeddingModel] = useState(aiSettings.ollamaEmbeddingModel);
  const [ollamaModels, setOllamaModels] = useState<string[]>([]);
  const canStartOllama =
    enabled && isTauriAppPlatform() && !appService?.isMobile && LOCAL_URL.test(ollamaUrl);
  const [fetchingModels, setFetchingModels] = useState(false);

  // ---- Claude (Anthropic) state ----
  const [anthropicKey, setAnthropicKey] = useState(aiSettings.anthropicApiKey ?? '');
  const [anthropicModel, setAnthropicModel] = useState(
    aiSettings.anthropicModel ?? DEFAULT_AI_SETTINGS.anthropicModel ?? 'claude-opus-5-5',
  );
  const [anthropicEmbeddingSource, setAnthropicEmbeddingSource] = useState<
    NonNullable<AISettings['anthropicEmbeddingSource']>
  >(aiSettings.anthropicEmbeddingSource ?? 'ollama');

  // ---- OpenRouter (OpenAI-compatible) state ----
  const [openrouterKey, setOpenrouterKey] = useState(aiSettings.openrouterApiKey ?? '');
  const [openrouterUrl, setOpenrouterUrl] = useState(
    aiSettings.openrouterBaseUrl ?? DEFAULT_AI_SETTINGS.openrouterBaseUrl ?? '',
  );
  const [openrouterModel, setOpenrouterModel] = useState(aiSettings.openrouterModel ?? '');
  const [openrouterEmbeddingModel, setOpenrouterEmbeddingModel] = useState(
    aiSettings.openrouterEmbeddingModel ?? '',
  );
  const [openrouterModels, setOpenrouterModels] = useState<OpenRouterModelInfo[]>([]);
  const [openrouterFetchingModels, setOpenrouterFetchingModels] = useState(false);
  const [openrouterModelsError, setOpenrouterModelsError] = useState('');

  const [indexGranularity, setIndexGranularity] = useState<IndexGranularity>(
    aiSettings.indexGranularity ?? 'chapter',
  );
  const [indexStorage, setIndexStorage] = useState<NonNullable<AISettings['indexStorage']>>(
    isTauriAppPlatform() ? (aiSettings.indexStorage ?? 'indexeddb') : 'indexeddb',
  );
  // The connection string carries the password, so it lives in the OS keychain.
  const [postgresUrl, setPostgresUrl] = useState('');
  const savedPostgresUrl = useRef('');
  const [postgresStatus, setPostgresStatus] = useState<{
    state: ConnectionStatus;
    message: string;
  }>({ state: 'idle', message: '' });

  useEffect(() => {
    if (indexStorage !== 'postgres') return;
    loadPostgresUrl()
      .then((url) => {
        savedPostgresUrl.current = url;
        setPostgresUrl(url);
      })
      .catch((e) => setPostgresStatus({ state: 'error', message: String(e) }));
  }, [indexStorage]);

  const storePostgresUrl = async () => {
    if (postgresUrl.trim() === savedPostgresUrl.current) return;
    try {
      await savePostgresUrl(postgresUrl);
      savedPostgresUrl.current = postgresUrl.trim();
    } catch (e) {
      setPostgresStatus({ state: 'error', message: String(e) });
    }
  };

  const [connectionStatus, setConnectionStatus] = useState<ConnectionStatus>('idle');
  const [errorMessage, setErrorMessage] = useState('');

  const isMounted = useRef(false);

  const settingsRef = useRef(settings);
  useEffect(() => {
    settingsRef.current = settings;
  }, [settings]);

  const saveAiSetting = useCallback(
    async (key: keyof AISettings, value: AISettings[keyof AISettings]) => {
      const currentSettings = settingsRef.current;
      if (!currentSettings) return;
      const currentAiSettings: AISettings = currentSettings.aiSettings ?? DEFAULT_AI_SETTINGS;
      const newAiSettings: AISettings = { ...currentAiSettings, [key]: value };
      const newSettings = { ...currentSettings, aiSettings: newAiSettings };

      setSettings(newSettings);
      await saveSettings(envConfig, newSettings);
    },
    [envConfig, setSettings, saveSettings],
  );

  const fetchLmstudioModelList = useCallback(async () => {
    if (!enabled || !lmstudioUrl) return;
    setLmstudioFetching(true);
    setLmstudioModels(await fetchLMStudioModels({ ...aiSettings, lmstudioBaseUrl: lmstudioUrl }));
    setLmstudioFetching(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, lmstudioUrl]);

  useEffect(() => {
    if (provider === 'lmstudio' && enabled) fetchLmstudioModelList();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [provider, enabled, lmstudioUrl]);

  useEffect(() => {
    if (!isMounted.current) return;
    if (lmstudioUrl !== (aiSettings.lmstudioBaseUrl ?? '')) {
      saveAiSetting('lmstudioBaseUrl', lmstudioUrl);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lmstudioUrl]);

  useEffect(() => {
    if (!isMounted.current) return;
    if (lmstudioModel !== (aiSettings.lmstudioModel ?? '')) {
      saveAiSetting('lmstudioModel', lmstudioModel);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lmstudioModel]);

  useEffect(() => {
    if (!isMounted.current) return;
    if (lmstudioEmbeddingModel !== (aiSettings.lmstudioEmbeddingModel ?? '')) {
      saveAiSetting('lmstudioEmbeddingModel', lmstudioEmbeddingModel);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lmstudioEmbeddingModel]);

  const fetchOllamaModels = useCallback(async () => {
    if (!ollamaUrl || !enabled) return;

    setFetchingModels(true);
    try {
      const response = await fetch(`${ollamaUrl}/api/tags`);
      if (!response.ok) throw new Error('Failed to fetch models');
      const data = await response.json();
      const models = data.models?.map((m: { name: string }) => m.name) || [];

      setOllamaModels(models);
      if (models.length > 0 && !models.includes(ollamaModel)) {
        setOllamaModel(models[0]!);
      }
    } catch (_err) {
      setOllamaModels([]);
    } finally {
      setFetchingModels(false);
    }
  }, [ollamaUrl, ollamaModel, enabled]);

  useEffect(() => {
    if (provider === 'ollama' && enabled) {
      fetchOllamaModels();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [provider, enabled, ollamaUrl]);

  // ---- OpenRouter: fetch /models list ----
  const fetchOpenrouterModelList = useCallback(async () => {
    if (!enabled || !openrouterUrl) {
      setOpenrouterModels([]);
      return;
    }
    setOpenrouterFetchingModels(true);
    setOpenrouterModelsError('');
    try {
      const models = await fetchOpenRouterModels(openrouterUrl, openrouterKey);
      // Sort by id for a stable picker. Keep raw entries — UI uses
      // `name || id` so OpenRouter's friendly labels still show up.
      models.sort((a, b) => a.id.localeCompare(b.id));
      setOpenrouterModels(models);
      if (models.length > 0 && !models.some((m) => m.id === openrouterModel)) {
        setOpenrouterModel(models[0]!.id);
      }
    } catch (e) {
      setOpenrouterModels([]);
      setOpenrouterModelsError((e as Error).message || _('Failed to fetch models'));
    } finally {
      setOpenrouterFetchingModels(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, openrouterUrl, openrouterKey, openrouterModel]);

  useEffect(() => {
    // LM Studio uses these settings as its OpenRouter fallback
    if ((provider === 'openrouter' || provider === 'lmstudio') && enabled && openrouterUrl) {
      fetchOpenrouterModelList();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [provider, enabled, openrouterKey, openrouterUrl]);

  useEffect(() => {
    isMounted.current = true;
  }, []);

  useEffect(() => {
    if (!isMounted.current) return;
    if (enabled !== aiSettings.enabled) {
      saveAiSetting('enabled', enabled);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled]);

  useEffect(() => {
    if (!isMounted.current) return;
    if (provider !== aiSettings.provider) {
      saveAiSetting('provider', provider);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [provider]);

  useEffect(() => {
    if (!isMounted.current) return;
    if (ollamaUrl !== aiSettings.ollamaBaseUrl) {
      saveAiSetting('ollamaBaseUrl', ollamaUrl);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ollamaUrl]);

  useEffect(() => {
    if (!isMounted.current) return;
    if (ollamaModel !== aiSettings.ollamaModel) {
      saveAiSetting('ollamaModel', ollamaModel);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ollamaModel]);

  useEffect(() => {
    if (!isMounted.current) return;
    if (ollamaEmbeddingModel !== aiSettings.ollamaEmbeddingModel) {
      saveAiSetting('ollamaEmbeddingModel', ollamaEmbeddingModel);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ollamaEmbeddingModel]);

  // ---- Claude save effects ----
  useEffect(() => {
    if (!isMounted.current) return;
    if (anthropicKey !== (aiSettings.anthropicApiKey ?? '')) {
      saveAiSetting('anthropicApiKey', anthropicKey);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [anthropicKey]);

  useEffect(() => {
    if (!isMounted.current) return;
    if (anthropicModel !== aiSettings.anthropicModel) {
      saveAiSetting('anthropicModel', anthropicModel);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [anthropicModel]);

  useEffect(() => {
    if (!isMounted.current) return;
    if (anthropicEmbeddingSource !== (aiSettings.anthropicEmbeddingSource ?? 'ollama')) {
      saveAiSetting('anthropicEmbeddingSource', anthropicEmbeddingSource);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [anthropicEmbeddingSource]);

  // ---- OpenRouter save effects ----
  useEffect(() => {
    if (!isMounted.current) return;
    if (openrouterKey !== (aiSettings.openrouterApiKey ?? '')) {
      saveAiSetting('openrouterApiKey', openrouterKey);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openrouterKey]);

  useEffect(() => {
    if (!isMounted.current) return;
    if (openrouterUrl !== (aiSettings.openrouterBaseUrl ?? '')) {
      saveAiSetting('openrouterBaseUrl', openrouterUrl);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openrouterUrl]);

  useEffect(() => {
    if (!isMounted.current) return;
    if (openrouterModel !== (aiSettings.openrouterModel ?? '')) {
      saveAiSetting('openrouterModel', openrouterModel);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openrouterModel]);

  useEffect(() => {
    if (!isMounted.current) return;
    if (openrouterEmbeddingModel !== (aiSettings.openrouterEmbeddingModel ?? '')) {
      saveAiSetting('openrouterEmbeddingModel', openrouterEmbeddingModel);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openrouterEmbeddingModel]);

  const handleTestConnection = async () => {
    if (!enabled) return;
    setConnectionStatus('testing');
    setErrorMessage('');

    try {
      const testSettings: AISettings = {
        ...aiSettings,
        provider,
        lmstudioBaseUrl: lmstudioUrl,
        lmstudioModel,
        lmstudioEmbeddingModel,
        ollamaBaseUrl: ollamaUrl,
        ollamaModel,
        ollamaEmbeddingModel,
        anthropicApiKey: anthropicKey,
        anthropicModel,
        anthropicEmbeddingSource,
        openrouterApiKey: openrouterKey,
        openrouterBaseUrl: openrouterUrl,
        openrouterModel,
        openrouterEmbeddingModel,
      };
      const aiProvider = getAIProvider(testSettings);
      const isHealthy = await aiProvider.healthCheck();
      if (isHealthy) {
        setConnectionStatus('success');
      } else {
        setConnectionStatus('error');
        setErrorMessage(
          provider === 'ollama'
            ? _("Couldn't connect to Ollama. Is it running?")
            : provider === 'lmstudio'
              ? _("Couldn't connect to LM Studio. Is its server running?")
              : _('Invalid API key or connection failed'),
        );
      }
    } catch (error) {
      setConnectionStatus('error');
      setErrorMessage((error as Error).message || _('Connection failed'));
    }
  };

  const disabledSection = !enabled ? 'opacity-50 pointer-events-none select-none' : '';

  return (
    <div className='my-4 w-full space-y-6'>
      <BoxedList title={_('AI Assistant')}>
        <SettingsSwitchRow
          label={_('Enable AI Assistant')}
          checked={enabled}
          onChange={() => setEnabled(!enabled)}
        />
      </BoxedList>

      <BoxedList title={_('Provider')} className={disabledSection}>
        <SettingsRow label={_('LM Studio (Local)')} asLabel>
          <input
            type='radio'
            name='ai-provider'
            className='radio'
            checked={provider === 'lmstudio'}
            onChange={() => setProvider('lmstudio')}
            disabled={!enabled}
          />
        </SettingsRow>
        <SettingsRow label={_('Ollama (Local)')} asLabel>
          <input
            type='radio'
            name='ai-provider'
            className='radio'
            checked={provider === 'ollama'}
            onChange={() => setProvider('ollama')}
            disabled={!enabled}
          />
        </SettingsRow>
        <SettingsRow label={_('Claude (Anthropic)')} asLabel>
          <input
            type='radio'
            name='ai-provider'
            className='radio'
            checked={provider === 'anthropic'}
            onChange={() => setProvider('anthropic')}
            disabled={!enabled}
          />
        </SettingsRow>
        <SettingsRow label={_('OpenAI Compatible')} asLabel>
          <input
            type='radio'
            name='ai-provider'
            className='radio'
            checked={provider === 'openrouter'}
            onChange={() => setProvider('openrouter')}
            disabled={!enabled}
          />
        </SettingsRow>
      </BoxedList>

      {provider === 'lmstudio' && (
        <BoxedList
          title={_('LM Studio Configuration')}
          description={_(
            'Uses the models loaded in LM Studio. If LM Studio is not running, the OpenRouter settings below are used instead.',
          )}
          className={disabledSection}
        >
          <div className='flex flex-col gap-2 py-3 pe-4'>
            <div className='flex w-full items-center justify-between'>
              <SettingLabel>{_('Server URL')}</SettingLabel>
              <button
                className='hover:bg-base-200 inline-flex h-7 w-7 items-center justify-center rounded-md transition-colors duration-150'
                onClick={fetchLmstudioModelList}
                disabled={!enabled || lmstudioFetching}
                title={_('Refresh Models')}
                aria-label={_('Refresh Models')}
              >
                {lmstudioFetching ? (
                  <PiSpinner className='size-4 animate-spin' />
                ) : (
                  <PiArrowsClockwise className='size-4' />
                )}
              </button>
            </div>
            <input
              type='text'
              className='input input-sm eink-bordered w-full'
              value={lmstudioUrl}
              onChange={(e) => setLmstudioUrl(e.target.value)}
              placeholder='http://127.0.0.1:1234/v1'
              disabled={!enabled}
            />
            {lmstudioModels === null && !lmstudioFetching && (
              <span className='text-warning text-xs'>
                {_("LM Studio isn't reachable. OpenRouter is used while it's down.")}
              </span>
            )}
          </div>
          {[
            {
              label: _('AI Model'),
              value: lmstudioModel,
              set: setLmstudioModel,
              models: lmstudioModels?.filter((id) => !isLikelyEmbeddingModel(id)),
            },
            {
              label: _('Embedding Model'),
              value: lmstudioEmbeddingModel,
              set: setLmstudioEmbeddingModel,
              models: lmstudioModels?.filter(isLikelyEmbeddingModel),
            },
          ].map(({ label, value, set, models }) => (
            <div key={label} className='flex flex-col gap-2 py-3 pe-4'>
              <SettingLabel>{label}</SettingLabel>
              <select
                className='select select-sm bg-base-100 text-base-content eink-bordered w-full'
                value={value}
                onChange={(e) => set(e.target.value)}
                disabled={!enabled}
              >
                <option value=''>{_('Automatic')}</option>
                {value && !models?.includes(value) && <option value={value}>{value}</option>}
                {models?.map((model) => (
                  <option key={model} value={model}>
                    {model}
                  </option>
                ))}
              </select>
            </div>
          ))}
        </BoxedList>
      )}

      {provider === 'ollama' && (
        <BoxedList title={_('Ollama Configuration')} className={disabledSection}>
          {/* Stacked-content rows: label-on-top, input below — used when the
              control is too wide to fit alongside the label (full-width text
              inputs, long selects). Custom <div> rather than <SettingsRow>
              since SettingsRow assumes label-left/control-right. */}
          <div className='flex flex-col gap-2 py-3 pe-4'>
            <div className='flex w-full items-center justify-between'>
              <SettingLabel>{_('Server URL')}</SettingLabel>
              <button
                className='hover:bg-base-200 inline-flex h-7 w-7 items-center justify-center rounded-md transition-colors duration-150'
                onClick={fetchOllamaModels}
                disabled={!enabled || fetchingModels}
                title={_('Refresh Models')}
                aria-label={_('Refresh Models')}
              >
                <PiArrowsClockwise className='size-4' />
              </button>
            </div>
            <input
              type='text'
              className='input input-sm w-full'
              value={ollamaUrl}
              onChange={(e) => setOllamaUrl(e.target.value)}
              placeholder='http://127.0.0.1:11434'
              disabled={!enabled}
            />
          </div>
          {canStartOllama && <OllamaServerRow baseUrl={ollamaUrl} onStarted={fetchOllamaModels} />}
          {ollamaModels.length > 0 ? (
            <>
              <div className='flex flex-col gap-2 py-3 pe-4'>
                <SettingLabel>{_('AI Model')}</SettingLabel>
                <select
                  className='select select-sm bg-base-100 text-base-content w-full'
                  value={ollamaModel}
                  onChange={(e) => setOllamaModel(e.target.value)}
                  disabled={!enabled}
                >
                  {ollamaModels.map((model) => (
                    <option key={model} value={model}>
                      {model}
                    </option>
                  ))}
                </select>
              </div>
              <div className='flex flex-col gap-2 py-3 pe-4'>
                <SettingLabel>{_('Embedding Model')}</SettingLabel>
                <select
                  className='select select-sm bg-base-100 text-base-content w-full'
                  value={ollamaEmbeddingModel}
                  onChange={(e) => setOllamaEmbeddingModel(e.target.value)}
                  disabled={!enabled}
                >
                  {ollamaModels.map((model) => (
                    <option key={model} value={model}>
                      {model}
                    </option>
                  ))}
                </select>
              </div>
            </>
          ) : !fetchingModels ? (
            <SettingsRow
              label={<span className='text-warning text-sm'>{_('No models detected')}</span>}
            />
          ) : null}
        </BoxedList>
      )}

      {provider === 'anthropic' && (
        <BoxedList
          title={_('Claude Configuration')}
          description={_(
            'Chat with Claude using your own Anthropic API key. Anthropic has no embeddings service, so books are indexed with Ollama or an OpenAI-compatible server such as LM Studio.',
          )}
          className={disabledSection}
        >
          <div className='flex flex-col gap-2 pe-4 py-3'>
            <div className='flex w-full items-center justify-between'>
              <SettingLabel>{_('API Key')}</SettingLabel>
              <a
                href='https://console.anthropic.com/settings/keys'
                target='_blank'
                rel='noopener noreferrer'
                className={clsx('link text-xs', !enabled && 'pointer-events-none')}
              >
                {_('Get Key')}
              </a>
            </div>
            <input
              type='password'
              className='input input-sm w-full'
              value={anthropicKey}
              onChange={(e) => setAnthropicKey(e.target.value)}
              placeholder='sk-ant-...'
              disabled={!enabled}
              autoComplete='off'
            />
          </div>
          <div className='flex flex-col gap-2 pe-4 py-3'>
            <SettingLabel>{_('Model')}</SettingLabel>
            <select
              className='select select-sm bg-base-100 text-base-content w-full'
              value={anthropicModel}
              onChange={(e) => setAnthropicModel(e.target.value)}
              disabled={!enabled}
            >
              {ANTHROPIC_MODELS.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.label}
                </option>
              ))}
            </select>
          </div>
          <div className='flex flex-col gap-2 pe-4 py-3'>
            <SettingLabel>{_('Embeddings')}</SettingLabel>
            <select
              className='select select-sm bg-base-100 text-base-content w-full'
              aria-label={_('Embeddings')}
              value={anthropicEmbeddingSource}
              onChange={(e) =>
                setAnthropicEmbeddingSource(e.target.value as typeof anthropicEmbeddingSource)
              }
              disabled={!enabled}
            >
              <option value='ollama'>{_('Ollama (Local)')}</option>
              <option value='openai-compatible'>{_('LM Studio / OpenAI Compatible')}</option>
            </select>
          </div>
          {anthropicEmbeddingSource === 'ollama' ? (
            <>
              <div className='flex flex-col gap-2 pe-4 py-3'>
                <SettingLabel>{_('Embeddings Server (Ollama)')}</SettingLabel>
                <input
                  type='text'
                  className='input input-sm w-full'
                  value={ollamaUrl}
                  onChange={(e) => setOllamaUrl(e.target.value)}
                  placeholder='http://127.0.0.1:11434'
                  disabled={!enabled}
                />
              </div>
              {canStartOllama && <OllamaServerRow baseUrl={ollamaUrl} />}
              <div className='flex flex-col gap-2 pe-4 py-3'>
                <SettingLabel>{_('Embedding Model')}</SettingLabel>
                <input
                  type='text'
                  className='input input-sm w-full'
                  value={ollamaEmbeddingModel}
                  onChange={(e) => setOllamaEmbeddingModel(e.target.value)}
                  placeholder='nomic-embed-text'
                  disabled={!enabled}
                />
              </div>
            </>
          ) : (
            <>
              <div className='flex flex-col gap-2 pe-4 py-3'>
                <SettingLabel>{_('Embeddings Base URL')}</SettingLabel>
                <input
                  type='text'
                  className='input input-sm w-full'
                  value={openrouterUrl}
                  onChange={(e) => setOpenrouterUrl(e.target.value)}
                  placeholder='http://127.0.0.1:1234/v1'
                  disabled={!enabled}
                />
                <div className='flex gap-2'>
                  {OPENAI_COMPATIBLE_PRESETS.filter((p) => p.label !== 'OpenRouter').map(
                    (preset) => (
                      <button
                        key={preset.url}
                        type='button'
                        className={clsx(
                          'btn btn-xs eink-bordered',
                          openrouterUrl === preset.url ? 'btn-contrast' : 'btn-ghost',
                        )}
                        onClick={() => setOpenrouterUrl(preset.url)}
                        disabled={!enabled}
                      >
                        {preset.label}
                      </button>
                    ),
                  )}
                </div>
              </div>
              <div className='flex flex-col gap-2 pe-4 py-3'>
                <SettingLabel>{_('Embeddings API Key')}</SettingLabel>
                <input
                  type='password'
                  className='input input-sm w-full'
                  value={openrouterKey}
                  onChange={(e) => setOpenrouterKey(e.target.value)}
                  placeholder={_('Not needed for local servers such as LM Studio')}
                  disabled={!enabled}
                  autoComplete='off'
                />
              </div>
              <div className='flex flex-col gap-2 pe-4 py-3'>
                <SettingLabel>{_('Embedding Model')}</SettingLabel>
                <input
                  type='text'
                  className='input input-sm w-full'
                  value={openrouterEmbeddingModel}
                  onChange={(e) => setOpenrouterEmbeddingModel(e.target.value)}
                  placeholder='text-embedding-nomic-embed-text-v1.5'
                  disabled={!enabled}
                />
              </div>
            </>
          )}
        </BoxedList>
      )}

      {(provider === 'openrouter' || provider === 'lmstudio') && (
        <BoxedList
          title={
            provider === 'lmstudio'
              ? _('OpenRouter Fallback')
              : _('OpenAI Compatible Configuration')
          }
          description={
            provider === 'lmstudio'
              ? _(
                  'Used only when LM Studio is not running. Leave the API key empty to never fall back.',
                )
              : _(
                  'Bring your own API key for OpenAI or any OpenAI-compatible endpoint. Also works with Together / Groq / vLLM / OpenRouter and other OpenAI-compatible services. The model list is fetched live from the endpoint you configure.',
                )
          }
          className={disabledSection}
        >
          {/* API key */}
          <div className='flex flex-col gap-2 pe-4 py-3'>
            <div className='flex w-full items-center justify-between'>
              <SettingLabel>{_('API Key')}</SettingLabel>
              <a
                href={
                  openrouterUrl.includes('api.openai.com')
                    ? 'https://platform.openai.com/api-keys'
                    : 'https://openrouter.ai/keys'
                }
                target='_blank'
                rel='noopener noreferrer'
                className={clsx('link text-xs', !enabled && 'pointer-events-none')}
              >
                {_('Get Key')}
              </a>
            </div>
            <input
              type='password'
              className='input input-sm w-full'
              value={openrouterKey}
              onChange={(e) => setOpenrouterKey(e.target.value)}
              placeholder={_('Not needed for local servers such as LM Studio')}
              disabled={!enabled}
              autoComplete='off'
            />
          </div>

          {/* Base URL + refresh */}
          <div className='flex flex-col gap-2 pe-4 py-3'>
            <div className='flex w-full items-center justify-between'>
              <SettingLabel>{_('Base URL')}</SettingLabel>
              <button
                className='hover:bg-base-200 inline-flex h-7 w-7 items-center justify-center rounded-md transition-colors duration-150'
                onClick={fetchOpenrouterModelList}
                disabled={!enabled || openrouterFetchingModels || !openrouterUrl}
                title={_('Refresh Models')}
                aria-label={_('Refresh Models')}
              >
                {openrouterFetchingModels ? (
                  <PiSpinner className='size-4 animate-spin' />
                ) : (
                  <PiArrowsClockwise className='size-4' />
                )}
              </button>
            </div>
            <input
              type='text'
              className='input input-sm w-full'
              value={openrouterUrl}
              onChange={(e) => setOpenrouterUrl(e.target.value)}
              placeholder='https://openrouter.ai/api/v1'
              disabled={!enabled}
            />
            <div className='flex gap-2'>
              {OPENAI_COMPATIBLE_PRESETS.map((preset) => (
                <button
                  key={preset.url}
                  type='button'
                  className={clsx(
                    'btn btn-xs eink-bordered',
                    openrouterUrl === preset.url ? 'btn-contrast' : 'btn-ghost',
                  )}
                  onClick={() => setOpenrouterUrl(preset.url)}
                  disabled={!enabled}
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </div>

          {/* Model picker — populated from the endpoint's /models */}
          <div className='flex flex-col gap-2 pe-4 py-3'>
            <SettingLabel>{_('LLM Model')}</SettingLabel>
            {openrouterModels.length > 0 ? (
              <select
                className='select select-sm bg-base-100 text-base-content w-full'
                value={openrouterModel}
                onChange={(e) => setOpenrouterModel(e.target.value)}
                disabled={!enabled}
              >
                {openrouterModels.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name ? `${m.name} (${m.id})` : m.id}
                  </option>
                ))}
              </select>
            ) : (
              // Fallback: free-text input when /models isn't reachable yet,
              // so the user isn't locked out before refreshing succeeds.
              <input
                type='text'
                className='input input-sm w-full'
                value={openrouterModel}
                onChange={(e) => setOpenrouterModel(e.target.value)}
                placeholder='openai/gpt-4o-mini'
                disabled={!enabled}
              />
            )}
            {openrouterModelsError && (
              <span className='text-error text-xs'>{openrouterModelsError}</span>
            )}
            {!openrouterModelsError && openrouterModels.length === 0 && (
              <span className='text-base-content/60 text-xs'>
                {_(
                  'Set the base URL (and an API key if the service needs one), then refresh to load available models.',
                )}
              </span>
            )}
          </div>

          {/* Embedding model — same /models listing as the LLM picker.
              OpenAI's /v1/models doesn't tag chat vs embedding, so the two
              selects share one list and the user picks the right one.
              Falls back to free text when the list isn't loaded yet, so
              the user can still type a known ID before refreshing. */}
          <div className='flex flex-col gap-2 pe-4 py-3'>
            <SettingLabel>{_('Embedding Model')}</SettingLabel>
            {openrouterModels.length > 0 ? (
              <select
                className='select select-sm bg-base-100 text-base-content w-full'
                aria-label={_('Embedding Model')}
                value={openrouterEmbeddingModel}
                onChange={(e) => setOpenrouterEmbeddingModel(e.target.value)}
                disabled={!enabled}
              >
                <option value=''>{_('None (disable RAG)')}</option>
                {/* /models does not say which models embed: likely embedding
                    models come first, so a chat model is not picked by
                    mistake (LM Studio then answers "No models loaded"). */}
                {[
                  { label: _('Embedding models'), embedding: true },
                  { label: _('Other models'), embedding: false },
                ].map((group) => {
                  const models = openrouterModels.filter(
                    (m) => isLikelyEmbeddingModel(m.id) === group.embedding,
                  );
                  return models.length > 0 ? (
                    <optgroup key={group.label} label={group.label}>
                      {models.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.name ? `${m.name} (${m.id})` : m.id}
                        </option>
                      ))}
                    </optgroup>
                  ) : null;
                })}
              </select>
            ) : (
              <input
                type='text'
                className='input input-sm w-full'
                value={openrouterEmbeddingModel}
                onChange={(e) => setOpenrouterEmbeddingModel(e.target.value)}
                placeholder='openai/text-embedding-3-small'
                disabled={!enabled}
              />
            )}
            <span className='text-base-content/60 text-xs'>
              {_(
                'Optional. Leave blank if your endpoint does not support embeddings — chat will still work but RAG features will be unavailable.',
              )}
            </span>
          </div>
        </BoxedList>
      )}

      <BoxedList
        title={_('Book Index')}
        className={disabledSection}
        description={_(
          'Applies to books indexed from now on. Re-index a book to change how it is indexed.',
        )}
      >
        <SettingsRow
          label={_('Index by')}
          description={
            indexGranularity === 'book'
              ? _('One text; passages can span chapters')
              : _('One chapter at a time')
          }
        >
          <SettingsSelect
            value={indexGranularity}
            ariaLabel={_('Index by')}
            disabled={!enabled}
            options={[
              { value: 'chapter', label: _('Chapter') },
              { value: 'book', label: _('Whole book') },
            ]}
            onChange={(e) => {
              const next = e.target.value as IndexGranularity;
              setIndexGranularity(next);
              saveAiSetting('indexGranularity', next);
            }}
          />
        </SettingsRow>
        <SettingsRow
          label={_('Store indexes in')}
          description={
            isTauriAppPlatform()
              ? _('Each store keeps its own indexes')
              : _('PostgreSQL needs the desktop app')
          }
        >
          <SettingsSelect
            value={indexStorage}
            ariaLabel={_('Store indexes in')}
            disabled={!enabled || !isTauriAppPlatform()}
            options={[
              { value: 'indexeddb', label: _('This device (IndexedDB)') },
              { value: 'postgres', label: 'PostgreSQL' },
            ]}
            onChange={(e) => {
              const next = e.target.value as NonNullable<AISettings['indexStorage']>;
              setIndexStorage(next);
              saveAiSetting('indexStorage', next);
            }}
          />
        </SettingsRow>
        {indexStorage === 'postgres' && (
          <div className='flex flex-col gap-2 pe-4 py-3'>
            <SettingLabel>{_('Connection string')}</SettingLabel>
            <div className='flex gap-2'>
              <input
                type='password'
                className='input input-sm eink-bordered min-w-0 flex-1 font-mono'
                value={postgresUrl}
                placeholder='postgres://user:password@localhost:5432/omnilector'
                spellCheck={false}
                autoComplete='off'
                disabled={!enabled}
                onChange={(e) => {
                  setPostgresUrl(e.target.value);
                  setPostgresStatus({ state: 'idle', message: '' });
                }}
                onBlur={() => void storePostgresUrl()}
              />
              <button
                type='button'
                className='btn btn-outline btn-sm'
                disabled={!enabled || !postgresUrl || postgresStatus.state === 'testing'}
                onClick={async () => {
                  setPostgresStatus({ state: 'testing', message: '' });
                  try {
                    const message = await testPostgresIndex(postgresUrl.trim());
                    setPostgresStatus({ state: 'success', message });
                  } catch (e) {
                    setPostgresStatus({ state: 'error', message: String(e) });
                  }
                }}
              >
                {postgresStatus.state === 'testing' ? (
                  <PiSpinner className='size-4 animate-spin' />
                ) : (
                  _('Test')
                )}
              </button>
            </div>
            {postgresStatus.state === 'success' && (
              <span className='text-success flex items-center gap-1 text-xs'>
                <PiCheckCircle className='size-4 shrink-0' />
                {postgresStatus.message}
              </span>
            )}
            {postgresStatus.state === 'error' && (
              <span className='text-error flex items-center gap-1 text-xs'>
                <PiWarningCircle className='size-4 shrink-0' />
                {postgresStatus.message}
              </span>
            )}
            <span className='text-base-content/60 text-xs'>
              {_(
                'The database needs the pgvector extension. Tables are created on first use. The connection string is kept in your system keychain, not in the settings file.',
              )}
            </span>
          </div>
        )}
      </BoxedList>

      <BoxedList
        title={_('Reedy Retrieval (Beta)')}
        className={disabledSection}
        description={
          isTauriAppPlatform()
            ? _(
                'Uses Turso vector search + CFI-anchored citations. The model decides when to look up passages instead of getting them stuffed into the system prompt.',
              )
            : _('Reedy is desktop-only in this beta. Use the Omnilector desktop app to try it.')
        }
      >
        <SettingsSwitchRow
          label={_('Use Reedy retrieval')}
          checked={reedyEnabled}
          disabled={!enabled || !isTauriAppPlatform()}
          onChange={() => {
            const next = !reedyEnabled;
            setReedyEnabled(next);
            saveAiSetting('reedy', {
              enabled: next,
              runtime: reedyAgentRuntime ? 'agent' : 'mvp',
            });
          }}
        />
        <SettingsSwitchRow
          label={_('Use agent runtime (experimental)')}
          checked={reedyAgentRuntime}
          disabled={!enabled || !reedyEnabled || !isTauriAppPlatform()}
          onChange={() => {
            const next = !reedyAgentRuntime;
            setReedyAgentRuntime(next);
            saveAiSetting('reedy', {
              enabled: reedyEnabled,
              runtime: next ? 'agent' : 'mvp',
            });
          }}
        />
        <div className='flex min-h-14 items-center justify-between gap-3 pe-4'>
          <div className='flex min-w-0 flex-col gap-0.5'>
            <SettingLabel>{_('Send Reedy feedback')}</SettingLabel>
          </div>
          <button
            className='btn btn-outline btn-sm'
            disabled={!enabled || !isTauriAppPlatform() || !appService}
            onClick={async () => {
              if (!appService) return;
              try {
                const bundle = await exportReedyMetricsBundle(appService);
                const blob = new Blob([bundle], { type: 'application/json' });
                const url = URL.createObjectURL(blob);
                const a = document.createElement('a');
                a.href = url;
                a.download = `reedy-feedback-${new Date().toISOString().slice(0, 10)}.json`;
                document.body.appendChild(a);
                a.click();
                document.body.removeChild(a);
                URL.revokeObjectURL(url);
              } catch (err) {
                console.error('[Reedy] feedback export failed', err);
              }
            }}
          >
            {_('Download')}
          </button>
        </div>
      </BoxedList>

      {appService && isTauriAppPlatform() && (
        <BoxedList
          title={_('MCP Servers')}
          className={disabledSection}
          description={_(
            'Tools from MCP servers listed in mcp.json, such as Hugging Face or Comfy Cloud. The assistant asks before running a tool that changes anything.',
          )}
        >
          <McpConfigEditor appService={appService} disabled={!enabled} />
        </BoxedList>
      )}

      <BoxedList title={_('Connection')} className={disabledSection}>
        <div className='flex min-h-14 items-center justify-between gap-3 pe-4'>
          <button
            className='btn btn-outline btn-sm'
            onClick={handleTestConnection}
            disabled={!enabled || connectionStatus === 'testing'}
          >
            {_('Test Connection')}
          </button>
          <div>
            {connectionStatus === 'success' && (
              <span className='text-success flex items-center gap-1 text-sm'>
                <PiCheckCircle className='size-4 shrink-0' />
                {_('Connected')}
              </span>
            )}
            {connectionStatus === 'error' && (
              <span className='text-error flex items-center gap-1 text-sm'>
                <PiWarningCircle className='size-4 shrink-0' />
                {errorMessage || _('Failed')}
              </span>
            )}
          </div>
        </div>
      </BoxedList>
    </div>
  );
};

export default AIPanel;
