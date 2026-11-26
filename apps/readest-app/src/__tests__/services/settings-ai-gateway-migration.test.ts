import { describe, expect, it } from 'vitest';
import { migrateRemovedAIGateway } from '@/services/settingsService';
import { DEFAULT_AI_SETTINGS } from '@/services/ai/constants';
import type { AISettings } from '@/services/ai/types';

// The AI Gateway provider went through a server route the native app does not
// ship. Settings saved with it must load onto a provider that exists, and its
// stored key must not linger in settings.json or backups.
describe('migrateRemovedAIGateway', () => {
  const saved = () =>
    ({
      ...DEFAULT_AI_SETTINGS,
      enabled: true,
      provider: 'ai-gateway',
      aiGatewayApiKey: 'vck-secret',
      aiGatewayModel: 'google/gemini-2.5-flash-lite',
      aiGatewayCustomModel: '',
      aiGatewayEmbeddingModel: 'openai/text-embedding-3-small',
    }) as unknown as AISettings;

  it('moves a saved AI Gateway provider to the default provider', () => {
    const ai = saved();
    migrateRemovedAIGateway(ai);
    expect(ai.provider).toBe(DEFAULT_AI_SETTINGS.provider);
  });

  it('drops the AI Gateway key and model fields', () => {
    const ai = saved();
    migrateRemovedAIGateway(ai);
    expect(Object.keys(ai).filter((key) => key.startsWith('aiGateway'))).toEqual([]);
  });

  it('leaves other providers alone', () => {
    const ai = {
      ...DEFAULT_AI_SETTINGS,
      provider: 'anthropic',
      anthropicApiKey: 'k',
    } as AISettings;
    migrateRemovedAIGateway(ai);
    expect(ai.provider).toBe('anthropic');
    expect(ai.anthropicApiKey).toBe('k');
  });
});
