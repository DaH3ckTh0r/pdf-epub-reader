import { beforeEach, describe, expect, test, vi } from 'vitest';
import type { AISettings, ScoredChunk, TextChunk } from '@/services/ai/types';

const invoke = vi.fn();
vi.mock('@tauri-apps/api/core', () => ({ invoke: (...args: unknown[]) => invoke(...args) }));

let tauri = true;
vi.mock('@/services/environment', () => ({ isTauriAppPlatform: () => tauri }));

// the OS keychain
const keychain = new Map<string, string>();
const bridge = vi.hoisted(() => ({
  getSecureItem: vi.fn(),
  setSecureItem: vi.fn(),
  clearSecureItem: vi.fn(),
}));
vi.mock('@/utils/bridge', () => bridge);

vi.mock('@/services/ai/storage/aiStore', () => ({ aiStore: { name: 'idb' } }));

import {
  indexStoreFor,
  loadPostgresUrl,
  PostgresIndexStore,
  POSTGRES_URL_KEY,
  savePostgresUrl,
} from '@/services/ai/storage/indexStore';
import { aiStore } from '@/services/ai/storage/aiStore';

const URL = 'postgres://reader:s3cret@localhost/books';
const chunk = (id: string, text = id): TextChunk => ({
  id,
  bookHash: 'b',
  sectionIndex: 0,
  chapterIndex: 0,
  chapterTitle: 'One',
  text,
  pageNumber: 1,
});
const scored = (id: string, score: number, searchMethod: ScoredChunk['searchMethod']) => ({
  ...chunk(id),
  score,
  searchMethod,
});

beforeEach(() => {
  tauri = true;
  invoke.mockReset();
  keychain.clear();
  bridge.getSecureItem.mockReset().mockImplementation(async ({ key }: { key: string }) => {
    const value = keychain.get(key);
    return value === undefined ? {} : { value };
  });
  bridge.setSecureItem
    .mockReset()
    .mockImplementation(async ({ key, value }: { key: string; value: string }) => {
      keychain.set(key, value);
      return { success: true };
    });
  bridge.clearSecureItem.mockReset().mockImplementation(async ({ key }: { key: string }) => {
    keychain.delete(key);
    return { success: true };
  });
});

describe('indexStoreFor', () => {
  test('IndexedDB unless PostgreSQL is chosen', () => {
    expect(indexStoreFor({} as AISettings)).toBe(aiStore);
    expect(indexStoreFor({ indexStorage: 'indexeddb' } as AISettings)).toBe(aiStore);
  });

  test('PostgreSQL on desktop', () => {
    const settings = { indexStorage: 'postgres' } as AISettings;
    const store = indexStoreFor(settings);
    expect(store).toBeInstanceOf(PostgresIndexStore);
    expect(indexStoreFor({ ...settings })).toBe(store);
  });

  test('IndexedDB on the web, where the database cannot be reached', () => {
    tauri = false;
    expect(indexStoreFor({ indexStorage: 'postgres' } as AISettings)).toBe(aiStore);
  });
});

