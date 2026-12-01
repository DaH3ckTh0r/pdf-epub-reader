import { beforeEach, describe, expect, test, vi } from 'vitest';
import type { TextChunk } from '@/services/ai/types';

const events: string[] = [];
const saved: TextChunk[][] = [];

vi.mock('ai', () => ({
  embed: vi.fn(async () => ({ embedding: [0.3, 0.4] })),
  embedMany: vi.fn(async ({ values }: { values: string[] }) => {
    events.push(`embed:${values.length}`);
    if (values.some((v) => v.includes('FAIL'))) throw new Error('embedding failed');
    return { embeddings: values.map(() => [0.1, 0.2]) };
  }),
}));

const activeEmbeddingModel = { id: 'm' };
vi.mock('@/services/ai/providers', () => ({
  resolveAIProvider: async () => ({
    getEmbeddingModel: () => ({}),
    getEmbeddingModelId: () => activeEmbeddingModel.id,
  }),
}));

vi.mock('@/services/ai/utils/retry', () => ({
  withRetryAndTimeout: (fn: () => Promise<unknown>) => fn(),
  AI_TIMEOUTS: {},
  AI_RETRY_CONFIGS: {},
}));

vi.mock('@/services/ai/storage/aiStore', () => ({
  aiStore: {
    isIndexed: vi.fn(async () => false),
    clearBook: vi.fn(async () => {
      events.push('clear');
    }),
    saveChunks: vi.fn(async (chunks: TextChunk[]) => {
      events.push(`save:${chunks.length}`);
      saved.push(chunks);
    }),
    saveBM25Index: vi.fn(async () => {}),
    saveMeta: vi.fn(async () => {
      events.push('meta');
    }),
    getMeta: vi.fn(async () => ({ embeddingModel: 'nomic-embed-text' })),
    hybridSearch: vi.fn(async () => []),
    getChunks: vi.fn(async (): Promise<TextChunk[]> => []),
  },
}));

import {
  chunksAtPosition,
  hybridSearch,
  indexBook,
  type BookDocType,
  BOOK_EMBED_BATCH,
} from '@/services/ai/ragService';
import { aiStore } from '@/services/ai/storage/aiStore';
import type { AISettings } from '@/services/ai/types';

const settings = { provider: 'ollama', ollamaEmbeddingModel: 'm' } as AISettings;
const paragraph = (word: string) => `<p>${`${word} `.repeat(60)}</p>`;

function section(id: string, html: string) {
  return {
    id,
    size: html.length,
    linear: 'yes',
    createDocument: async () =>
      new DOMParser().parseFromString(`<html><body>${html}</body></html>`, 'text/html'),
  };
}

function book(toc?: BookDocType['toc']): BookDocType {
  return {
    metadata: { title: 'Book' },
    sections: [
      section('s0.xhtml', paragraph('alpha')),
      section('s1.xhtml', paragraph('beta')),
      section('s2.xhtml', paragraph('gamma')),
    ],
    toc,
    splitTOCHref: (href: string) => href.split('#'),
  };
}

