'use client';

import clsx from 'clsx';
import dayjs from 'dayjs';
import React, { useEffect, useState, useCallback } from 'react';
import {
  LuMessageSquare,
  LuTrash2,
  LuPencil,
  LuCheck,
  LuX,
  LuPlus,
  LuFolder,
  LuFolderInput,
  LuChevronRight,
} from 'react-icons/lu';

import { useTranslation } from '@/hooks/useTranslation';
import { useBookData } from '@/store/bookDataStore';
import { useAIChatStore } from '@/store/aiChatStore';
import { useNotebookStore } from '@/store/notebookStore';
import { allFolders, folderTree, type FolderNode } from '@/services/ai/sessionFolders';
import type { AIConversation } from '@/services/ai/types';
import { useEnv } from '@/context/EnvContext';

interface ChatHistoryViewProps {
  bookKey: string;
}

// What is being edited inline: a session's title, a session's folder, or a
// folder's name.
type Editing =
  | { kind: 'title'; id: string }
  | { kind: 'move'; id: string }
  | { kind: 'folder'; path: string }
  | null;

const actionButton = 'btn btn-ghost btn-xs';

const ChatHistoryView: React.FC<ChatHistoryViewProps> = ({ bookKey }) => {
  const _ = useTranslation();
  const { appService } = useEnv();
  const {
    conversations,
    isLoadingHistory,
    loadConversations,
    setActiveConversation,
    deleteConversation,
    renameConversation,
    createConversation,
    moveConversation,
    renameFolder,
    deleteFolder,
  } = useAIChatStore();
  const { setNotebookVisible, setNotebookActiveTab } = useNotebookStore();

  const [editing, setEditing] = useState<Editing>(null);
  const [draft, setDraft] = useState('');
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());

  const bookData = useBookData(bookKey);
  const bookHash = bookKey.split('-')[0] || '';
  const bookTitle = bookData?.book?.title || 'Unknown';
  const bookSessions = conversations.filter((c) => c.bookHash === bookHash);
  const folders = allFolders(bookSessions);

  // Load conversations for this book
  useEffect(() => {
    if (bookHash) {
      loadConversations(bookHash);
    }
  }, [bookHash, loadConversations]);

  const handleSelectConversation = useCallback(
    async (conversation: AIConversation) => {
      await setActiveConversation(conversation.id);
      setNotebookVisible(true);
      setNotebookActiveTab('ai');
    },
    [setActiveConversation, setNotebookVisible, setNotebookActiveTab],
  );

  const handleNewConversation = useCallback(async () => {
    await createConversation(bookHash, `Chat about ${bookTitle}`);
    setNotebookVisible(true);
    setNotebookActiveTab('ai');
  }, [bookHash, bookTitle, createConversation, setNotebookVisible, setNotebookActiveTab]);

  const startEditing = (next: NonNullable<Editing>, value: string) => {
    setEditing(next);
    setDraft(value);
  };
  const stopEditing = () => {
    setEditing(null);
    setDraft('');
  };

  const saveEditing = async () => {
    if (editing?.kind === 'title' && draft.trim())
      await renameConversation(editing.id, draft.trim());
    if (editing?.kind === 'move') await moveConversation(editing.id, draft);
    if (editing?.kind === 'folder' && draft.trim()) {
      const parent = editing.path.slice(0, Math.max(0, editing.path.lastIndexOf('/')));
      await renameFolder(editing.path, parent ? `${parent}/${draft.trim()}` : draft.trim());
    }
    stopEditing();
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter') void saveEditing();
    else if (e.key === 'Escape') stopEditing();
  };

  const handleDeleteConversation = async (id: string) => {
    if (!appService) return;
    if (await appService.ask(_('Delete this conversation?'))) await deleteConversation(id);
  };

  const handleDeleteFolder = async (path: string) => {
    if (!appService) return;
    if (await appService.ask(_('Delete this folder? Its sessions move up one level.'))) {
      await deleteFolder(path);
    }
  };

  const toggleFolder = (path: string) =>
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });

  const editor = (label: string, role: 'textbox' | 'combobox') => (
    <div
      className='flex items-center gap-1'
      role='presentation'
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => e.stopPropagation()}
    >
      <input
        type='text'
        aria-label={label}
        {...(role === 'combobox' ? { list: `folders-${bookHash}`, role: 'combobox' } : {})}
        placeholder={role === 'combobox' ? _('Folder/Subfolder (empty: top level)') : undefined}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={handleKeyDown}
        className='input input-xs bg-base-100 text-base-content w-full'
        // eslint-disable-next-line jsx-a11y/no-autofocus
        autoFocus
      />
      <button
        onClick={() => void saveEditing()}
        className={clsx(actionButton, 'text-success')}
        aria-label={_('Save')}
      >
        <LuCheck size={14} />
      </button>
      <button
        onClick={stopEditing}
        className={clsx(actionButton, 'text-error')}
        aria-label={_('Cancel')}
      >
        <LuX size={14} />
      </button>
    </div>
  );

  const renderSession = (conversation: AIConversation, depth: number) => {
    const isEditing = editing && 'id' in editing && editing.id === conversation.id;
    return (
      <li
        key={conversation.id}
        className='group hover:bg-base-300/50 flex cursor-pointer items-start gap-2 py-2.5 pe-3 transition-colors duration-150'
        style={{ paddingInlineStart: `${0.75 + depth}rem` }}
      >
        <div
          className='flex min-w-0 flex-1 items-start gap-2'
          tabIndex={0}
          role='button'
          onClick={() => !isEditing && handleSelectConversation(conversation)}
          onKeyDown={(e) => {
            if (!isEditing && (e.key === 'Enter' || e.key === ' ')) {
              e.preventDefault();
              handleSelectConversation(conversation);
            }
          }}
        >
          <div className='min-w-0 flex-1'>
            {editing?.kind === 'title' && editing.id === conversation.id ? (
              editor(_('Title'), 'textbox')
            ) : (
              <>
                <p className='text-base-content line-clamp-1 text-sm font-medium'>
                  {conversation.title}
                </p>
                {editing?.kind === 'move' && editing.id === conversation.id ? (
                  editor(_('Folder'), 'combobox')
                ) : (
                  <p className='text-base-content/50 text-xs'>
                    {dayjs(conversation.updatedAt).format('MMM D, YYYY h:mm A')}
                  </p>
                )}
              </>
            )}
          </div>
        </div>
        {!isEditing && (
          <div className='flex shrink-0 gap-0.5 opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100'>
            <button
              onClick={() =>
                startEditing({ kind: 'move', id: conversation.id }, conversation.folder ?? '')
              }
              className={actionButton}
              aria-label={_('Move to folder')}
              title={_('Move to folder')}
            >
              <LuFolderInput size={12} />
            </button>
            <button
              onClick={() =>
                startEditing({ kind: 'title', id: conversation.id }, conversation.title)
              }
              className={actionButton}
              aria-label={_('Rename')}
            >
              <LuPencil size={12} />
            </button>
            <button
              onClick={() => void handleDeleteConversation(conversation.id)}
              className={clsx(actionButton, 'text-error')}
              aria-label={_('Delete')}
            >
              <LuTrash2 size={12} />
            </button>
          </div>
        )}
      </li>
    );
  };

  const renderFolder = (node: FolderNode, depth: number): React.ReactNode => {
    const open = !collapsed.has(node.path);
    return (
      <li key={node.path} role='treeitem' aria-label={node.name} aria-expanded={open}>
        <div
          className='group hover:bg-base-300/50 flex items-center gap-1 py-1.5 pe-3'
          style={{ paddingInlineStart: `${0.5 + depth}rem` }}
        >
          {editing?.kind === 'folder' && editing.path === node.path ? (
            <div className='flex-1'>{editor(_('Folder name'), 'textbox')}</div>
          ) : (
            <>
              <button
                type='button'
                className='flex min-w-0 flex-1 items-center gap-1.5 text-start text-sm font-semibold'
                aria-label={node.name}
                onClick={() => toggleFolder(node.path)}
              >
                <LuChevronRight
                  size={14}
                  className={clsx(
                    'shrink-0 transition-transform rtl:-scale-x-100',
                    open && 'rotate-90 rtl:rotate-90',
                  )}
                />
                <LuFolder size={14} className='shrink-0' />
                <span className='truncate'>{node.name}</span>
              </button>
              <div className='flex shrink-0 gap-0.5 opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100'>
                <button
                  onClick={() => startEditing({ kind: 'folder', path: node.path }, node.name)}
                  className={actionButton}
                  aria-label={_('Rename folder')}
                >
                  <LuPencil size={12} />
                </button>
                <button
                  onClick={() => void handleDeleteFolder(node.path)}
                  className={clsx(actionButton, 'text-error')}
                  aria-label={_('Delete folder')}
                >
                  <LuTrash2 size={12} />
                </button>
              </div>
            </>
          )}
        </div>
        {open && (
          <ul role='group'>
            {node.folders.map((f) => renderFolder(f, depth + 1))}
            {node.sessions.map((s) => renderSession(s, depth + 1))}
          </ul>
        )}
      </li>
    );
  };

  if (isLoadingHistory) {
    return (
      <div className='flex h-full items-center justify-center p-4'>
        <div className='border-primary size-5 animate-spin rounded-full border-2 border-t-transparent' />
      </div>
    );
  }

  const tree = folderTree(bookSessions);

  return (
    <div className='relative flex h-full flex-col'>
      <datalist id={`folders-${bookHash}`}>
        {folders.map((f) => (
          <option key={f} value={f} />
        ))}
      </datalist>
      {/* Conversation list */}
      <div className='flex-1 overflow-y-auto'>
        {bookSessions.length === 0 ? (
          <div className='flex h-full flex-col items-center justify-center gap-3 p-4 text-center'>
            <div className='bg-base-300/50 rounded-full p-3'>
              <LuMessageSquare className='text-base-content/50 size-6' />
            </div>
            <div>
              <p className='text-base-content/70 text-sm'>{_('No conversations yet')}</p>
              <p className='text-base-content/50 text-xs'>
                {_('Start a new chat to ask questions about this book')}
              </p>
            </div>
          </div>
        ) : (
          <ul role='tree' aria-label={_('Sessions')} className='divide-base-300/30 divide-y pb-16'>
            {tree.folders.map((f) => renderFolder(f, 0))}
            {tree.sessions.map((s) => renderSession(s, 0))}
          </ul>
        )}
      </div>

      {/* Floating New Chat button at bottom right.
          Use safe-area-inset-bottom so it doesn't get hidden behind the
          Android gesture pill / iOS home indicator on mobile.
          Use btn-primary colors to guarantee a visible contrast across
          both light and dark themes (previously bg-base-300 / text-base-content
          could collapse to a near-invisible solid black pill on some themes). */}
      <div
        className='pointer-events-none absolute right-4'
        style={{
          bottom: 'calc(env(safe-area-inset-bottom, 0px) + 1rem)',
        }}
      >
        <button
          onClick={handleNewConversation}
          className={clsx(
            'pointer-events-auto flex items-center gap-2 rounded-full px-4 py-2',
            'bg-primary text-primary-content',
            'hover:bg-primary/90',
            'border-primary/20 border',
            'shadow-md',
            'transition-all duration-200 ease-out',
            'active:scale-[0.97]',
          )}
          aria-label={_('New Chat')}
        >
          <LuPlus size={16} />
          <span className='text-sm font-medium'>{_('New Chat')}</span>
        </button>
      </div>
    </div>
  );
};

export default ChatHistoryView;
