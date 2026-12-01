import { embed, embedMany } from 'ai';
import { aiStore } from './storage/aiStore';
import { indexStoreFor, type IndexStore } from './storage/indexStore';
import { chunkSection, extractTextFromDocument, splitText, SIZE_PER_PAGE } from './utils/chunker';
import { withRetryAndTimeout, AI_TIMEOUTS, AI_RETRY_CONFIGS } from './utils/retry';
import { resolveAIProvider } from './providers';
import { aiLogger } from './logger';
import type { AISettings, TextChunk, ScoredChunk, EmbeddingProgress, BookIndexMeta } from './types';

interface SectionItem {
  id: string;
  size: number;
  linear: string;
  createDocument: () => Promise<Document>;
}

interface TOCItem {
  id: number;
  label: string;
  href?: string;
  subitems?: TOCItem[];
}

export interface BookDocType {
  sections?: SectionItem[];
  toc?: TOCItem[];
  metadata?: { title?: string | { [key: string]: string }; author?: string | { name?: string } };
  splitTOCHref?(
    href: string,
  ): Array<string | number | null> | Promise<Array<string | number | null>>;
}

export async function isBookIndexed(
  bookHash: string,
  store: IndexStore = aiStore,
): Promise<boolean> {
  const indexed = await store.isIndexed(bookHash);
  aiLogger.rag.isIndexed(bookHash, indexed);
  return indexed;
}

function extractTitle(metadata?: BookDocType['metadata']): string {
  if (!metadata?.title) return 'Unknown Book';
  if (typeof metadata.title === 'string') return metadata.title;
  return (
    metadata.title['en'] ||
    metadata.title['default'] ||
    Object.values(metadata.title)[0] ||
    'Unknown Book'
  );
}

function extractAuthor(metadata?: BookDocType['metadata']): string {
  if (!metadata?.author) return 'Unknown Author';
  if (typeof metadata.author === 'string') return metadata.author;
  return metadata.author.name || 'Unknown Author';
}

function getChapterTitle(toc: TOCItem[] | undefined, sectionIndex: number): string {
  if (!toc || toc.length === 0) return `Section ${sectionIndex + 1}`;
  for (let i = toc.length - 1; i >= 0; i--) {
    if (toc[i]!.id <= sectionIndex) return toc[i]!.label;
  }
  return toc[0]?.label || `Section ${sectionIndex + 1}`;
}

interface Chapter {
  title: string;
  sectionIndices: number[];
}

// TOC entries that group chapters rather than being one ("Part I", "Book 2", "Section A").
const GROUPING_LABEL =
  /^(part|partie|parte|teil|book|libro|livre|volume|volumen|tomo|section|secci[oó]n)\b/i;

// The chapter-level TOC entries: a grouping entry is replaced by the chapters under it
// (recursively, for Book > Part > Chapter). It stays listed after its chapters so its own
// title pages form a small unit, and a chapter starting on the same section wins the title.
function chapterEntries(items: TOCItem[]): TOCItem[] {
  return items.flatMap((item) =>
    item.subitems?.length && GROUPING_LABEL.test(item.label.trim())
      ? [...chapterEntries(item.subitems), item]
      : [item],
  );
}

// Group sections into chapters at the sections the chapter-level TOC entries point to,
// so each embedding batch covers one chapter even when the TOC groups chapters into parts.
// Falls back to one chapter per section when the TOC can't be resolved to sections.
async function splitIntoChapters(bookDoc: BookDocType): Promise<Chapter[]> {
  const sections = bookDoc.sections || [];
  const toc = bookDoc.toc || [];
  const idToIndex = new Map(sections.map((s, i) => [String(s.id), i]));
  const starts = new Map<number, string>();
  for (const item of chapterEntries(toc)) {
    if (!item.href || !bookDoc.splitTOCHref) continue;
    const [id] = await bookDoc.splitTOCHref(item.href);
    const index = id == null ? undefined : idToIndex.get(String(id));
    if (index !== undefined && !starts.has(index)) starts.set(index, item.label);
  }

  if (starts.size === 0) {
    return sections.map((_, i) => ({ title: getChapterTitle(toc, i), sectionIndices: [i] }));
  }

  const chapters: Chapter[] = [];
  for (let i = 0; i < sections.length; i++) {
    const title = starts.get(i);
    if (title !== undefined || chapters.length === 0) {
      chapters.push({ title: title ?? getChapterTitle(toc, i), sectionIndices: [] });
    }
    chapters[chapters.length - 1]!.sectionIndices.push(i);
  }
  return chapters;
}

/** Passages embedded per request when the whole book is indexed as one text. */
export const BOOK_EMBED_BATCH = 64;

type Provider = Awaited<ReturnType<typeof resolveAIProvider>>;

async function embedChunks(provider: Provider, chunks: TextChunk[], label: string) {
  try {
    const { embeddings } = await withRetryAndTimeout(
      () =>
        embedMany({
          model: provider.getEmbeddingModel(),
          values: chunks.map((chunk) => chunk.text),
        }),
      AI_TIMEOUTS.EMBEDDING_BATCH,
      AI_RETRY_CONFIGS.EMBEDDING,
    );
    chunks.forEach((chunk, k) => {
      chunk.embedding = embeddings[k];
    });
  } catch (e) {
    aiLogger.embedding.error(label, (e as Error).message);
    throw e;
  }
}