describe('ragService.indexBook', () => {
  beforeEach(() => {
    events.length = 0;
    saved.length = 0;
    vi.clearAllMocks();
  });

  test('embeds and stores each TOC chapter before moving to the next', async () => {
    const toc = [
      { id: 0, label: 'One', href: 's0.xhtml' },
      { id: 1, label: 'Two', href: 's2.xhtml#start' },
    ];
    await indexBook(book(toc), 'hash-1', settings);

    expect(events.filter((e) => e !== 'clear' && e !== 'meta')).toEqual([
      `embed:${saved[0]!.length}`,
      `save:${saved[0]!.length}`,
      `embed:${saved[1]!.length}`,
      `save:${saved[1]!.length}`,
    ]);
    expect(saved).toHaveLength(2);
    // chapter "One" spans sections 0 and 1, chapter "Two" is section 2
    expect(new Set(saved[0]!.map((c) => c.sectionIndex))).toEqual(new Set([0, 1]));
    expect(saved[1]!.every((c) => c.sectionIndex === 2)).toBe(true);
    expect(saved[0]!.every((c) => c.chapterIndex === 0 && c.chapterTitle === 'One')).toBe(true);
    expect(saved[1]!.every((c) => c.chapterIndex === 1 && c.chapterTitle === 'Two')).toBe(true);
    // every stored record references the book and carries its embedding
    for (const chunk of saved.flat()) {
      expect(chunk.bookHash).toBe('hash-1');
      expect(chunk.embedding).toEqual([0.1, 0.2]);
    }
  });

  test('clears stale records for the book before storing, and saves meta last', async () => {
    await indexBook(book(), 'hash-2', settings);
    expect(events[0]).toBe('clear');
    expect(events.at(-1)).toBe('meta');
  });

  test('indexes the chapters inside parts, not whole parts', async () => {
    const doc = book([
      {
        id: 0,
        label: 'Part I Foundations',
        href: 's0.xhtml',
        subitems: [
          { id: 1, label: '1 Basics', href: 's1.xhtml' },
          {
            id: 2,
            label: '2 Methods',
            href: 's2.xhtml',
            // a chapter's own subsections stay inside the chapter
            subitems: [{ id: 3, label: '2.1 Details', href: 's3.xhtml' }],
          },
        ],
      },
      {
        id: 4,
        label: 'Part II Practice',
        href: 's4.xhtml',
        // chapter starting in the same section as its part keeps the chapter's title
        subitems: [{ id: 5, label: '3 Cases', href: 's4.xhtml#c3' }],
      },
    ]);
    doc.sections!.push(
      section('s3.xhtml', paragraph('delta')),
      section('s4.xhtml', paragraph('epsilon')),
    );
    await indexBook(doc, 'hash-parts', settings);

    const chapters = saved.map((chunks) => ({
      title: chunks[0]!.chapterTitle,
      sections: [...new Set(chunks.map((c) => c.sectionIndex))],
    }));
    expect(chapters).toEqual([
      { title: 'Part I Foundations', sections: [0] },
      { title: '1 Basics', sections: [1] },
      { title: '2 Methods', sections: [2, 3] },
      { title: '3 Cases', sections: [4] },
    ]);
  });

  test('without a usable TOC, each section is its own chapter', async () => {
    await indexBook(book(), 'hash-3', settings);
    expect(saved.map((chunks) => chunks[0]!.chapterIndex)).toEqual([0, 1, 2]);
  });

  test('a failed chapter keeps earlier chapters stored and never marks the book indexed', async () => {
    const doc = book();
    doc.sections![1] = section('s1.xhtml', paragraph('FAIL'));
    await expect(indexBook(doc, 'hash-4', settings)).rejects.toThrow('embedding failed');
    expect(saved).toHaveLength(1);
    expect(saved[0]![0]!.chapterIndex).toBe(0);
    expect(aiStore.saveMeta).not.toHaveBeenCalled();
  });
});