// The connection string carries the database password: it lives in the OS
// keychain, never in the settings file.
describe('the connection string', () => {
  test('is saved to and read from the keychain', async () => {
    await savePostgresUrl(URL);
    expect(keychain.get(POSTGRES_URL_KEY)).toBe(URL);
    expect(await loadPostgresUrl()).toBe(URL);
  });

  test('saving an empty one removes it from the keychain', async () => {
    await savePostgresUrl(URL);
    await savePostgresUrl('  ');
    expect(keychain.has(POSTGRES_URL_KEY)).toBe(false);
    expect(await loadPostgresUrl()).toBe('');
  });

  test('saving fails loudly when the keychain refuses it', async () => {
    bridge.setSecureItem.mockResolvedValueOnce({ success: false, error: 'locked' });
    await expect(savePostgresUrl(URL)).rejects.toThrow('locked');
  });

  test('a keychain that cannot be read is reported, not taken as no string', async () => {
    bridge.getSecureItem.mockResolvedValueOnce({ error: 'no Secret Service' });
    await expect(loadPostgresUrl()).rejects.toThrow('no Secret Service');
  });

  test('after a launch the store reads it from the keychain once, and uses a new one at once', async () => {
    keychain.set(POSTGRES_URL_KEY, URL); // saved in an earlier session
    vi.resetModules();
    const fresh = await import('@/services/ai/storage/indexStore');
    const store = fresh.indexStoreFor({ indexStorage: 'postgres' } as AISettings);
    invoke.mockResolvedValue(null);
    await store.getMeta('b');
    await store.getMeta('b');
    expect(bridge.getSecureItem).toHaveBeenCalledTimes(1);
    expect(invoke).toHaveBeenLastCalledWith('pg_index_get_meta', { url: URL, bookHash: 'b' });

    const other = 'postgres://reader:new@db.example/books';
    await fresh.savePostgresUrl(other);
    await store.getMeta('b');
    expect(invoke).toHaveBeenLastCalledWith('pg_index_get_meta', { url: other, bookHash: 'b' });
  });

  test('a failed keychain read is retried on the next call', async () => {
    keychain.set(POSTGRES_URL_KEY, URL);
    vi.resetModules();
    const fresh = await import('@/services/ai/storage/indexStore');
    const store = fresh.indexStoreFor({ indexStorage: 'postgres' } as AISettings);
    bridge.getSecureItem.mockResolvedValueOnce({ error: 'locked' });
    await expect(store.getMeta('b')).rejects.toThrow('locked');
    invoke.mockResolvedValue(null);
    await store.getMeta('b');
    expect(invoke).toHaveBeenLastCalledWith('pg_index_get_meta', { url: URL, bookHash: 'b' });
  });
});

describe('PostgresIndexStore', () => {
  let store: PostgresIndexStore;
  beforeEach(async () => {
    await savePostgresUrl(URL);
    store = new PostgresIndexStore();
  });

  test('a book is indexed once its meta lists passages', async () => {
    invoke.mockResolvedValueOnce(null);
    expect(await store.isIndexed('b')).toBe(false);
    invoke.mockResolvedValueOnce({ bookHash: 'b', totalChunks: 3 });
    expect(await store.isIndexed('b')).toBe(true);
    expect(invoke).toHaveBeenCalledWith('pg_index_get_meta', { url: URL, bookHash: 'b' });
  });

  test('search runs in the database and merges its two lists like IndexedDB', async () => {
    invoke.mockResolvedValueOnce({
      vector: [scored('a', 0.9, 'vector'), scored('b', 0.45, 'vector')],
      keyword: [scored('b', 4, 'bm25'), scored('c', 2, 'bm25')],
    });
    const results = await store.hybridSearch('b', [0.1, 0.2], 'who', 2, 30);

    expect(invoke).toHaveBeenCalledWith('pg_index_search', {
      url: URL,
      bookHash: 'b',
      embedding: [0.1, 0.2],
      query: 'who',
      limit: 4,
      maxPage: 30,
    });
    // a: 1.0 (vector), b: max(0.5, 0.8) as hybrid; c: 0.4 falls off topK
    expect(results.map((r) => [r.id, r.score, r.searchMethod])).toEqual([
      ['a', 1, 'vector'],
      ['b', 0.8, 'hybrid'],
    ]);
  });

  test('passages are loaded once per book and reloaded after new ones are stored', async () => {
    invoke.mockResolvedValue([chunk('a')]);
    await store.getChunks('b');
    await store.getChunks('b');
    expect(invoke).toHaveBeenCalledTimes(1);

    await store.saveChunks([chunk('z')]);
    await store.getChunks('b');
    expect(invoke.mock.calls.map((c) => c[0])).toEqual([
      'pg_index_chunks',
      'pg_index_save_chunks',
      'pg_index_chunks',
    ]);
  });
});
