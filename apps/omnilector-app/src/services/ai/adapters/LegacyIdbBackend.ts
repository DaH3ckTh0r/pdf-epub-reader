import type { BookDoc } from '@/libs/document';
import {
  chunksAtPosition,
  hybridSearch,
  indexBook as ragIndexBook,
  isBookIndexed,
} from '../ragService';
import { indexStoreFor, type IndexStore } from '../storage/indexStore';
import type { AISettings, ScoredChunk } from '../types';
import type { BackendIndexOptions, RetrievalBackend } from './retrievalBackend';

/**
 * Thin RetrievalBackend façade around the legacy ragService, on the index
 * store the settings choose (IndexedDB, or PostgreSQL on desktop), so
 * the chat adapter can hold a uniform reference. No behaviour change vs.
 * the pre-Reedy code path — just decouples the adapter from direct module
 * imports so we can swap to Reedy without `if (backendKind === ...)`
 * branches scattered across the file.
 */
export class LegacyIdbBackend implements RetrievalBackend {
  readonly kind = 'legacy-idb' as const;

  private readonly store: IndexStore;

  constructor(private readonly settings: AISettings) {
    this.store = indexStoreFor(settings);
  }

  isIndexed(bookHash: string): Promise<boolean> {
    return isBookIndexed(bookHash, this.store);
  }

  async indexBook(
    bookDoc: BookDoc,
    bookHash: string,
    options?: BackendIndexOptions,
  ): Promise<void> {
    await ragIndexBook(
      bookDoc as unknown as Parameters<typeof ragIndexBook>[0],
      bookHash,
      this.settings,
      options?.onProgress,
    );
  }

  clearBook(bookHash: string): Promise<void> {
    return this.store.clearBook(bookHash);
  }

  searchForSystemPrompt(
    query: string,
    bookHash: string,
    options: { topK: number; spoilerBoundPosition?: number },
  ): Promise<ScoredChunk[]> {
    return hybridSearch(bookHash, query, this.settings, options.topK, options.spoilerBoundPosition);
  }

  chunksAtPosition(
    bookHash: string,
    options: { sectionIndex: number; position: number; count: number },
  ): Promise<ScoredChunk[]> {
    return chunksAtPosition(bookHash, options, this.store);
  }
}
