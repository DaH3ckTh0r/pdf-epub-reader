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
});
