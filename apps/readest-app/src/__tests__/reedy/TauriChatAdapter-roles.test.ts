// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Tool } from 'ai';
import type { RetrievalBackend } from '@/services/ai/adapters/retrievalBackend';
import { ReedySourceStore } from '@/services/ai/adapters/reedySourceStore';
import { DEFAULT_AI_SETTINGS } from '@/services/ai/constants';
import type { AssistantRoleId } from '@/services/ai/roles';

const streamTextMock = vi.fn();

vi.mock('ai', async (importOriginal) => ({
  ...(await importOriginal<typeof import('ai')>()),
  streamText: streamTextMock,
}));
vi.mock('@/services/ai/providers', () => ({
  getAIProvider: () => ({ getModel: () => ({ __mock: 'language-model' }) }),
}));

const { createTauriAdapter } = await import('@/services/ai/adapters/TauriChatAdapter');

const backend = (kind: 'legacy-idb' | 'reedy'): RetrievalBackend => ({
  kind,
  isIndexed: vi.fn(async () => false),
  indexBook: vi.fn(async () => {}),
  clearBook: vi.fn(async () => {}),
  ...(kind === 'reedy'
    ? { buildLookupTool: vi.fn(() => ({ __mock: 'tool' }) as unknown as Tool<unknown, unknown>) }
    : {}),
});

async function* words(...items: string[]) {
  for (const item of items) yield item;
}

const systemFor = async (kind: 'legacy-idb' | 'reedy', assistantRole?: AssistantRoleId) => {
  const adapter = createTauriAdapter(() => ({
    settings: { ...DEFAULT_AI_SETTINGS, enabled: true, assistantRole },
    bookHash: 'bk',
    bookTitle: 'Title',
    authorName: '',
    currentPage: 7,
    backend: backend(kind),
    sourceStore: new ReedySourceStore(),
  }));
  for await (const _ of adapter.run({
    messages: [{ role: 'user', content: [{ type: 'text', text: 'Why?' }] }],
  } as unknown as Parameters<typeof adapter.run>[0]) as AsyncIterable<unknown>) {
    /* drain */
  }
  return (streamTextMock.mock.calls.at(-1)![0] as { system: string }).system;
};

beforeEach(() => {
  streamTextMock.mockReset();
  streamTextMock.mockImplementation(() => ({
    textStream: words('ok'),
    totalUsage: Promise.resolve(undefined),
  }));
});

// The role picked in the AI tab shapes every answer, on both chat paths.
describe('TauriChatAdapter roles', () => {
  it.each(['legacy-idb', 'reedy'] as const)('answers in the chosen role (%s)', async (kind) => {
    expect(await systemFor(kind, 'socratic')).toContain('You are a Socratic guide');
    expect(await systemFor(kind, 'teacher')).toContain('You are a patient teacher');
  });

  it.each([
    'legacy-idb',
    'reedy',
  ] as const)('keeps the default prompt with no role set (%s)', async (kind) => {
    const system = await systemFor(kind);
    expect(system).not.toContain('ROLE (');
    expect(system).not.toContain('You are a Socratic guide');
  });
});