interface IndexRun {
  store: IndexStore;
  bookDoc: BookDocType;
  bookHash: string;
  provider: Provider;
  cumulativeSizes: number[];
  onProgress?: (progress: EmbeddingProgress) => void;
}

// One TOC chapter at a time: chunk its sections, embed, store.
async function indexByChapter(run: IndexRun): Promise<TextChunk[]> {
  const { store, bookDoc, bookHash, provider, cumulativeSizes, onProgress } = run;
  const sections = bookDoc.sections || [];
  const chapters = await splitIntoChapters(bookDoc);
  const allChunks: TextChunk[] = [];

  for (let c = 0; c < chapters.length; c++) {
    const chapter = chapters[c]!;
    onProgress?.({
      current: c,
      total: chapters.length,
      phase: 'embedding',
      chapterTitle: chapter.title,
    });
    aiLogger.rag.indexProgress('embedding', c, chapters.length);

    const chunks: TextChunk[] = [];
    for (const i of chapter.sectionIndices) {
      try {
        const doc = await sections[i]!.createDocument();
        const text = extractTextFromDocument(doc);
        if (text.length < 100) continue;
        const sectionChunks = chunkSection(
          doc,
          i,
          chapter.title,
          bookHash,
          cumulativeSizes[i] ?? 0,
        );
        aiLogger.chunker.section(i, text.length, sectionChunks.length);
        for (const chunk of sectionChunks) chunks.push({ ...chunk, chapterIndex: c });
      } catch (e) {
        aiLogger.chunker.error(i, (e as Error).message);
      }
    }
    if (chunks.length === 0) continue;

    await embedChunks(provider, chunks, `chapter ${c}`);
    aiLogger.store.saveChunks(bookHash, chunks.length);
    await store.saveChunks(chunks);
    allChunks.push(...chunks);
  }
  onProgress?.({ current: chapters.length, total: chapters.length, phase: 'embedding' });
  return allChunks;
}

// The whole book as one text: passages run across sections and chapters and
// are embedded BOOK_EMBED_BATCH at a time. Each passage is placed (section,
// chapter, page) where it starts.
async function indexWholeBook(run: IndexRun): Promise<TextChunk[]> {
  const { store, bookDoc, bookHash, provider, cumulativeSizes, onProgress } = run;
  const sections = bookDoc.sections || [];
  const chapters = await splitIntoChapters(bookDoc);
  const chapterOf = new Map<number, number>();
  chapters.forEach((ch, c) => ch.sectionIndices.forEach((i) => chapterOf.set(i, c)));

  const segments: { sectionIndex: number; start: number }[] = [];
  let fullText = '';
  for (let i = 0; i < sections.length; i++) {
    try {
      const text = extractTextFromDocument(await sections[i]!.createDocument());
      if (text.length < 100) continue;
      if (fullText) fullText += '\n\n';
      segments.push({ sectionIndex: i, start: fullText.length });
      fullText += text;
    } catch (e) {
      aiLogger.chunker.error(i, (e as Error).message);
    }
  }

  const chunks: TextChunk[] = splitText(fullText).map((span, n) => {
    let seg = segments[0]!;
    for (const s of segments) {
      if (s.start > span.start) break;
      seg = s;
    }
    const chapterIndex = chapterOf.get(seg.sectionIndex) ?? 0;
    const offset = (cumulativeSizes[seg.sectionIndex] ?? 0) + span.start - seg.start;
    return {
      id: `${bookHash}-b${n}`,
      bookHash,
      sectionIndex: seg.sectionIndex,
      chapterIndex,
      chapterTitle: chapters[chapterIndex]?.title ?? `Section ${seg.sectionIndex + 1}`,
      text: span.text,
      pageNumber: Math.floor(offset / SIZE_PER_PAGE),
    };
  });

  const batches = Math.ceil(chunks.length / BOOK_EMBED_BATCH);
  for (let b = 0; b < batches; b++) {
    onProgress?.({ current: b, total: batches, phase: 'embedding', unit: 'batch' });
    aiLogger.rag.indexProgress('embedding', b, batches);
    const batch = chunks.slice(b * BOOK_EMBED_BATCH, (b + 1) * BOOK_EMBED_BATCH);
    await embedChunks(provider, batch, `batch ${b}`);
    aiLogger.store.saveChunks(bookHash, batch.length);
    await store.saveChunks(batch);
  }
  onProgress?.({ current: batches, total: batches, phase: 'embedding', unit: 'batch' });
  return chunks;
}

