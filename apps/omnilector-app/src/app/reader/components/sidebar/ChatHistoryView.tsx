'use client';

import clsx from 'clsx';
import dayjs from 'dayjs';
import React, { useEffect, useRef, useState, useCallback } from 'react';
import { createPortal } from 'react-dom';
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
  // The session being dragged, and the folder it is over ('' = top level).
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [dropTarget, setDropTarget] = useState<string | null>(null);
  // Where the dragged session's ghost is drawn (the pointer).
  const [ghostAt, setGhostAt] = useState<{ x: number; y: number } | null>(null);
  const pressRef = useRef<{ id: string; x: number; y: number; dragging: boolean } | null>(null);
  // The click that ends a drag must not open the session.
  const suppressClickRef = useRef(false);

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
        {...(role === 'combobox' ? { role: 'combobox', 'aria-autocomplete': 'list' as const } : {})}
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

  // The folders matching what is typed, under the Move to folder field; a
  // click moves the session there. (The browser's own datalist popup didn't
  // take clicks in the app.)
  const folderSuggestions = (id: string) => {
    const typed = draft.trim().toLowerCase();
    const matches = folders.filter((f) => f.toLowerCase().includes(typed));
    if (matches.length === 0) return null;
    return (
      <ul
        role='listbox'
        aria-label={_('Folders')}
        className='bg-base-100 eink-bordered mt-1 max-h-40 overflow-y-auto rounded-md py-1 shadow-sm'
      >
        {matches.map((f) => (
          <li
            key={f}
            role='option'
            aria-selected={false}
            tabIndex={0}
            className='hover:bg-base-300/60 flex cursor-pointer items-center gap-1.5 px-2 py-1 text-xs'
            onMouseDown={(e) => e.preventDefault()}
            onClick={(e) => {
              e.stopPropagation();
              void moveTo(id, f);
            }}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                void moveTo(id, f);
              }
            }}
          >
            <LuFolder size={12} className='shrink-0' />
            {f.split('/').join(' / ')}
          </li>
        ))}
      </ul>
    );
  };

  const moveTo = async (id: string, folder: string) => {
    await moveConversation(id, folder);
    stopEditing();
  };

  // Drag a session onto a folder (or the top level) to move it there. Made of
  // pointer events: native HTML5 drag and drop is cancelled as soon as it
  // starts in the Linux (CEF) app. A drop target is any element marked with
  // data-drop-folder; touch keeps scrolling the list (use Move to folder).
  const dropProps = (folder: string) => ({ 'data-drop-folder': folder });

  const startDrag = (e: React.PointerEvent, id: string) => {
    if (e.button !== 0 || e.pointerType === 'touch') return;
    if ((e.target as HTMLElement).closest('button, input, [role=option]')) return;
    pressRef.current = { id, x: e.clientX, y: e.clientY, dragging: false };
    const targetOf = (ev: PointerEvent) => {
      const el = (ev.target as HTMLElement | null)?.closest?.('[data-drop-folder]');
      return el ? el.getAttribute('data-drop-folder') : null;
    };
    const onMove = (ev: PointerEvent) => {
      const press = pressRef.current;
      if (!press) return;
      if (!press.dragging) {
        if (Math.hypot(ev.clientX - press.x, ev.clientY - press.y) < 6) return;
        press.dragging = true;
        setDraggingId(press.id);
      }
      setDropTarget(targetOf(ev));
      setGhostAt({ x: ev.clientX, y: ev.clientY });
    };
    const onUp = (ev: PointerEvent) => {
      document.removeEventListener('pointermove', onMove);
      document.removeEventListener('pointerup', onUp);
      const press = pressRef.current;
      pressRef.current = null;
      if (press?.dragging) {
        suppressClickRef.current = true;
        setTimeout(() => (suppressClickRef.current = false), 0);
        const target = targetOf(ev);
        if (target !== null) void moveConversation(press.id, target);
      }
      setDraggingId(null);
      setDropTarget(null);
      setGhostAt(null);
    };
    document.addEventListener('pointermove', onMove);
    document.addEventListener('pointerup', onUp);
  };

  const renderSession = (conversation: AIConversation, depth: number) => {
    const isEditing = editing && 'id' in editing && editing.id === conversation.id;
    return (
      <li
        key={conversation.id}
        className={clsx(
          'group hover:bg-base-300/50 flex cursor-pointer select-none items-start gap-2 py-2.5 pe-3 transition-colors duration-150',
          draggingId === conversation.id && 'opacity-50',
        )}
        style={{ paddingInlineStart: `${0.75 + depth}rem` }}
        title={isEditing ? undefined : _('Drag onto a folder to move it')}
        onPointerDown={(e) => !isEditing && startDrag(e, conversation.id)}
      >
        <div
          className='flex min-w-0 flex-1 items-start gap-2'
          tabIndex={0}
          role='button'
          onClick={() =>
            !isEditing && !suppressClickRef.current && handleSelectConversation(conversation)
          }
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
                  <>
                    {editor(_('Folder'), 'combobox')}
                    {folderSuggestions(conversation.id)}
                  </>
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
          className={clsx(
            'group hover:bg-base-300/50 flex items-center gap-1 py-1.5 pe-3',
            dropTarget === node.path && 'bg-primary/15 outline-primary outline outline-1',
          )}
          style={{ paddingInlineStart: `${0.5 + depth}rem` }}
          {...dropProps(node.path)}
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
  const dragged = draggingId ? bookSessions.find((c) => c.id === draggingId) : undefined;
  // A ghost of the dragged session follows the pointer, with where it would
  // go. On document.body so the list's scrolling can't clip it; it ignores
  // the pointer so the folder under it is still found.
  const ghost =
    dragged && ghostAt
      ? createPortal(
          <div
            data-testid='drag-ghost'
            aria-hidden='true'
            className='bg-base-100 text-base-content eink-bordered border-base-content/10 fixed z-[100] max-w-60 rounded-md border px-2.5 py-1.5 text-sm opacity-90 shadow-lg'
            style={{
              left: `${ghostAt.x}px`,
              top: `${ghostAt.y}px`,
              transform: 'translate(12px, 8px)',
              pointerEvents: 'none',
            }}
          >
            <div className='flex items-center gap-1.5'>
              <LuMessageSquare size={13} className='shrink-0' />
              <span className='truncate font-medium'>{dragged.title}</span>
            </div>
            {dropTarget !== null && (
              <div className='text-base-content/60 mt-0.5 flex items-center gap-1 text-xs'>
                <LuFolderInput size={11} className='shrink-0' />
                <span className='truncate'>
                  {dropTarget ? dropTarget.split('/').join(' / ') : _('Top level')}
                </span>
              </div>
            )}
          </div>,
          document.body,
        )
      : null;

  return (
    <div className='relative flex h-full flex-col'>
      {ghost}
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
            {draggingId && (
              <li
                role='none'
                className={clsx(
                  'text-base-content/70 m-2 rounded-md border border-dashed px-3 py-2 text-center text-xs',
                  dropTarget === '' ? 'border-primary bg-primary/15' : 'border-base-content/30',
                )}
                {...dropProps('')}
              >
                {_('Top level')}
              </li>
            )}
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
