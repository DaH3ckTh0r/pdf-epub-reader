// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Tool } from 'ai';
import { MERMAID_DIAGRAM_SKILL } from '@/services/ai/skills/mermaidDiagrams';
import { buildSystemPrompt } from '@/services/ai/prompts';
import { buildAgentPolicy } from '@/services/reedy/context/layers/PolicyLayer';
import { ASSISTANT_ROLES } from '@/services/ai/roles';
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

beforeEach(() => {
  streamTextMock.mockReset();
  streamTextMock.mockImplementation(() => ({
    textStream: words('ok'),
    totalUsage: Promise.resolve(undefined),
  }));
});

// The assistant can answer with a Mermaid diagram (rendered in the AI tab);
// every chat path tells the model how to write one that renders.
describe('Mermaid diagram skill', () => {
  it('teaches the fenced block, the diagram types and the syntax pitfalls', () => {
    const text = MERMAID_DIAGRAM_SKILL.instructions;

    expect(text).toContain('```mermaid');
    for (const type of ['flowchart', 'sequenceDiagram', 'timeline', 'mindmap']) {
      expect(text).toContain(type);
    }
    expect(text).toContain('quotes');
  });

  it.each(ASSISTANT_ROLES.map((r) => r.id))('is in the main chat prompt (%s)', (role) => {
    expect(buildSystemPrompt('Book', 'Author', [], 10, role)).toContain(
      MERMAID_DIAGRAM_SKILL.instructions,
    );
  });

  it("is in the agent's policy", () => {
    expect(buildAgentPolicy('teacher')).toContain(MERMAID_DIAGRAM_SKILL.instructions);
  });

  it('is in the Reedy chat prompt', async () => {
    const backend: RetrievalBackend = {
      kind: 'reedy',
      isIndexed: async () => true,
      indexBook: async () => {},
      clearBook: async () => {},
      buildLookupTool: () => ({ __mock: 'tool' }) as unknown as Tool<unknown, unknown>,
    };
    const adapter = createTauriAdapter(() => ({
      settings: { ...DEFAULT_AI_SETTINGS, enabled: true },
      bookHash: 'b',
      bookTitle: 'Book',
      authorName: '',
      currentPage: 1,
      backend,
      sourceStore: new ReedySourceStore(),
    }));
    for await (const _ of adapter.run({
      messages: [{ role: 'user', content: [{ type: 'text', text: 'Draw it' }] }],
    } as never) as AsyncIterable<unknown>) {
      /* drain */
    }

    expect((streamTextMock.mock.calls[0]![0] as { system: string }).system).toContain(
      MERMAID_DIAGRAM_SKILL.instructions,
    );
  });
});
