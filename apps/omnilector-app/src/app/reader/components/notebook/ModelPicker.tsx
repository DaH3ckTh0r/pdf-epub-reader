import React, { useEffect, useState } from 'react';

import { useEnv } from '@/context/EnvContext';
import { useSettingsStore } from '@/store/settingsStore';
import { useTranslation } from '@/hooks/useTranslation';
import { ANTHROPIC_MODELS, DEFAULT_AI_SETTINGS, getLMStudioBaseUrl } from '@/services/ai/constants';
import { isLikelyEmbeddingModel } from '@/services/ai/embeddingSource';
import { fetchOpenRouterModels } from '@/services/ai/providers/OpenRouterProvider';
import { getAIFetch } from '@/services/ai/utils/httpFetch';
import type { AIProviderName, AISettings } from '@/services/ai/types';

// The setting that holds each provider's chat model.
const MODEL_KEY: Record<
  AIProviderName,
  'lmstudioModel' | 'ollamaModel' | 'anthropicModel' | 'openrouterModel'
> = {
  lmstudio: 'lmstudioModel',
  ollama: 'ollamaModel',
  anthropic: 'anthropicModel',
  openrouter: 'openrouterModel',
};

type ModelOption = { id: string; label: string };

const loadModels = async (ai: AISettings, signal: AbortSignal): Promise<ModelOption[]> => {
  switch (ai.provider) {
    case 'anthropic':
      return ANTHROPIC_MODELS.map((m) => ({ id: m.id, label: m.label }));
    case 'lmstudio':
    case 'openrouter': {
      const models =
        ai.provider === 'lmstudio'
          ? await fetchOpenRouterModels(getLMStudioBaseUrl(ai), '', signal)
          : await fetchOpenRouterModels(
              ai.openrouterBaseUrl ?? '',
              ai.openrouterApiKey ?? '',
              signal,
            );
      return models
        .filter((m) => !isLikelyEmbeddingModel(m.id))
        .map((m) => ({ id: m.id, label: m.name || m.id }));
    }
    case 'ollama': {
      const baseUrl = ai.ollamaBaseUrl || DEFAULT_AI_SETTINGS.ollamaBaseUrl;
      const response = await getAIFetch()(`${baseUrl}/api/tags`, { signal });
      if (!response.ok) throw new Error(`Failed to list models: ${response.status}`);
      const data = (await response.json()) as { models?: { name: string }[] };
      return (data.models ?? []).map((m) => ({ id: m.name, label: m.name }));
    }
  }
};

// Chat model picker for the AI tab: the models of the provider set in Settings.
// The pick is saved to that provider's model setting, so the next question
// goes to it (the chat adapter reads the settings on every turn).
const ModelPicker: React.FC = () => {
  const _ = useTranslation();
  const { envConfig } = useEnv();
  const { settings, setSettings, saveSettings } = useSettingsStore();
  const ai: AISettings = settings?.aiSettings ?? DEFAULT_AI_SETTINGS;
  const key = MODEL_KEY[ai.provider];
  const current = ai[key] ?? '';
  // Claude's list is fixed, so it shows at once; the others are fetched.
  const [models, setModels] = useState<ModelOption[]>(() =>
    ai.provider === 'anthropic' ? ANTHROPIC_MODELS.map((m) => ({ id: m.id, label: m.label })) : [],
  );

  useEffect(() => {
    const controller = new AbortController();
    loadModels(ai, controller.signal)
      .then((list) => !controller.signal.aborted && setModels(list))
      .catch(() => !controller.signal.aborted && setModels([]));
    return () => controller.abort();
    // Reload when the provider or its endpoint changes, not on every save.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    ai.provider,
    ai.openrouterBaseUrl,
    ai.openrouterApiKey,
    ai.ollamaBaseUrl,
    ai.lmstudioBaseUrl,
  ]);

  const listed =
    current && !models.some((m) => m.id === current)
      ? [{ id: current, label: current }, ...models]
      : models;
  // LM Studio's empty model means "Automatic": the first chat model it lists.
  const options =
    ai.provider === 'lmstudio' && listed.length > 0
      ? [{ id: '', label: _('Automatic') }, ...listed]
      : listed;
  if (options.length === 0) return null;

  const handleChange = async (model: string) => {
    if (!settings) return;
    const next = { ...settings, aiSettings: { ...ai, [key]: model } };
    setSettings(next);
    await saveSettings(envConfig, next);
  };

  return (
    <div className='flex w-full items-center justify-end px-1 pt-1.5'>
      <select
        className='select select-ghost select-xs text-base-content/70 eink-bordered h-6 min-h-6 w-auto max-w-[85%] text-xs'
        aria-label={_('AI Model')}
        title={_('AI Model')}
        value={current}
        onChange={(e) => void handleChange(e.target.value)}
      >
        {options.map((m) => (
          <option key={m.id} value={m.id}>
            {m.label}
          </option>
        ))}
      </select>
    </div>
  );
};

export default ModelPicker;
