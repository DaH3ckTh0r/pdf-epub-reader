// @vitest-environment happy-dom
import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { Tool } from 'ai';
import type { RetrievalBackend } from '@/services/ai/adapters/retrievalBackend';
import { ReedySourceStore } from '@/services/ai/adapters/reedySourceStore';
import { DEFAULT_AI_SETTINGS } from '@/services/ai/constants';
import type { AISettings, ScoredChunk } from '@/services/ai/types';

// streamText is mocked so the test runs without an LLM provider — we assert
// what arguments the adapter PASSES, not what the model produces.
const streamTextMock = vi.fn();
const stepCountIsMock = vi.fn((n: number) => ({ __stepCountIs: n }));

vi.mock('ai', async (importOriginal) => {
  const actual = await importOriginal<typeof import('ai')>();
  return {
    ...actual,
    streamText: streamTextMock,
    stepCountIs: stepCountIsMock,
  };
});

// Provider must return a model object that streamText accepts. Since
// streamText itself is mocked we can hand back any opaque sentinel.
vi.mock('@/services/ai/providers', () => ({
  resolveAIProvider: async () => ({
    getModel: () => ({ __mock: 'language-model' }),
    getEmbeddingModel: () => ({ __mock: 'embedding-model' }),
  }),
}));

// Import after mocks so the adapter picks up the mocked streamText.
const { createTauriAdapter } = await import('@/services/ai/adapters/TauriChatAdapter');

interface FakeBackendOverrides {
  searchResult?: ScoredChunk[];
  buildLookupTool?: RetrievalBackend['buildLookupTool'];
}

function fakeLegacy(overrides: FakeBackendOverrides = {}): RetrievalBackend {
  return {
    kind: 'legacy-idb',
    isIndexed: vi.fn(async () => true),
    indexBook: vi.fn(async () => {}),
    clearBook: vi.fn(async () => {}),
    searchForSystemPrompt: vi.fn(async () => overrides.searchResult ?? []),
  };
}

function fakeReedy(overrides: FakeBackendOverrides = {}): RetrievalBackend {
  const tool = { __mock: 'tool' } as unknown as Tool<unknown, unknown>;
  return {
    kind: 'reedy',
    isIndexed: vi.fn(async () => true),
    indexBook: vi.fn(async () => {}),
    clearBook: vi.fn(async () => {}),
    buildLookupTool: overrides.buildLookupTool ?? vi.fn(() => tool),
  };
}

const baseSettings: AISettings = {
  ...DEFAULT_AI_SETTINGS,
  enabled: true,
  provider: 'ollama',
  reedy: { enabled: true },
};

async function* asyncIter<T>(items: T[]): AsyncGenerator<T> {
  for (const item of items) yield item;
}

interface RunCall {
  model: unknown;
  system: string;
  messages: Array<{ role: string; content: string }>;
  tools?: Record<string, unknown>;
  stopWhen?: unknown;
  abortSignal?: AbortSignal;
}

async function drainRun(adapterRun: AsyncIterable<unknown>): Promise<void> {
  for await (const _ of adapterRun) {
    /* swallow */
  }
}

beforeEach(() => {
  streamTextMock.mockReset();
  stepCountIsMock.mockClear();
  // Default: streamText returns an empty text stream so the for-await loop
  // in the adapter completes immediately.
  streamTextMock.mockImplementation(
    (args: RunCall) =>
      ({
        ...args,
        textStream: asyncIter<string>([]),
      }) as unknown,
  );
});