export async function indexBook(
  bookDoc: BookDocType,
  bookHash: string,
  settings: AISettings,
  onProgress?: (progress: EmbeddingProgress) => void,
): Promise<void> {
  const startTime = Date.now();
  const title = extractTitle(bookDoc.metadata);
  const store = indexStoreFor(settings);

  if (await store.isIndexed(bookHash)) {
    aiLogger.rag.isIndexed(bookHash, true);
    return;
  }

  aiLogger.rag.indexStart(bookHash, title);
  const provider = await resolveAIProvider(settings);
  const sections = bookDoc.sections || [];
  const granularity = settings.indexGranularity ?? 'chapter';

  // calculate cumulative character sizes like toc.ts does
  const sizes = sections.map((s) => (s.linear !== 'no' && s.size > 0 ? s.size : 0));
  let cumulative = 0;
  const cumulativeSizes = sizes.map((size) => {
    const current = cumulative;
    cumulative += size;
    return current;
  });

  try {
    onProgress?.({ current: 0, total: 1, phase: 'chunking' });
    // drop records left by an earlier interrupted run so they can't mix with this one
    await store.clearBook(bookHash);
    const run = { store, bookDoc, bookHash, provider, cumulativeSizes, onProgress };
    const allChunks =
      granularity === 'book' ? await indexWholeBook(run) : await indexByChapter(run);

    aiLogger.chunker.complete(bookHash, allChunks.length);
    if (allChunks.length === 0) {
      aiLogger.rag.indexComplete(bookHash, 0, Date.now() - startTime);
      return;
    }

    onProgress?.({ current: 0, total: 2, phase: 'indexing' });
    aiLogger.store.saveBM25(bookHash);
    await store.saveBM25Index(bookHash, allChunks);

    // meta goes last: isIndexed() only reports true once every chunk is stored
    const meta: BookIndexMeta = {
      bookHash,
      bookTitle: title,
      authorName: extractAuthor(bookDoc.metadata),
      totalSections: sections.length,
      totalChunks: allChunks.length,
      embeddingModel: provider.getEmbeddingModelId(),
      lastUpdated: Date.now(),
      granularity,
    };
    onProgress?.({ current: 1, total: 2, phase: 'indexing' });
    aiLogger.store.saveMeta(meta);
    await store.saveMeta(meta);

    onProgress?.({ current: 2, total: 2, phase: 'indexing' });
    aiLogger.rag.indexComplete(bookHash, allChunks.length, Date.now() - startTime);
  } catch (error) {
    aiLogger.rag.indexError(bookHash, (error as Error).message);
    throw error;
  }
}

export async function hybridSearch(
  bookHash: string,
  query: string,
  settings: AISettings,
  topK = 10,
  maxPage?: number,
): Promise<ScoredChunk[]> {
  aiLogger.search.query(query, maxPage);
  const store = indexStoreFor(settings);
  let queryEmbedding: number[] | null = null;

  try {
    const provider = await resolveAIProvider(settings);
    // vectors from a different embedding model (e.g. the OpenRouter fallback for a book
    // indexed with LM Studio) can't be compared, so that case searches by keywords only
    const meta = await store.getMeta(bookHash);
    if (!meta || meta.embeddingModel === provider.getEmbeddingModelId()) {
      const { embedding } = await withRetryAndTimeout(
        () => embed({ model: provider.getEmbeddingModel(), value: query }),
        AI_TIMEOUTS.EMBEDDING_SINGLE,
        AI_RETRY_CONFIGS.EMBEDDING,
      );
      queryEmbedding = embedding;
    }
  } catch {
    // bm25 only fallback
  }

  const results = await store.hybridSearch(bookHash, queryEmbedding, query, topK, maxPage);
  aiLogger.search.hybridResults(results.length, [...new Set(results.map((r) => r.searchMethod))]);
  return results;
}

/**
 * The passages on the page the reader has open: those of the open section
 * (a PDF page, or an EPUB chapter file) nearest the reading position, in
 * reading order. A section with no text (a figure page) falls back to the
 * nearest earlier one; nothing past the open section is returned.
 */
export async function chunksAtPosition(
  bookHash: string,
  { sectionIndex, position, count }: { sectionIndex: number; position: number; count: number },
  store: IndexStore = aiStore,
): Promise<ScoredChunk[]> {
  const chunks = await store.getChunks(bookHash);
  const upToHere = chunks.filter((c) => c.sectionIndex <= sectionIndex);
  if (!upToHere.length) return [];
  const section = Math.max(...upToHere.map((c) => c.sectionIndex));
  return upToHere
    .map((chunk, order) => ({ chunk, order }))
    .filter(({ chunk }) => chunk.sectionIndex === section)
    .sort(
      (a, b) =>
        Math.abs(a.chunk.pageNumber - position) - Math.abs(b.chunk.pageNumber - position) ||
        // on a tie, what is at or after the position: the page in front of the reader
        Number(a.chunk.pageNumber < position) - Number(b.chunk.pageNumber < position) ||
        a.order - b.order,
    )
    .slice(0, count)
    .sort((a, b) => a.order - b.order)
    .map(({ chunk }) => ({ ...chunk, score: 1, searchMethod: 'hybrid' as const }));
}

export async function clearBookIndex(bookHash: string, store: IndexStore = aiStore): Promise<void> {
  aiLogger.store.clear(bookHash);
  await store.clearBook(bookHash);
}
