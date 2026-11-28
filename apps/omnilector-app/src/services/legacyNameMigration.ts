// One-time moves for data stored under the app's former name, Readest, so a
// rename to Omnilector doesn't make it look lost.

const LEGACY = /readest/i;

const renamed = (name: string) =>
  name.replace(/readest/gi, (m) =>
    m === m.toUpperCase()
      ? 'OMNILECTOR'
      : m[0] === m[0]!.toUpperCase()
        ? 'Omnilector'
        : 'omnilector',
  );

/** Move every localStorage key named after Readest to its Omnilector name. */
export const migrateLegacyStorageKeys = (storage: Storage) => {
  const keys = Array.from({ length: storage.length }, (_, i) => storage.key(i)).filter(
    (k): k is string => !!k && LEGACY.test(k),
  );
  for (const key of keys) {
    const next = renamed(key);
    const value = storage.getItem(key);
    if (value !== null && storage.getItem(next) === null) storage.setItem(next, value);
    storage.removeItem(key);
  }
};

const request = <T>(req: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });

const openDB = (name: string, version?: number, upgrade?: (db: IDBDatabase) => void) =>
  new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open(name, version);
    if (upgrade) req.onupgradeneeded = () => upgrade(req.result);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });

/**
 * Copy the IndexedDB database `from` into `to` (same version, stores, indexes
 * and records) when `from` exists and `to` doesn't. The old database is kept.
 */
export const copyLegacyDatabase = async (from: string, to: string) => {
  if (typeof indexedDB === 'undefined' || !indexedDB.databases) return;
  const names = (await indexedDB.databases()).map((d) => d.name);
  if (!names.includes(from) || names.includes(to)) return;

  const src = await openDB(from);
  try {
    const storeNames = [...src.objectStoreNames];
    const schema = storeNames.map((name) => {
      const store = src.transaction(name).objectStore(name);
      return {
        name,
        keyPath: store.keyPath,
        autoIncrement: store.autoIncrement,
        indexes: [...store.indexNames].map((i) => {
          const index = store.index(i);
          return {
            name: i,
            keyPath: index.keyPath,
            unique: index.unique,
            multiEntry: index.multiEntry,
          };
        }),
      };
    });
    const dst = await openDB(to, src.version, (db) => {
      for (const s of schema) {
        const store = db.createObjectStore(s.name, {
          keyPath: s.keyPath ?? undefined,
          autoIncrement: s.autoIncrement,
        });
        for (const i of s.indexes) {
          store.createIndex(i.name, i.keyPath, { unique: i.unique, multiEntry: i.multiEntry });
        }
      }
    });
    try {
      for (const s of schema) {
        const source = src.transaction(s.name).objectStore(s.name);
        const [keys, values] = await Promise.all([
          request(source.getAllKeys()),
          request(source.getAll()),
        ]);
        const tx = dst.transaction(s.name, 'readwrite');
        const store = tx.objectStore(s.name);
        values.forEach((value, i) =>
          s.keyPath === null ? store.put(value, keys[i]) : store.put(value),
        );
        await new Promise<void>((resolve, reject) => {
          tx.oncomplete = () => resolve();
          tx.onerror = () => reject(tx.error);
        });
      }
    } finally {
      dst.close();
    }
  } finally {
    src.close();
  }
};