describe('TauriChatAdapter wiring (M1.11)', () => {
  it('Reedy backend: streamText receives tools.lookupPassage and stopWhen=stepCountIs(3)', async () => {
    const sourceStore = new ReedySourceStore();
    const backend = fakeReedy();
    const adapter = createTauriAdapter(() => ({
      settings: baseSettings,
      bookHash: 'bk1',
      bookTitle: 'Title',
      authorName: 'Author',
      currentPage: 0,
      backend,
      sourceStore,
    }));

    await drainRun(
      adapter.run({
        messages: [{ role: 'user', content: [{ type: 'text', text: 'What is Alice doing?' }] }],
        abortSignal: undefined,
      } as unknown as Parameters<typeof adapter.run>[0]) as AsyncIterable<unknown>,
    );

    expect(streamTextMock).toHaveBeenCalledTimes(1);
    const call = streamTextMock.mock.calls[0]![0] as RunCall;
    expect(call.tools).toBeDefined();
    expect(call.tools!['lookupPassage']).toBeDefined();
    expect(call.stopWhen).toEqual({ __stepCountIs: 3 });
    expect(call.system).toMatch(/lookupPassage/);
    expect(call.system).toMatch(/<retrieved/);
    expect(backend.buildLookupTool).toHaveBeenCalledWith(
      expect.objectContaining({
        bookHash: 'bk1',
        sourceStore,
      }),
    );
  });

  it('legacy backend: streamText receives NO tools and the system prompt holds chunks', async () => {
    const sourceStore = new ReedySourceStore();
    const chunks: ScoredChunk[] = [
      {
        id: 'c1',
        bookHash: 'bk1',
        sectionIndex: 0,
        chapterIndex: 0,
        chapterTitle: 'Ch1',
        pageNumber: 0,
        text: 'Alice met the rabbit',
        searchMethod: 'hybrid',
        score: 0.9,
      },
    ];
    const backend = fakeLegacy({ searchResult: chunks });
    const adapter = createTauriAdapter(() => ({
      settings: { ...baseSettings, reedy: { enabled: false }, provider: 'ollama' },
      bookHash: 'bk1',
      bookTitle: 'Title',
      authorName: 'Author',
      currentPage: 0,
      backend,
      sourceStore,
    }));

    await drainRun(
      adapter.run({
        messages: [{ role: 'user', content: [{ type: 'text', text: 'rabbit' }] }],
        abortSignal: undefined,
      } as unknown as Parameters<typeof adapter.run>[0]) as AsyncIterable<unknown>,
    );

    expect(streamTextMock).toHaveBeenCalledTimes(1);
    const call = streamTextMock.mock.calls[0]![0] as RunCall;
    expect(call.tools).toBeUndefined();
    expect(backend.searchForSystemPrompt).toHaveBeenCalled();
    // Source store should be populated with the legacy chunks under the turn id.
    const turnIds = (sourceStore as unknown as { sources: Map<string, unknown[]> }).sources;
    const populatedTurns = [...turnIds.entries()].filter(([, v]) => v.length > 0);
    expect(populatedTurns.length).toBe(1);
  });

  it('onTurnStart fires synchronously before the stream begins so the UI can subscribe', async () => {
    const sourceStore = new ReedySourceStore();
    const backend = fakeReedy();
    const turnStartedWith: string[] = [];

    const adapter = createTauriAdapter(() => ({
      settings: baseSettings,
      bookHash: 'bk1',
      bookTitle: 'Title',
      authorName: 'Author',
      currentPage: 0,
      backend,
      sourceStore,
      onTurnStart: (id) => turnStartedWith.push(id),
    }));

    await drainRun(
      adapter.run({
        messages: [{ role: 'user', content: [{ type: 'text', text: 'hi' }] }],
        abortSignal: undefined,
      } as unknown as Parameters<typeof adapter.run>[0]) as AsyncIterable<unknown>,
    );

    expect(turnStartedWith).toHaveLength(1);
    expect(turnStartedWith[0]).toMatch(/.+/);
    // The store should hold the same key (replaced with [] at turn start).
    expect(sourceStore.get(turnStartedWith[0]!)).toEqual([]);
  });

  it('Reedy backend: every system prompt includes the status-handling instructions', async () => {
    const sourceStore = new ReedySourceStore();
    const adapter = createTauriAdapter(() => ({
      settings: baseSettings,
      bookHash: 'bk1',
      bookTitle: 'My Book',
      authorName: '',
      currentPage: 5,
      backend: fakeReedy(),
      sourceStore,
    }));

    await drainRun(
      adapter.run({
        messages: [{ role: 'user', content: [{ type: 'text', text: 'q' }] }],
        abortSignal: undefined,
      } as unknown as Parameters<typeof adapter.run>[0]) as AsyncIterable<unknown>,
    );

    const call = streamTextMock.mock.calls[0]![0] as RunCall;
    for (const status of [
      'not_indexed',
      'empty_index',
      'stale_index',
      'degraded',
      'budget_exceeded',
    ]) {
      expect(call.system, `system prompt should mention ${status}`).toContain(status);
    }
    expect(call.system).toContain('My Book');
  });
});

