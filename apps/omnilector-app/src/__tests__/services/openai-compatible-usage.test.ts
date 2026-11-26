// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { streamText } from 'ai';
import { DEFAULT_AI_SETTINGS } from '@/services/ai/constants';

const h = vi.hoisted(() => ({ fetch: vi.fn() }));
vi.mock('@/services/ai/utils/httpFetch', () => ({ getAIFetch: () => h.fetch }));

import { OpenRouterProvider } from '@/services/ai/providers/OpenRouterProvider';

const sse = (...events: object[]) =>
  new Response(events.map((e) => `data: ${JSON.stringify(e)}\n\n`).join('') + 'data: [DONE]\n\n', {
    headers: { 'Content-Type': 'text/event-stream' },
  });

// LM Studio and other OpenAI-compatible servers report token usage on a
// streamed reply only when the request asks for it; without it the AI tab's
// session usage stayed at zero.
describe('OpenAI-compatible provider usage', () => {
  it('asks the server for usage on streamed replies and reads it', async () => {
    h.fetch.mockResolvedValue(
      sse(
        { id: '1', created: 0, model: 'm', choices: [{ index: 0, delta: { content: 'Hi' } }] },
        {
          id: '1',
          created: 0,
          model: 'm',
          choices: [{ index: 0, delta: {}, finish_reason: 'stop' }],
          usage: { prompt_tokens: 321, completion_tokens: 4, total_tokens: 325 },
        },
      ),
    );
    const provider = new OpenRouterProvider({
      ...DEFAULT_AI_SETTINGS,
      provider: 'openrouter',
      openrouterBaseUrl: 'http://127.0.0.1:1234/v1',
      openrouterModel: 'microsoft/phi-4',
    });

    const result = streamText({ model: provider.getModel(), prompt: 'Hello' });
    await result.consumeStream();

    const body = JSON.parse(h.fetch.mock.calls[0]![1].body as string);
    expect(body.stream_options).toEqual({ include_usage: true });
    const usage = await result.totalUsage;
    expect([usage.inputTokens, usage.outputTokens]).toEqual([321, 4]);
  });
});
