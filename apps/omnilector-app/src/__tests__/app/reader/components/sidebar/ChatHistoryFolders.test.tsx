// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AIConversation } from '@/services/ai/types';

const h = vi.hoisted(() => ({ ask: vi.fn(async () => true) }));

vi.mock('@/hooks/useTranslation', () => ({ useTranslation: () => (key: string) => key }));
vi.mock('@/context/EnvContext', () => ({ useEnv: () => ({ appService: { ask: h.ask } }) }));
vi.mock('@/store/bookDataStore', () => ({
  useBookData: () => ({ book: { title: 'Alice' } }),
}));

import { useAIChatStore } from '@/store/aiChatStore';
import ChatHistoryView from '@/app/reader/components/sidebar/ChatHistoryView';

const conv = (id: string, title: string, folder?: string): AIConversation => ({
  id,
  bookHash: 'book1',
  title,
  createdAt: 0,
  updatedAt: 0,
  ...(folder ? { folder } : {}),
});

const moveConversation = vi.fn(async () => {});
const renameFolder = vi.fn(async () => {});
const deleteFolder = vi.fn(async () => {});

beforeEach(() => {
  useAIChatStore.setState({
    conversations: [
      conv('s1', 'Rabbit hole', 'Chapter 1'),
      conv('s2', 'Tea party', 'Chapter 7/Hatter'),
      conv('s3', 'Croquet'),
    ],
    isLoadingHistory: false,
    loadConversations: vi.fn(async () => {}),
    moveConversation,
    renameFolder,
    deleteFolder,
  });
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const folder = (name: string) => screen.getByRole('treeitem', { name });

// Sessions are grouped in folders and subfolders in the chat history.
describe('Chat history folders', () => {
  it('shows folders, subfolders and the sessions in them', () => {
    render(<ChatHistoryView bookKey='book1-x' />);

    expect(within(folder('Chapter 7')).getByRole('treeitem', { name: 'Hatter' })).toBeTruthy();
    expect(within(folder('Hatter')).getByText('Tea party')).toBeTruthy();
    expect(within(folder('Chapter 1')).getByText('Rabbit hole')).toBeTruthy();
    expect(screen.getByText('Croquet')).toBeTruthy();
  });

  it('moves a session into a new folder path', async () => {
    render(<ChatHistoryView bookKey='book1-x' />);

    fireEvent.click(screen.getAllByRole('button', { name: 'Move to folder' })[2]!);
    const input = screen.getByRole('combobox', { name: 'Folder' });
    fireEvent.change(input, { target: { value: 'Themes/Madness' } });
    fireEvent.keyDown(input, { key: 'Enter' });

    await waitFor(() => expect(moveConversation).toHaveBeenCalledWith('s3', 'Themes/Madness'));
  });

  it('moves a session back to the top level with an empty folder', async () => {
    render(<ChatHistoryView bookKey='book1-x' />);

    fireEvent.click(screen.getAllByRole('button', { name: 'Move to folder' })[0]!);
    const input = screen.getByRole('combobox', { name: 'Folder' }) as HTMLInputElement;
    expect(input.value).toBe('Chapter 1');
    fireEvent.change(input, { target: { value: '' } });
    fireEvent.keyDown(input, { key: 'Enter' });

    await waitFor(() => expect(moveConversation).toHaveBeenCalledWith('s1', ''));
  });

  it('renames a folder', async () => {
    render(<ChatHistoryView bookKey='book1-x' />);

    fireEvent.click(
      within(folder('Chapter 7')).getAllByRole('button', { name: 'Rename folder' })[0]!,
    );
    const input = screen.getByRole('textbox', { name: 'Folder name' });
    fireEvent.change(input, { target: { value: 'Ch. 7' } });
    fireEvent.keyDown(input, { key: 'Enter' });

    await waitFor(() => expect(renameFolder).toHaveBeenCalledWith('Chapter 7', 'Ch. 7'));
  });

  it('deletes a folder after confirming', async () => {
    render(<ChatHistoryView bookKey='book1-x' />);

    fireEvent.click(
      within(folder('Chapter 7')).getAllByRole('button', { name: 'Delete folder' })[0]!,
    );

    await waitFor(() => expect(deleteFolder).toHaveBeenCalledWith('Chapter 7'));
    expect(h.ask).toHaveBeenCalled();
  });

  it('collapses a folder', () => {
    render(<ChatHistoryView bookKey='book1-x' />);

    fireEvent.click(within(folder('Chapter 1')).getAllByRole('button', { name: 'Chapter 1' })[0]!);

    expect(screen.queryByText('Rabbit hole')).toBeNull();
    expect(folder('Chapter 1').getAttribute('aria-expanded')).toBe('false');
  });

  // The browser's own suggestion popup (datalist) didn't take clicks here;
  // the folder suggestions are the app's own list.
  it('moves a session by clicking a suggested folder', async () => {
    render(<ChatHistoryView bookKey='book1-x' />);

    fireEvent.click(screen.getAllByRole('button', { name: 'Move to folder' })[2]!);
    const options = () =>
      within(screen.getByRole('listbox', { name: 'Folders' }))
        .getAllByRole('option')
        .map((o) => o.textContent);
    expect(options()).toEqual(['Chapter 1', 'Chapter 7', 'Chapter 7 / Hatter']);

    fireEvent.change(screen.getByRole('combobox', { name: 'Folder' }), {
      target: { value: 'hat' },
    });
    expect(options()).toEqual(['Chapter 7 / Hatter']);

    fireEvent.click(screen.getByRole('option', { name: 'Chapter 7 / Hatter' }));

    await waitFor(() => expect(moveConversation).toHaveBeenCalledWith('s3', 'Chapter 7/Hatter'));
  });

  const sessionRow = (title: string) => screen.getByText(title).closest('li')!;
  // A drag with the mouse: press on a session, move onto a target, release.
  // (Native HTML5 drag and drop is cancelled at once in the Linux CEF app,
  // so the drag is made of pointer events.)
  const dragTo = (from: HTMLElement, to: HTMLElement) => {
    const at = { pointerId: 1, button: 0, pointerType: 'mouse' };
    fireEvent.pointerDown(from, { ...at, clientX: 10, clientY: 10 });
    fireEvent.pointerMove(from, { ...at, clientX: 30, clientY: 40 });
    fireEvent.pointerMove(to, { ...at, clientX: 40, clientY: 90 });
    fireEvent.pointerUp(to, { ...at, clientX: 40, clientY: 90 });
  };

  it('drags a session onto a folder', async () => {
    render(<ChatHistoryView bookKey='book1-x' />);

    dragTo(
      sessionRow('Croquet'),
      within(folder('Chapter 1')).getByRole('button', { name: 'Chapter 1' }),
    );

    await waitFor(() => expect(moveConversation).toHaveBeenCalledWith('s3', 'Chapter 1'));
  });

  it('drags a session out of its folders to the top level', async () => {
    render(<ChatHistoryView bookKey='book1-x' />);
    const at = { pointerId: 1, button: 0, pointerType: 'mouse' };

    fireEvent.pointerDown(sessionRow('Tea party'), { ...at, clientX: 10, clientY: 10 });
    fireEvent.pointerMove(sessionRow('Tea party'), { ...at, clientX: 30, clientY: 40 });
    const top = screen.getByText('Top level');
    fireEvent.pointerMove(top, { ...at, clientX: 40, clientY: 5 });
    fireEvent.pointerUp(top, { ...at, clientX: 40, clientY: 5 });

    await waitFor(() => expect(moveConversation).toHaveBeenCalledWith('s2', ''));
  });

  it('a click without moving still opens the session, not a drag', () => {
    render(<ChatHistoryView bookKey='book1-x' />);
    const at = { pointerId: 1, button: 0, pointerType: 'mouse', clientX: 10, clientY: 10 };

    fireEvent.pointerDown(sessionRow('Croquet'), at);
    fireEvent.pointerUp(sessionRow('Croquet'), at);

    expect(moveConversation).not.toHaveBeenCalled();
    expect(screen.queryByText('Top level')).toBeNull();
  });

  // While dragging, a ghost of the session follows the pointer to the folder.
  it('shows a ghost of the session that follows the pointer while dragging', () => {
    render(<ChatHistoryView bookKey='book1-x' />);
    const at = { pointerId: 1, button: 0, pointerType: 'mouse' };
    const row = sessionRow('Croquet');

    fireEvent.pointerDown(row, { ...at, clientX: 10, clientY: 10 });
    expect(screen.queryByTestId('drag-ghost')).toBeNull();
    fireEvent.pointerMove(row, { ...at, clientX: 30, clientY: 40 });

    const ghost = screen.getByTestId('drag-ghost');
    expect(ghost.textContent).toContain('Croquet');
    expect(ghost.style.pointerEvents).toBe('none');
    const target = within(folder('Chapter 1')).getByRole('button', { name: 'Chapter 1' });
    fireEvent.pointerMove(target, { ...at, clientX: 55, clientY: 120 });
    expect([ghost.style.left, ghost.style.top]).toEqual(['55px', '120px']);

    fireEvent.pointerUp(target, { ...at, clientX: 55, clientY: 120 });
    expect(screen.queryByTestId('drag-ghost')).toBeNull();
  });
});