// Image models return pictures as files, not text; the AI tab shows them
// as inline images, and the history sent back carries no image bytes.
describe('TauriChatAdapter images', () => {
  const runOnce = async (messages: Array<{ role: string; text: string }>) => {
    const adapter = createTauriAdapter(() => ({
      settings: { ...baseSettings, reedy: { enabled: false } },
      bookHash: 'bk1',
      bookTitle: 'Title',
      authorName: 'Author',
      currentPage: 0,
      backend: fakeLegacy(),
      sourceStore: new ReedySourceStore(),
    }));
    const results: Array<{ content: Array<{ type: string; text?: string }> }> = [];
    for await (const r of adapter.run({
      messages: messages.map((m) => ({ role: m.role, content: [{ type: 'text', text: m.text }] })),
      abortSignal: undefined,
    } as unknown as Parameters<typeof adapter.run>[0]) as AsyncIterable<(typeof results)[0]>) {
      results.push(r);
    }
    return results;
  };

  it('adds the images a model returns to the answer', async () => {
    streamTextMock.mockImplementation(
      (args: RunCall) =>
        ({
          ...args,
          textStream: asyncIter(['Here is the map.']),
          steps: Promise.resolve([
            { files: [{ mediaType: 'image/png', base64: 'iVBORw0KGgo=' }] },
            { files: [{ mediaType: 'application/pdf', base64: 'JVBERi0=' }] },
          ]),
        }) as unknown,
    );

    const results = await runOnce([{ role: 'user', text: 'Draw the map' }]);

    expect(results.at(-1)!.content).toEqual([
      {
        type: 'text',
        text: 'Here is the map.\n\n![Generated image](data:image/png;base64,iVBORw0KGgo=)',
      },
    ]);
  });

  it('sends earlier inline images back as a placeholder, not their bytes', async () => {
    await runOnce([
      { role: 'user', text: 'Draw the map' },
      {
        role: 'assistant',
        text: 'Here.\n\n![Generated image](data:image/png;base64,iVBORw0KGgo=)',
      },
      { role: 'user', text: 'Make it bigger' },
    ]);

    const call = streamTextMock.mock.calls[0]![0] as RunCall;
    expect(call.messages[1]!.content).toBe('Here.\n\n[image: Generated image]');
  });
});

// MCP servers listed in mcp.json add their tools to both chat paths.
describe('TauriChatAdapter MCP tools', () => {
  const mcpTool = { __mock: 'mcp-tool' };
  const runWith = async (backend: RetrievalBackend, reedy: boolean) => {
    const close = vi.fn(async () => {});
    let showImage: (img: { mediaType: string; base64: string }) => void = () => {};
    const connectMcp = vi.fn(async (onImage: typeof showImage) => {
      showImage = onImage;
      return {
        tools: { hf__search: mcpTool } as unknown as Record<string, Tool<unknown, unknown>>,
        instructions: ['hf: Prefer hf_fs.'],
        errors: [],
        close,
      };
    });
    streamTextMock.mockImplementation(
      (args: RunCall) =>
        ({
          ...args,
          textStream: (async function* () {
            showImage({ mediaType: 'image/png', base64: 'AAAA' });
            yield 'Here it is.';
          })(),
        }) as unknown,
    );
    const adapter = createTauriAdapter(() => ({
      settings: { ...baseSettings, reedy: { enabled: reedy } },
      bookHash: 'bk1',
      bookTitle: 'Title',
      authorName: 'Author',
      currentPage: 0,
      backend,
      sourceStore: new ReedySourceStore(),
      connectMcp,
    }));
    const results: Array<{ content: Array<{ text?: string }> }> = [];
    for await (const r of adapter.run({
      messages: [{ role: 'user', content: [{ type: 'text', text: 'Draw a castle' }] }],
      abortSignal: undefined,
    } as unknown as Parameters<typeof adapter.run>[0]) as AsyncIterable<(typeof results)[0]>) {
      results.push(r);
    }
    return { call: streamTextMock.mock.calls[0]![0] as RunCall, close, results };
  };

  it('gives the agent path the MCP tools next to lookupPassage, with room for several calls', async () => {
    const { call, close } = await runWith(fakeReedy(), true);

    expect(Object.keys(call.tools!)).toEqual(['lookupPassage', 'hf__search']);
    expect(call.stopWhen).toEqual({ __stepCountIs: 12 });
    expect(call.system).toContain('hf: Prefer hf_fs.');
    expect(call.system).toContain('![');
    expect(close).toHaveBeenCalled();
  });

  it('gives the classic path the MCP tools too', async () => {
    const { call } = await runWith(fakeLegacy(), false);

    expect(Object.keys(call.tools!)).toEqual(['hf__search']);
    expect(call.stopWhen).toEqual({ __stepCountIs: 12 });
  });

  it('adds the images tools returned to the answer', async () => {
    const { results } = await runWith(fakeLegacy(), false);

    expect(results.at(-1)!.content[0]!.text).toBe(
      'Here it is.\n\n![Generated image](data:image/png;base64,AAAA)',
    );
  });

  it('keeps the classic path tool-free without MCP servers', async () => {
    await runOnceLegacyWithoutMcp();
    const call = streamTextMock.mock.calls[0]![0] as RunCall;
    expect(call.tools).toBeUndefined();
    expect(call.stopWhen).toBeUndefined();
  });
});

