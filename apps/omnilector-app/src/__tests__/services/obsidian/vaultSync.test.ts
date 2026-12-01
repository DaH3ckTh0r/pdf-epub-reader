// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import {
  saveDocumentToVault,
  syncBookToVault,
  toVaultHighlights,
} from '@/services/obsidian/vaultSync';
import type { VaultHighlight } from '@/services/obsidian/vaultNote';
import type { Book, BookNote } from '@/types/book';
import type { AppService } from '@/types/system';

const FOLDER = '/vault/Omnilector';
const book = { hash: 'h1', title: 'Dune', author: 'Frank Herbert' } as Book;

const highlight = (id: string, patch: Partial<VaultHighlight> = {}): VaultHighlight => ({
  id,
  text: `${id} text`,
  note: '',
  color: 'yellow',
  chapter: null,
  url: `https://example.com/${id}`,
  createdAt: 0,
  deleted: false,
  ...patch,
});

const memoryAppService = () => {
  const files = new Map<string, string>();
  const key = (path: string, base: string) => `${base}:${path}`;
  return {
    exists: async (path: string, base: string) => files.has(key(path, base)),
    readFile: async (path: string, base: string) => {
      const text = files.get(key(path, base));
      if (text === undefined) throw new Error(`missing ${path}`);
      return text;
    },
    writeFile: async (path: string, base: string, text: string) => {
      files.set(key(path, base), text);
    },
    readDirectory: async () => [],
    createDir: async () => {},
    copyFile: async () => {},
  } as unknown as AppService;
};

describe('syncBookToVault', () => {
  it('reports how many highlights it changed in the vault', async () => {
    const appService = memoryAppService();

    expect(
      await syncBookToVault(appService, FOLDER, book, undefined, [
        highlight('a1'),
        highlight('a2'),
      ]),
    ).toBe(2);
    expect(
      await syncBookToVault(appService, FOLDER, book, undefined, [
        highlight('a1'),
        highlight('a2'),
      ]),
    ).toBe(0);
  });

  // Notes exported before the rename carry `readest_book_id`; they are found
  // and updated, not duplicated by a new note.
  it('finds a note exported under the former name by its readest_book_id', async () => {
    const appService = memoryAppService();
    const existing = '---\nreadest_book_id: h1\ntitle: Dune\n---\n\nMy own notes.\n';
    await appService.writeFile(`${FOLDER}/My Dune.md`, 'None', existing);
    (appService as unknown as { readDirectory: () => Promise<{ path: string }[]> }).readDirectory =
      async () => [{ path: 'My Dune.md' }];

    await syncBookToVault(appService, FOLDER, book, undefined, [highlight('a1')]);

    expect(await appService.exists(`${FOLDER}/Dune.md`, 'None')).toBe(false);
    const updated = (await appService.readFile(`${FOLDER}/My Dune.md`, 'None', 'text')) as string;
    expect(updated).toContain('My own notes.');
    expect(updated).toContain('a1 text');
  });

  it('reports nothing for a book with no highlights', async () => {
    expect(await syncBookToVault(memoryAppService(), FOLDER, book, undefined, [])).toBe(0);
  });
});

describe('toVaultHighlights', () => {
  it('carries when each highlight was made', () => {
    const createdAt = new Date(2026, 10, 4, 9, 15).getTime();
    const note = {
      id: 'n1',
      type: 'annotation',
      cfi: 'epubcfi(/6/4!/4/2,/1:0,/1:5)',
      text: 'quoted',
      note: '',
      createdAt,
      updatedAt: createdAt,
    } as BookNote;
    expect(toVaultHighlights('h1', [note], () => null)[0]!.createdAt).toBe(createdAt);
  });
});

describe('saveDocumentToVault', () => {
  it('writes the document as a new note and never replaces one already there', async () => {
    const appService = memoryAppService();

    expect(await saveDocumentToVault(appService, FOLDER, 'Dune - Study notes', '# one')).toBe(
      'Dune - Study notes.md',
    );
    expect(await saveDocumentToVault(appService, FOLDER, 'Dune - Study notes', '# two')).toBe(
      'Dune - Study notes 2.md',
    );
    expect(await appService.readFile(`${FOLDER}/Dune - Study notes.md`, 'None', 'text')).toBe(
      '# one',
    );
    expect(await appService.readFile(`${FOLDER}/Dune - Study notes 2.md`, 'None', 'text')).toBe(
      '# two',
    );
  });
});
