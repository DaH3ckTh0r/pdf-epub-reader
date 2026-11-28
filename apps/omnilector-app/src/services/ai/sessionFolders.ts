import type { AIConversation } from './types';

// Sessions are grouped by a folder path ("Characters/Elizabeth"). A path
// creates its subfolders; a folder exists while a session is in it.

export interface FolderNode {
  name: string;
  path: string;
  folders: FolderNode[];
  sessions: AIConversation[];
}

/** "  Characters / /Elizabeth/ " -> "Characters/Elizabeth"; blank -> "". */
export const normalizeFolder = (path: string): string =>
  path
    .split('/')
    .map((s) => s.trim())
    .filter(Boolean)
    .join('/');

/** Every folder that holds a session, parents included, sorted. */
export const allFolders = (conversations: AIConversation[]): string[] => {
  const paths = new Set<string>();
  for (const { folder } of conversations) {
    const parts = normalizeFolder(folder ?? '')
      .split('/')
      .filter(Boolean);
    parts.forEach((_, i) => paths.add(parts.slice(0, i + 1).join('/')));
  }
  return [...paths].sort((a, b) => a.localeCompare(b));
};

/** The sessions arranged by folder; the root holds the sessions in no folder. */
export const folderTree = (conversations: AIConversation[]): FolderNode => {
  const root: FolderNode = { name: '', path: '', folders: [], sessions: [] };
  const nodes = new Map<string, FolderNode>([['', root]]);
  for (const path of allFolders(conversations)) {
    const cut = path.lastIndexOf('/');
    const node: FolderNode = { name: path.slice(cut + 1), path, folders: [], sessions: [] };
    nodes.get(cut < 0 ? '' : path.slice(0, cut))!.folders.push(node);
    nodes.set(path, node);
  }
  for (const c of conversations) nodes.get(normalizeFolder(c.folder ?? ''))!.sessions.push(c);
  return root;
};

/** The folder `folder` after renaming `from` (and everything under it) to `to`. */
export const renameFolderPath = (folder: string, from: string, to: string): string => {
  if (folder !== from && !folder.startsWith(`${from}/`)) return folder;
  return normalizeFolder(`${to}/${folder.slice(from.length)}`);
};

export const parentFolder = (path: string): string =>
  path.slice(0, Math.max(0, path.lastIndexOf('/')));
