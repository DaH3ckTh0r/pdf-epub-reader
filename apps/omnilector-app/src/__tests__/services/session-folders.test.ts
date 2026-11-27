// @vitest-environment node
import { describe, expect, it } from 'vitest';
import {
  allFolders,
  folderTree,
  normalizeFolder,
  renameFolderPath,
} from '@/services/ai/sessionFolders';
import type { AIConversation } from '@/services/ai/types';

const conv = (id: string, folder?: string): AIConversation => ({
  id,
  bookHash: 'b',
  title: id,
  createdAt: 0,
  updatedAt: 0,
  ...(folder ? { folder } : {}),
});

// Sessions are grouped by a folder path ("Characters/Elizabeth"); a path
// creates its subfolders, and a folder exists while something is in it.
describe('session folders', () => {
  it('normalizes a typed path', () => {
    expect(normalizeFolder(' Characters / /Elizabeth/ ')).toBe('Characters/Elizabeth');
    expect(normalizeFolder('  ')).toBe('');
  });

  it('builds the folder tree with sessions at each level', () => {
    const tree = folderTree([
      conv('loose'),
      conv('e1', 'Characters/Elizabeth'),
      conv('c1', 'Characters'),
      conv('t1', 'Themes'),
    ]);

    expect(tree.sessions.map((s) => s.id)).toEqual(['loose']);
    expect(tree.folders.map((f) => f.path)).toEqual(['Characters', 'Themes']);
    const characters = tree.folders[0]!;
    expect(characters.sessions.map((s) => s.id)).toEqual(['c1']);
    expect(characters.folders.map((f) => [f.name, f.path])).toEqual([
      ['Elizabeth', 'Characters/Elizabeth'],
    ]);
    expect(characters.folders[0]!.sessions.map((s) => s.id)).toEqual(['e1']);
  });

  it('lists every folder, parents included', () => {
    expect(allFolders([conv('a', 'Characters/Elizabeth'), conv('b', 'Themes')])).toEqual([
      'Characters',
      'Characters/Elizabeth',
      'Themes',
    ]);
  });

  it('renames a folder and everything under it', () => {
    expect(renameFolderPath('Characters/Elizabeth', 'Characters', 'People')).toBe(
      'People/Elizabeth',
    );
    expect(renameFolderPath('Characters', 'Characters', 'People')).toBe('People');
    expect(renameFolderPath('Characters2', 'Characters', 'People')).toBe('Characters2');
    expect(renameFolderPath('A/B/C', 'A/B', 'A')).toBe('A/C');
  });
});
