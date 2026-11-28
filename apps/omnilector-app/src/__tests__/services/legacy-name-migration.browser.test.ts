import { afterEach, describe, expect, it } from 'vitest';
import { copyLegacyDatabase } from '@/services/legacyNameMigration';

const open = (name: string, version?: number, upgrade?: (db: IDBDatabase) => void) =>
  new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open(name, version);
    req.onupgradeneeded = () => upgrade?.(req.result);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
const all = (db: IDBDatabase, store: string) =>
  new Promise<unknown[]>((resolve) => {
    const req = db.transaction(store).objectStore(store).getAll();
    req.onsuccess = () => resolve(req.result);
  });
const drop = (name: string) =>
  new Promise<void>((resolve) => {
    const req = indexedDB.deleteDatabase(name);
    req.onsuccess = req.onerror = req.onblocked = () => resolve();
  });

// The AI sessions and book indexes lived in the "readest-ai" database; after
// the rename the app opens "omnilector-ai", so the old one is copied over once.
describe('copyLegacyDatabase', () => {
  afterEach(async () => {
    await drop('legacy-src');
    await drop('legacy-dst');
  });

  it('copies stores, indexes and records into the new database', async () => {
    const src = await open('legacy-src', 3, (db) => {
      db.createObjectStore('conversations', { keyPath: 'id' }).createIndex('bookHash', 'bookHash');
      db.createObjectStore('blobs');
    });
    await new Promise<void>((resolve) => {
      const tx = src.transaction(['conversations', 'blobs'], 'readwrite');
      tx.objectStore('conversations').put({ id: 'c1', bookHash: 'b1', title: 'Rabbit hole' });
      tx.objectStore('blobs').put({ size: 3 }, 'outline-key');
      tx.oncomplete = () => resolve();
    });
    src.close();

    await copyLegacyDatabase('legacy-src', 'legacy-dst');

    const dst = await open('legacy-dst');
    expect(dst.version).toBe(3);
    expect(await all(dst, 'conversations')).toEqual([
      { id: 'c1', bookHash: 'b1', title: 'Rabbit hole' },
    ]);
    expect([...dst.transaction('conversations').objectStore('conversations').indexNames]).toEqual([
      'bookHash',
    ]);
    const key = await new Promise((resolve) => {
      const req = dst.transaction('blobs').objectStore('blobs').getAllKeys();
      req.onsuccess = () => resolve(req.result);
    });
    expect(key).toEqual(['outline-key']);
    dst.close();
  });

  it('leaves an existing new database alone', async () => {
    (await open('legacy-src', 1, (db) => db.createObjectStore('s', { keyPath: 'id' }))).close();
    const dst = await open('legacy-dst', 1, (db) => db.createObjectStore('s', { keyPath: 'id' }));
    await new Promise<void>((resolve) => {
      const tx = dst.transaction('s', 'readwrite');
      tx.objectStore('s').put({ id: 'new' });
      tx.oncomplete = () => resolve();
    });
    dst.close();

    await copyLegacyDatabase('legacy-src', 'legacy-dst');

    const after = await open('legacy-dst');
    expect(await all(after, 's')).toEqual([{ id: 'new' }]);
    after.close();
  });

  it('does nothing when there is no old database', async () => {
    await copyLegacyDatabase('legacy-src', 'legacy-dst');

    const names = (await indexedDB.databases()).map((d) => d.name);
    expect(names).not.toContain('legacy-dst');
    expect(names).not.toContain('legacy-src');
  });
});
