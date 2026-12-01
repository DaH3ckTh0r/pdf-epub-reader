import { invoke } from '@tauri-apps/api/core';
import { isTauriAppPlatform } from '@/services/environment';
import { clearSecureItem, getSecureItem, setSecureItem } from '@/utils/bridge';
import type { AISettings, BookIndexMeta, ScoredChunk, TextChunk } from '../types';
import { aiStore, type AIStore } from './aiStore';
import { mergeHybridResults } from './mergeResults';

/** Where a book's index lives: what ragService reads and writes. */
export type IndexStore = Pick<
  AIStore,
  | 'isIndexed'
  | 'getMeta'
  | 'saveChunks'
  | 'saveBM25Index'
  | 'saveMeta'
  | 'clearBook'
  | 'hybridSearch'
  | 'getChunks'
>;

/** Keychain entry holding the PostgreSQL connection string (it carries the password). */
export const POSTGRES_URL_KEY = 'ai-index-postgres-url';

// The connection string as last read from or saved to the keychain.
let postgresUrl: Promise<string> | null = null;

/** The connection string from the OS keychain; '' when none is saved. */
export async function loadPostgresUrl(): Promise<string> {
  const res = await getSecureItem({ key: POSTGRES_URL_KEY });
  if (res.error) {
    throw new Error(
      `Could not read the PostgreSQL connection string from the keychain: ${res.error}`,
    );
  }
  return res.value ?? '';
}

/** Saves the connection string to the OS keychain (an empty one removes it). */
export async function savePostgresUrl(url: string): Promise<void> {
  const value = url.trim();
  const res = value
    ? await setSecureItem({ key: POSTGRES_URL_KEY, value })
    : await clearSecureItem({ key: POSTGRES_URL_KEY });
  if (!res.success) {
    throw new Error(
      `The keychain did not save the connection string: ${res.error ?? 'unknown error'}`,
    );
  }
  postgresUrl = Promise.resolve(value);
}

/**
 * The index in PostgreSQL, through the desktop app's Rust side (pg_index.rs):
 * similarity (pgvector) and keyword (full-text) search run in the database.
 * The connection string is read from the keychain on first use.
 */
export class PostgresIndexStore implements IndexStore {
  private chunkCache = new Map<string, TextChunk[]>();

  private connection(): Promise<string> {
    if (!postgresUrl) {
      postgresUrl = loadPostgresUrl();
      // a failed read is retried next time
      postgresUrl.catch(() => {
        postgresUrl = null;
      });
    }
    return postgresUrl;
  }

  async getMeta(bookHash: string): Promise<BookIndexMeta | null> {
    const url = await this.connection();
    return invoke<BookIndexMeta | null>('pg_index_get_meta', { url, bookHash });
  }

  async isIndexed(bookHash: string): Promise<boolean> {
    const meta = await this.getMeta(bookHash);
    return meta !== null && meta.totalChunks > 0;
  }

  async saveChunks(chunks: TextChunk[]): Promise<void> {
    if (chunks.length === 0) return;
    await invoke('pg_index_save_chunks', { url: await this.connection(), chunks });
    this.chunkCache.delete(chunks[0]!.bookHash);
  }

  // The full-text column is filled as passages are stored.
  async saveBM25Index(): Promise<void> {}

  async saveMeta(meta: BookIndexMeta): Promise<void> {
    await invoke('pg_index_save_meta', { url: await this.connection(), meta });
  }

  async clearBook(bookHash: string): Promise<void> {
    await invoke('pg_index_clear_book', { url: await this.connection(), bookHash });
    this.chunkCache.delete(bookHash);
  }

  async hybridSearch(
    bookHash: string,
    queryEmbedding: number[] | null,
    query: string,
    topK: number,
    maxPage?: number,
  ): Promise<ScoredChunk[]> {
    const { vector, keyword } = await invoke<{ vector: ScoredChunk[]; keyword: ScoredChunk[] }>(
      'pg_index_search',
      {
        url: await this.connection(),
        bookHash,
        embedding: queryEmbedding,
        query,
        limit: topK * 2,
        maxPage: maxPage ?? null,
      },
    );
    return mergeHybridResults(vector, keyword, topK);
  }

  async getChunks(bookHash: string): Promise<TextChunk[]> {
    const cached = this.chunkCache.get(bookHash);
    if (cached) return cached;
    const chunks = await invoke<TextChunk[]>('pg_index_chunks', {
      url: await this.connection(),
      bookHash,
    });
    this.chunkCache.set(bookHash, chunks);
    return chunks;
  }
}

let postgresStore: PostgresIndexStore | null = null;

/** The store the settings choose. PostgreSQL is desktop only; the web uses IndexedDB. */
export function indexStoreFor(settings: AISettings): IndexStore {
  if (settings.indexStorage !== 'postgres' || !isTauriAppPlatform()) return aiStore;
  postgresStore ??= new PostgresIndexStore();
  return postgresStore;
}

/** Connects and names the server and pgvector versions, or throws why not. */
export const testPostgresIndex = (url: string): Promise<string> =>
  invoke<string>('pg_index_test', { url });