async function runOnceLegacyWithoutMcp() {
  const adapter = createTauriAdapter(() => ({
    settings: { ...baseSettings, reedy: { enabled: false } },
    bookHash: 'bk1',
    bookTitle: 'Title',
    authorName: 'Author',
    currentPage: 0,
    backend: fakeLegacy(),
    sourceStore: new ReedySourceStore(),
    connectMcp: async () => null,
  }));
  for await (const _ of adapter.run({
    messages: [{ role: 'user', content: [{ type: 'text', text: 'hi' }] }],
    abortSignal: undefined,
  } as unknown as Parameters<typeof adapter.run>[0]) as AsyncIterable<unknown>) {
    /* drain */
  }
}

// The classic path always sends the passages on the reader's open page, not
// only the ones that match the question's words.
describe('TauriChatAdapter open page', () => {
  const at = (id: string, text: string, sectionIndex = 15): ScoredChunk => ({
    id,
    bookHash: 'bk1',
    sectionIndex,
    chapterIndex: 5,
    chapterTitle: '1 Resource-Efficient Model Deployment',
    pageNumber: 10,
    text,
    searchMethod: 'hybrid',
    score: 1,
  });

  it('puts the open page passages in the prompt, ahead of and not repeated in the matches', async () => {
    const here = [at('s15-a', 'Section 1.2 body text')];
    const backend = {
      ...fakeLegacy({ searchResult: [at('contents', 'Contents page 1.2 ...', 6), here[0]!] }),
      chunksAtPosition: vi.fn(async () => here),
    };
    const sourceStore = new ReedySourceStore();
    const adapter = createTauriAdapter(() => ({
      settings: { ...baseSettings, reedy: { enabled: false } },
      bookHash: 'bk1',
      bookTitle: 'Enterprise AI',
      authorName: '',
      currentPage: 10,
      currentSection: 15,
      backend,
      sourceStore,
    }));

    await drainRun(
      adapter.run({
        messages: [{ role: 'user', content: [{ type: 'text', text: 'Explain section 1.2' }] }],
        abortSignal: undefined,
      } as unknown as Parameters<typeof adapter.run>[0]) as AsyncIterable<unknown>,
    );

    expect(backend.chunksAtPosition).toHaveBeenCalledWith('bk1', {
      sectionIndex: 15,
      position: 10,
      count: 3,
    });
    const system = (streamTextMock.mock.calls[0]![0] as RunCall).system;
    const openBlock = system.slice(system.indexOf('<OPEN_PAGE'), system.indexOf('<BOOK_PASSAGES'));
    expect(openBlock).toContain('Section 1.2 body text');
    expect(system.split('Section 1.2 body text')).toHaveLength(2);
    const sources = (sourceStore as unknown as { sources: Map<string, Array<{ id: string }>> })
      .sources;
    expect([...sources.values()].flat().map((s) => s.id)).toEqual(['s15-a', 'contents']);
  });
});
