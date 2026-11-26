// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ calls: [] as string[] }));

vi.mock('lunr', () => ({ default: vi.fn() }));
vi.mock('@/services/legacyNameMigration', () => ({
  copyLegacyDatabase: vi.fn(async (from: string, to: string) => {
    h.calls.push(`copy ${from} -> ${to}`);
  }),
}));

// A fake IndexedDB whose open() succeeds with an empty database.
vi.stubGlobal('indexedDB', {
  open: (name: string) => {
    h.calls.push(`open ${name}`);
    const req: Record<string, unknown> = {};
    queueMicrotask(() => {
      req['result'] = {
        objectStoreNames: { contains: () => true },
        transaction: () => ({
          objectStore: () => ({ index: () => ({ getAll: () => ({}) }), get: () => ({}) }),
        }),
      };
      (req['onsuccess'] as () => void)?.();
    });
    return req;
  },
});

import { aiStore } from '@/services/ai/storage/aiStore';

// The AI sessions and book indexes were stored in "readest-ai" before the app
// was renamed; they are copied into "omnilector-ai" before it is first opened,
// so the store doesn't create an empty database that the copy would then skip.
describe('aiStore legacy database', () => {
  it('copies readest-ai into omnilector-ai before opening it', async () => {
    void aiStore.getMeta('book').catch(() => {});

    await vi.waitFor(() => expect(h.calls.length).toBeGreaterThanOrEqual(2));
    expect(h.calls.slice(0, 2)).toEqual(['copy readest-ai -> omnilector-ai', 'open omnilector-ai']);
  });
});
