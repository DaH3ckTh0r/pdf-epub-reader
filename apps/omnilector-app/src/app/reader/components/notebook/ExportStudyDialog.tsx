import React, { useMemo, useState } from 'react';

import Dialog from '@/components/Dialog';
import { useEnv } from '@/context/EnvContext';
import { useTranslation } from '@/hooks/useTranslation';
import { useAIChatStore } from '@/store/aiChatStore';
import { useBookDataStore } from '@/store/bookDataStore';
import { useNotebookDocumentStore } from '@/store/notebookDocumentStore';
import { useSettingsStore } from '@/store/settingsStore';
import { saveDocumentToVault } from '@/services/obsidian/vaultSync';
import { aiStore } from '@/services/ai/storage/aiStore';
import { buildStudyDocument } from '@/services/ai/sessionDocument';
import { folderTree, type FolderNode } from '@/services/ai/sessionFolders';
import { printMarkdown } from '@/utils/printDocument';
import { makeSafeFilename } from '@/utils/misc';
import { eventDispatcher } from '@/utils/event';

// Every session in a folder and its subfolders, in the order the dialog shows
// them (folders first), which is the order they appear in the document.
const sessionsIn = (node: FolderNode): string[] => [
  ...node.folders.flatMap(sessionsIn),
  ...node.sessions.map((s) => s.id),
];

/**
 * Exports a study document built from the Study Panel's own content: the
 * sessions the reader picks (by folder or one by one) and, if wanted, the
 * book's Notes. Nothing is sent to the model.
 */
const ExportStudyDialog: React.FC<{ bookHash: string; isOpen: boolean; onClose: () => void }> = ({
  bookHash,
  isOpen,
  onClose,
}) => {
  const _ = useTranslation();
  const { appService } = useEnv();
  const { conversations, activeConversationId, messages } = useAIChatStore();
  const notes = useNotebookDocumentStore((s) => s.sessions[bookHash]?.content ?? '');
  const obsidian = useSettingsStore((s) => s.settings.obsidian);
  const vaultFolder = obsidian?.enabled && obsidian.folder ? obsidian.folder : '';
  const tree = useMemo(
    () => folderTree(conversations.filter((c) => c.bookHash === bookHash)),
    [conversations, bookHash],
  );
  const [chosen, setChosen] = useState<Set<string>>(
    () => new Set(activeConversationId ? [activeConversationId] : []),
  );
  const [includeNotes, setIncludeNotes] = useState(true);
  const [busy, setBusy] = useState(false);

  const toggle = (ids: string[], on: boolean) =>
    setChosen((prev) => {
      const next = new Set(prev);
      for (const id of ids) {
        if (on) next.add(id);
        else next.delete(id);
      }
      return next;
    });

  const handleExport = async (format: 'md' | 'pdf' | 'obsidian') => {
    const book = useBookDataStore.getState().getBookData(bookHash)?.book;
    if (!book) return;
    setBusy(true);
    try {
      const picked = sessionsIn(tree).filter((id) => chosen.has(id));
      const sessions = await Promise.all(
        picked.map(async (id) => ({
          conversation: conversations.find((c) => c.id === id)!,
          messages: id === activeConversationId ? messages : await aiStore.getMessages(id),
        })),
      );
      const doc = buildStudyDocument({
        book,
        sessions,
        ...(includeNotes && notes.trim() ? { notes } : {}),
      });
      const title = makeSafeFilename(`${book.title} - ${_('Study notes')}`);
      if (format === 'md') {
        await appService?.saveFile(`${title}.md`, doc, { mimeType: 'text/markdown' });
      } else if (format === 'obsidian') {
        if (!appService) return;
        const file = await saveDocumentToVault(appService, vaultFolder, title, doc);
        eventDispatcher.dispatch('toast', {
          message: _('Saved to Obsidian as {{file}}', { file }),
          type: 'info',
        });
      } else {
        await printMarkdown(doc, title);
      }
      onClose();
    } catch (e) {
      eventDispatcher.dispatch('toast', {
        message: `${_('Could not export the study document')}: ${(e as Error).message}`,
        type: 'error',
      });
    } finally {
      setBusy(false);
    }
  };

  const renderFolder = (node: FolderNode, depth: number): React.ReactNode => (
    <ul className={depth ? 'ms-4' : ''}>
      {node.folders.map((folder) => {
        const ids = sessionsIn(folder);
        const all = ids.every((id) => chosen.has(id));
        return (
          <li key={folder.path}>
            <label className='flex items-center gap-2 py-1 text-sm font-medium'>
              <input
                type='checkbox'
                className='checkbox checkbox-sm'
                checked={all}
                onChange={() => toggle(ids, !all)}
              />
              {folder.name}
            </label>
            {renderFolder(folder, depth + 1)}
          </li>
        );
      })}
      {node.sessions.map((s) => (
        <li key={s.id}>
          <label className='flex items-center gap-2 py-1 text-sm'>
            <input
              type='checkbox'
              className='checkbox checkbox-sm'
              checked={chosen.has(s.id)}
              onChange={() => toggle([s.id], !chosen.has(s.id))}
            />
            {s.title}
          </label>
        </li>
      ))}
    </ul>
  );

  return (
    <Dialog isOpen={isOpen} title={_('Export study document')} onClose={onClose}>
      <div className='flex flex-col gap-3'>
        <p className='text-base-content/70 text-sm'>
          {_('Choose the sessions to include. The document is made from them as they are.')}
        </p>
        <div className='max-h-80 overflow-y-auto'>{renderFolder(tree, 0)}</div>
        {notes.trim() && (
          <label className='flex items-center gap-2 text-sm'>
            <input
              type='checkbox'
              className='checkbox checkbox-sm'
              checked={includeNotes}
              onChange={() => setIncludeNotes((v) => !v)}
            />
            {_('Include notes')}
          </label>
        )}
        <div className='flex justify-end gap-2'>
          <button type='button' className='btn btn-ghost btn-sm eink-bordered' onClick={onClose}>
            {_('Cancel')}
          </button>
          {(['md', 'pdf', ...(vaultFolder ? (['obsidian'] as const) : [])] as const).map(
            (format) => (
              <button
                key={format}
                type='button'
                className='btn btn-contrast btn-sm'
                disabled={busy || chosen.size === 0}
                onClick={() => void handleExport(format)}
              >
                {format === 'md' ? _('Markdown') : format === 'pdf' ? _('PDF') : 'Obsidian'}
              </button>
            ),
          )}
        </div>
      </div>
    </Dialog>
  );
};

export default ExportStudyDialog;
