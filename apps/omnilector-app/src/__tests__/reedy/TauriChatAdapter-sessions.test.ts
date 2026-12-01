// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { RetrievalBackend } from '@/services/ai/adapters/retrievalBackend';
import { ReedySourceStore } from '@/services/ai/adapters/reedySourceStore';
import { DEFAULT_AI_SETTINGS } from '@/services/ai/constants';

const streamTextMock = vi.fn();

vi.mock('ai', async (importOriginal) => ({
  ...(await importOriginal<typeof import('ai')>()),
  streamText: streamTextMock,
}));
vi.mock('@/services/ai/providers', () => ({
  getAIProvider: () => ({ getModel: () => ({ __mock: 'language-model' }) }),
  resolveAIProvider: async () => ({ getModel: () => ({ __mock: 'language-model' }) }),
}));

const { createTauriAdapter } = await import('@/services/ai/adapters/TauriChatAdapter');

const backend: RetrievalBackend = {
  kind: 'legacy-idb',
  isIndexed: vi.fn(async () => false),
  indexBook: vi.fn(async () => {}),
  clearBook: vi.fn(async () => {}),
};

async function* words(...items: string[]) {
  for (const item of items) yield item;
}

const text = (role: 'user' | 'assistant', t: string) => ({
  role,
  content: [{ type: 'text', text: t }],
});

const run = async (opts: { summary?: string; summaryMessageCount?: number }) => {
  const adapter = createTauriAdapter(() => ({
    settings: { ...DEFAULT_AI_SETTINGS, enabled: true },
    bookHash: 'bk',
    bookTitle: 'Title',
    authorName: '',
    currentPage: 0,
    backend,
    sourceStore: new ReedySourceStore(),
    ...opts,
  }));
  const updates: { metadata?: { custom?: Record<string, unknown> } }[] = [];
  for await (const u of adapter.run({
    messages: [
      text('user', 'Who is Alice?'),
      text('assistant', 'A girl.'),
      text('user', 'And the rabbit?'),
    ],
  } as unknown as Parameters<typeof adapter.run>[0]) as AsyncIterable<(typeof updates)[0]>) {
    updates.push(u);
  }
  return updates;
};

beforeEach(() => {
  streamTextMock.mockReset();
  streamTextMock.mockImplementation(() => ({
    textStream: words('It ', 'is late.'),
    totalUsage: Promise.resolve({ inputTokens: 900, outputTokens: 12, totalTokens: 912 }),
  }));
});

describe('TauriChatAdapter sessions', () => {
  it('sends the compaction summary in place of the compacted turns', async () => {
    await run({ summary: 'The user asked who Alice is.', summaryMessageCount: 2 });

    const args = streamTextMock.mock.calls[0]![0] as {
      system: string;
      messages: { role: string; content: string }[];
    };
    expect(args.messages).toEqual([{ role: 'user', content: 'And the rabbit?' }]);
    expect(args.system).toContain('The user asked who Alice is.');
  });

  it('sends the whole history when the session was never compacted', async () => {
    await run({});

    const args = streamTextMock.mock.calls[0]![0] as { messages: unknown[] };
    expect(args.messages).toHaveLength(3);
  });

  it("reports the turn's token usage on the final update", async () => {
    const updates = await run({});

    expect(updates.at(-1)!.metadata?.custom?.['usage']).toEqual({
      inputTokens: 900,
      outputTokens: 12,
    });
  });
});