// Whole-book mode: the book is one continuous text, cut into passages with
// no regard for chapters, and embedded in fixed-size batches.
describe('ragService.indexBook, whole book', () => {
  const wholeBook = { ...settings, indexGranularity: 'book' } as AISettings;

  beforeEach(() => {
    events.length = 0;
    saved.length = 0;
    vi.clearAllMocks();
  });

  test('passages run across chapter boundaries', async () => {
    const toc = [
      { id: 0, label: 'One', href: 's0.xhtml' },
      { id: 1, label: 'Two', href: 's1.xhtml' },
      { id: 2, label: 'Three', href: 's2.xhtml' },
    ];
    await indexBook(book(toc), 'hash-b', wholeBook);

    const chunks = saved.flat();
    expect(chunks.some((c) => c.text.includes('alpha') && c.text.includes('beta'))).toBe(true);
    // each passage is placed where it starts: section, chapter and page
    const crossing = chunks.find((c) => c.text.includes('alpha') && c.text.includes('beta'))!;
    expect(crossing.sectionIndex).toBe(0);
    expect(crossing.chapterTitle).toBe('One');
    const last = chunks.at(-1)!;
    expect(last.text).toContain('gamma');
    expect(last.sectionIndex).toBeGreaterThan(0);
    expect(new Set(chunks.map((c) => c.id)).size).toBe(chunks.length);
    expect(aiStore.saveMeta).toHaveBeenCalledWith(
      expect.objectContaining({ granularity: 'book', totalChunks: chunks.length }),
    );
  });

  test('embeds and stores in batches of a fixed size, not per chapter', async () => {
    const doc = book();
    for (let i = 3; i < 2 * BOOK_EMBED_BATCH; i++) {
      doc.sections!.push(section(`s${i}.xhtml`, paragraph(`w${i}`)));
    }
    await indexBook(doc, 'hash-batches', wholeBook);

    const total = saved.flat().length;
    expect(total).toBeGreaterThan(BOOK_EMBED_BATCH);
    expect(saved.map((s) => s.length)).toEqual([BOOK_EMBED_BATCH, total - BOOK_EMBED_BATCH]);
  });
});

describe('ragService.hybridSearch', () => {
  beforeEach(() => vi.clearAllMocks());

  test('uses vector search when the book was indexed with the active embedding model', async () => {
    activeEmbeddingModel.id = 'nomic-embed-text';
    await hybridSearch('hash-1', 'gatsby', settings);
    expect(aiStore.hybridSearch).toHaveBeenCalledWith(
      'hash-1',
      [0.3, 0.4],
      'gatsby',
      10,
      undefined,
    );
  });

  test('falls back to keyword search when the active embedding model differs from the index', async () => {
    // e.g. indexed with LM Studio, now running on the OpenRouter fallback
    activeEmbeddingModel.id = 'openai/text-embedding-3-small';
    await hybridSearch('hash-1', 'gatsby', settings);
    expect(aiStore.hybridSearch).toHaveBeenCalledWith('hash-1', null, 'gatsby', 10, undefined);
  });
});

// The passages on the page the reader has open: questions like "explain
// section 1.2" or "what does this page mean" match the Contents page better
// than the section itself, so the chat always sends these too.
describe('ragService.chunksAtPosition', () => {
  const chunk = (id: string, sectionIndex: number, pageNumber: number): TextChunk => ({
    id,
    bookHash: 'b',
    sectionIndex,
    chapterIndex: 0,
    chapterTitle: `Section ${sectionIndex}`,
    text: id,
    pageNumber,
  });
  const indexed = [
    chunk('contents', 6, 4),
    chunk('s14-a', 14, 9),
    chunk('s15-a', 15, 9),
    chunk('s15-b', 15, 10),
    chunk('s15-c', 15, 11),
    chunk('s15-d', 15, 12),
    chunk('s16-a', 16, 12),
    chunk('s18-a', 18, 13),
  ];
  beforeEach(() => vi.mocked(aiStore.getChunks).mockResolvedValue(indexed));

  test('takes the open section passages nearest the reading position, in reading order', async () => {
    const found = await chunksAtPosition('b', { sectionIndex: 15, position: 11, count: 3 });

    expect(found.map((c) => c.id)).toEqual(['s15-b', 's15-c', 's15-d']);
  });

  test('uses the nearest earlier section with text when the open one has none (a figure page)', async () => {
    const found = await chunksAtPosition('b', { sectionIndex: 17, position: 13, count: 3 });

    expect(found.map((c) => c.id)).toEqual(['s16-a']);
  });

  test('never reaches past the open section', async () => {
    const found = await chunksAtPosition('b', { sectionIndex: 14, position: 9, count: 5 });

    expect(found.map((c) => c.id)).toEqual(['s14-a']);
  });

  test('finds nothing in a book that is not indexed', async () => {
    vi.mocked(aiStore.getChunks).mockResolvedValue([]);

    expect(await chunksAtPosition('b', { sectionIndex: 3, position: 2, count: 3 })).toEqual([]);
  });
});
