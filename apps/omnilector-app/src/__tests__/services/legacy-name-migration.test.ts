// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from 'vitest';
import { migrateLegacyStorageKeys } from '@/services/legacyNameMigration';

// Settings kept in localStorage under the app's old name ("readest…") would
// read as unset after the rename to Omnilector; they move to the new keys.
describe('migrateLegacyStorageKeys', () => {
  beforeEach(() => localStorage.clear());

  it('moves every readest key to its omnilector name', () => {
    localStorage.setItem('readest_rsvp_wpm_book1', '320');
    localStorage.setItem('readest:lastImportFolder', '/books');
    localStorage.setItem('readest-tts-background-announced', '1');
    localStorage.setItem('readest.bookshelf.published.v1:abc', '{"a":1}');
    localStorage.setItem('theme', 'dark');

    migrateLegacyStorageKeys(localStorage);

    expect(localStorage.getItem('omnilector_rsvp_wpm_book1')).toBe('320');
    expect(localStorage.getItem('omnilector:lastImportFolder')).toBe('/books');
    expect(localStorage.getItem('omnilector-tts-background-announced')).toBe('1');
    expect(localStorage.getItem('omnilector.bookshelf.published.v1:abc')).toBe('{"a":1}');
    expect(localStorage.getItem('theme')).toBe('dark');
    expect(Object.keys(localStorage).filter((k) => /readest/i.test(k))).toEqual([]);
  });

  it('keeps a value already saved under the new name', () => {
    localStorage.setItem('readest_rsvp_fontsize', '18');
    localStorage.setItem('omnilector_rsvp_fontsize', '24');

    migrateLegacyStorageKeys(localStorage);

    expect(localStorage.getItem('omnilector_rsvp_fontsize')).toBe('24');
    expect(localStorage.getItem('readest_rsvp_fontsize')).toBeNull();
  });
});
