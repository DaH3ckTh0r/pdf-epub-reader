// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AIConversation, AIMessage } from '@/services/ai/types';

const h = vi.hoisted(() => ({
  saveFile: vi.fn(async () => true),
  print: vi.fn(async () => {}),
  getMessages: vi.fn(async (id: string) => [
    { id: `${id}-q`, conversationId: id, role: 'user', content: `Question in ${id}`, createdAt: 0 },
    {
      id: `${id}-a`,
      conversationId: id,
      role: 'assistant',
      content: `Answer in ${id}`,
      createdAt: 0,
    },
  ]),
  book: { hash: 'book1', title: 'Alice in Wonderland', author: 'Lewis Carroll' },
}));

vi.mock('@/hooks/useTranslation', () => ({ useTranslation: () => (key: string) => key }));
vi.mock('@/context/EnvContext', () => ({
  useEnv: () => ({ appService: { saveFile: h.saveFile } }),
}));
vi.mock('@/utils/printDocument', () => ({ printMarkdown: h.print }));
vi.mock('@/services/ai/storage/aiStore', () => ({ aiStore: { getMessages: h.getMessages } }));
vi.mock('@/components/Dialog', () => ({
  __esModule: true,
  default: ({ title, children }: { title?: string; children: React.ReactNode }) => (
    <div role='dialog' aria-label={title}>
      {children}
    </div>
  ),
}));

import { useAIChatStore } from '@/store/aiChatStore';
import { useBookDataStore } from '@/store/bookDataStore';
import { useNotebookDocumentStore } from '@/store/notebookDocumentStore';
import ExportStudyDialog from '@/app/reader/components/notebook/ExportStudyDialog';

const conv = (id: string, title: string, folder?: string): AIConversation => ({
  id,
  bookHash: 'book1',
  title,
  createdAt: 0,
  updatedAt: 0,
  ...(folder ? { folder } : {}),
});

beforeEach(() => {
  useAIChatStore.setState({
    conversations: [
      conv('s1', 'Rabbit hole', 'Chapter 1'),
      conv('s2', 'Tea party', 'Chapter 7/Hatter'),
      conv('s3', 'Croquet'),
      conv('x', 'Other book'),
    ].map((c) => (c.id === 'x' ? { ...c, bookHash: 'book2' } : c)),
    activeConversationId: 's1',
    messages: [
      { id: 'q', conversationId: 's1', role: 'user', content: 'Why the rabbit?', createdAt: 0 },
      { id: 'a', conversationId: 's1', role: 'assistant', content: 'He is late.', createdAt: 0 },
    ] as AIMessage[],
  });
  useBookDataStore.setState({
    booksData: { book1: { book: h.book } } as unknown as ReturnType<
      typeof useBookDataStore.getState
    >['booksData'],
  });
  useNotebookDocumentStore.setState((s) => ({
    ...s,
    sessions: { book1: { content: 'My note about the rabbit.' } } as unknown as typeof s.sessions,
  }));
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const box = (name: string) => screen.getByRole('checkbox', { name }) as HTMLInputElement;
const savedDoc = () => (h.saveFile.mock.calls[0] as unknown as [string, string])[1];

// Exporting builds the study document from the Study Panel's own content
// (no model request); the reader picks which sessions go in.
describe('ExportStudyDialog', () => {
  it("lists this book's sessions by folder, with the open one chosen", () => {
    render(<ExportStudyDialog bookHash='book1' isOpen onClose={() => {}} />);

    expect(box('Rabbit hole').checked).toBe(true);
    expect(box('Tea party').checked).toBe(false);
    expect(box('Croquet').checked).toBe(false);
    expect(screen.getByRole('checkbox', { name: 'Chapter 7' })).toBeTruthy();
    expect(screen.getByRole('checkbox', { name: 'Hatter' })).toBeTruthy();
    expect(screen.queryByText('Other book')).toBeNull();
  });

  it('chooses a whole folder, subfolders included', () => {
    render(<ExportStudyDialog bookHash='book1' isOpen onClose={() => {}} />);

    fireEvent.click(box('Chapter 7'));

    expect(box('Tea party').checked).toBe(true);
    expect(box('Hatter').checked).toBe(true);
  });

  it('saves the chosen sessions and the notes as Markdown', async () => {
    const onClose = vi.fn();
    render(<ExportStudyDialog bookHash='book1' isOpen onClose={onClose} />);

    fireEvent.click(box('Croquet'));
    fireEvent.click(screen.getByRole('button', { name: 'Markdown' }));

    await waitFor(() => expect(h.saveFile).toHaveBeenCalled());
    const doc = savedDoc();
    expect(h.saveFile.mock.calls[0]).toEqual([
      'Alice in Wonderland - Study notes.md',
      doc,
      { mimeType: 'text/markdown' },
    ]);
    expect(doc.indexOf('## Rabbit hole')).toBeLessThan(doc.indexOf('## Croquet'));
    expect(doc).toContain('**Q:** Why the rabbit?');
    expect(doc).toContain('He is late.');
    expect(doc).toContain('**Q:** Question in s3');
    expect(doc).not.toContain('Tea party');
    expect(doc).toContain('My note about the rabbit.');
    expect(h.getMessages).toHaveBeenCalledWith('s3');
    expect(onClose).toHaveBeenCalled();
  });

  it('leaves the notes out when unticked', async () => {
    render(<ExportStudyDialog bookHash='book1' isOpen onClose={() => {}} />);

    fireEvent.click(box('Include notes'));
    fireEvent.click(screen.getByRole('button', { name: 'Markdown' }));

    await waitFor(() => expect(h.saveFile).toHaveBeenCalled());
    expect(savedDoc()).not.toContain('My note about the rabbit.');
  });

  it('prints the document for PDF', async () => {
    render(<ExportStudyDialog bookHash='book1' isOpen onClose={() => {}} />);

    fireEvent.click(screen.getByRole('button', { name: 'PDF' }));

    await waitFor(() => expect(h.print).toHaveBeenCalled());
    const [doc, title] = h.print.mock.calls[0] as unknown as [string, string];
    expect(title).toBe('Alice in Wonderland - Study notes');
    expect(doc).toContain('## Rabbit hole');
  });

  it('has nothing to export with no session chosen', () => {
    render(<ExportStudyDialog bookHash='book1' isOpen onClose={() => {}} />);

    fireEvent.click(box('Rabbit hole'));

    expect(screen.getByRole('button', { name: 'Markdown' })).toHaveProperty('disabled', true);
    expect(screen.getByRole('button', { name: 'PDF' })).toHaveProperty('disabled', true);
  });
});
