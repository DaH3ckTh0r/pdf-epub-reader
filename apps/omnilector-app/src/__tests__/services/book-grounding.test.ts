// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Tool } from 'ai';
import { BOOK_GROUNDING_RULES, LOOKUP_FIRST_RULE } from '@/services/ai/grounding';
import { buildSystemPrompt } from '@/services/ai/prompts';
import { buildAgentPolicy } from '@/services/reedy/context/layers/PolicyLayer';
import { ASSISTANT_ROLES, type AssistantRoleId } from '@/services/ai/roles';
import { DEFAULT_AI_SETTINGS } from '@/services/ai/constants';
import { ReedySourceStore } from '@/services/ai/adapters/reedySourceStore';
import type { RetrievalBackend } from '@/services/ai/adapters/retrievalBackend';

const streamTextMock = vi.fn();
vi.mock('ai', async (importOriginal) => ({
  ...(await importOriginal<typeof import('ai')>()),
  streamText: streamTextMock,
}));
vi.mock('@/services/ai/providers', () => ({
  getAIProvider: () => ({ getModel: () => ({ __mock: 'model' }) }),
  resolveAIProvider: async () => ({ getModel: () => ({ __mock: 'model' }) }),
}));

const { createTauriAdapter } = await import('@/services/ai/adapters/TauriChatAdapter');

async function* words(...items: string[]) {
  for (const item of items) yield item;
}

const reedySystem = async (role: AssistantRoleId) => {
  const backend: RetrievalBackend = {
    kind: 'reedy',
    isIndexed: async () => true,
    indexBook: async () => {},
    clearBook: async () => {},
    buildLookupTool: () => ({ __mock: 'tool' }) as unknown as Tool<unknown, unknown>,
  };
  const adapter = createTauriAdapter(() => ({
    settings: { ...DEFAULT_AI_SETTINGS, enabled: true, assistantRole: role },
    bookHash: 'b',
    bookTitle: 'Book',
    authorName: '',
    currentPage: 1,
    backend,
    sourceStore: new ReedySourceStore(),
  }));
  for await (const _ of adapter.run({
    messages: [{ role: 'user', content: [{ type: 'text', text: 'Who is the hero?' }] }],
  } as never) as AsyncIterable<unknown>) {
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

// Every answer is based on the book: the passages given or looked up, never
// the model's own knowledge of the book; when the book doesn't say, the
// assistant says so instead of guessing.
describe('book grounding', () => {
  it('states the rules', () => {
    expect(BOOK_GROUNDING_RULES).toContain("Base every answer on the book's text");
    expect(BOOK_GROUNDING_RULES).toContain('instead of guessing');
    expect(BOOK_GROUNDING_RULES).toContain('chapter or section');
    expect(LOOKUP_FIRST_RULE).toContain('lookupPassage');
  });

  describe.each(ASSISTANT_ROLES.map((r) => r.id))('%s', (role) => {
    it('is in the main chat prompt', () => {
      expect(buildSystemPrompt('Book', 'Author', [], 10, role)).toContain(BOOK_GROUNDING_RULES);
    });

    it('is in the Reedy chat prompt, with looking the passage up first', async () => {
      const system = await reedySystem(role);
      expect(system).toContain(BOOK_GROUNDING_RULES);
      expect(system).toContain(LOOKUP_FIRST_RULE);
    });

    it("is in the agent's policy, with looking the passage up first", () => {
      const policy = buildAgentPolicy(role);
      expect(policy).toContain(BOOK_GROUNDING_RULES);
      expect(policy).toContain(LOOKUP_FIRST_RULE);
    });
  });
});
