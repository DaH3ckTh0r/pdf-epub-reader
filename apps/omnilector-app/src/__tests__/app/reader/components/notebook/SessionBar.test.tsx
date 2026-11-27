// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AIConversation, AIMessage } from '@/services/ai/types';
import { DEFAULT_AI_SETTINGS } from '@/services/ai/constants';

const h = vi.hoisted(() => ({
  summarize: vi.fn(async () => 'They met the Cheshire Cat.'),
  model: { __mock: 'model' },
  ask: vi.fn(async () => true),
  saveFile: vi.fn(async () => true),
  book: { hash: 'book1', title: 'Alice in Wonderland', author: 'Lewis Carroll' },
}));

vi.mock('@/hooks/useTranslation', () => ({
  useTranslation:
    () =>
    (key: string, opts: Record<string, string> = {}) =>
      key.replace(/{{(\w+)}}/g, (_m, k: string) => opts[k] ?? ''),
}));
vi.mock('@/store/settingsStore', () => ({
  useSettingsStore: () => ({ settings: { aiSettings: { ...DEFAULT_AI_SETTINGS, enabled: true } } }),
}));
vi.mock('@/services/ai/providers', () => ({ getAIProvider: () => ({ getModel: () => h.model }) }));
vi.mock('@/services/ai/sessions', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/services/ai/sessions')>()),
  summarizeConversation: h.summarize,
}));

vi.mock('@/context/EnvContext', () => ({
  useEnv: () => ({ appService: { ask: h.ask, saveFile: h.saveFile } }),
}));
vi.mock('@/app/reader/components/notebook/ExportStudyDialog', () => ({
  default: ({ isOpen }: { isOpen: boolean }) =>
    isOpen ? <div role='dialog' aria-label='Export study document' /> : null,
}));

import { useAIChatStore } from '@/store/aiChatStore';
import { useBookDataStore } from '@/store/bookDataStore';
import { useNotebookDocumentStore } from '@/store/notebookDocumentStore';
import SessionBar from '@/app/reader/components/notebook/SessionBar';

const conv = (id: string, title: string, extra: Partial<AIConversation> = {}): AIConversation => ({
  id,
  bookHash: 'book1',
  title,
  createdAt: 0,
  updatedAt: 0,
  ...extra,
});
const msg = (id: string, role: 'user' | 'assistant', usage?: AIMessage['usage']): AIMessage => ({
  id,
  conversationId: 'c1',
  role,
  content: id,
  createdAt: 0,
  usage,
});

const setActiveConversation = vi.fn(async () => {});
const loadConversations = vi.fn(async () => {});
const setConversationSummary = vi.fn(async () => {});
const deleteConversation = vi.fn(async () => {});

beforeEach(() => {
  useAIChatStore.setState({
    conversations: [conv('c1', 'Rabbit hole'), conv('c2', 'Tea party')],
    activeConversationId: 'c1',
    messages: [
      msg('q1', 'user'),
      msg('a1', 'assistant', { inputTokens: 1500, outputTokens: 300 }),
      msg('q2', 'user'),
      msg('a2', 'assistant', { inputTokens: 2000, outputTokens: 400 }),
    ],
    setActiveConversation,
    loadConversations,
    setConversationSummary,
    deleteConversation,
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

const sessionSelect = () => screen.getByLabelText('Session') as HTMLSelectElement;

describe('SessionBar', () => {
  it("lists this book's sessions and resumes the one picked", async () => {
    render(<SessionBar bookHash='book1' />);

    expect(loadConversations).toHaveBeenCalledWith('book1');
    expect([...sessionSelect().options].map((o) => o.textContent)).toEqual([
      'New chat',
      'Rabbit hole',
      'Tea party',
    ]);
    expect(sessionSelect().value).toBe('c1');

    fireEvent.change(sessionSelect(), { target: { value: 'c2' } });
    expect(setActiveConversation).toHaveBeenCalledWith('c2');

    fireEvent.change(sessionSelect(), { target: { value: '' } });
    expect(setActiveConversation).toHaveBeenCalledWith(null);
  });

  it("shows the session's token usage", () => {
    render(<SessionBar bookHash='book1' />);

    const usage = screen.getByTestId('session-usage');
    expect(usage.textContent).toBe('4.2K tokens');
    expect(usage.getAttribute('title')).toContain('2.4K');
  });

  it('compacts the session with the chat model', async () => {
    render(<SessionBar bookHash='book1' />);

    fireEvent.click(screen.getByRole('button', { name: 'Compact' }));

    await waitFor(() =>
      expect(setConversationSummary).toHaveBeenCalledWith('c1', 'They met the Cheshire Cat.', 4),
    );
    expect(h.summarize).toHaveBeenCalledWith(
      h.model,
      useAIChatStore.getState().messages,
      undefined,
    );
  });

  it('compacts again from the previous summary and the messages after it', async () => {
    useAIChatStore.setState({
      conversations: [conv('c1', 'Rabbit hole', { summary: 'Old.', summaryMessageCount: 2 })],
    });
    render(<SessionBar bookHash='book1' />);

    fireEvent.click(screen.getByRole('button', { name: 'Compact' }));

    await waitFor(() => expect(setConversationSummary).toHaveBeenCalled());
    const messages = useAIChatStore.getState().messages;
    expect(h.summarize).toHaveBeenCalledWith(h.model, messages.slice(2), 'Old.');
  });

  it('has nothing to compact in a new chat', () => {
    useAIChatStore.setState({ activeConversationId: null, messages: [] });
    render(<SessionBar bookHash='book1' />);

    expect(screen.getByRole('button', { name: 'Compact' })).toHaveProperty('disabled', true);
    expect(screen.queryByTestId('session-usage')).toBeNull();
  });

  it("lists only this book's sessions", () => {
    useAIChatStore.setState({
      conversations: [conv('c1', 'Rabbit hole'), conv('x', 'Other book', { bookHash: 'book2' })],
    });
    render(<SessionBar bookHash='book1' />);

    expect([...sessionSelect().options].map((o) => o.textContent)).toEqual([
      'New chat',
      'Rabbit hole',
    ]);
  });

  it('deletes the session after confirming', async () => {
    render(<SessionBar bookHash='book1' />);

    fireEvent.click(screen.getByRole('button', { name: 'Delete session' }));

    await waitFor(() => expect(deleteConversation).toHaveBeenCalledWith('c1'));
    expect(h.ask).toHaveBeenCalled();
  });

  it('keeps the session when deleting is cancelled', async () => {
    h.ask.mockResolvedValueOnce(false);
    render(<SessionBar bookHash='book1' />);

    fireEvent.click(screen.getByRole('button', { name: 'Delete session' }));

    await waitFor(() => expect(h.ask).toHaveBeenCalled());
    expect(deleteConversation).not.toHaveBeenCalled();
  });

  // Exporting no longer asks the model: it opens the dialog that builds the
  // document from the chosen sessions.
  it('opens the export dialog', () => {
    render(<SessionBar bookHash='book1' />);

    fireEvent.click(screen.getByRole('button', { name: 'Export session' }));

    expect(screen.getByRole('dialog', { name: 'Export study document' })).toBeTruthy();
    expect(h.model).toEqual({ __mock: 'model' });
  });

  it('groups the sessions by folder in the list', () => {
    useAIChatStore.setState({
      conversations: [
        conv('c1', 'Rabbit hole', { folder: 'Chapter 1' }),
        conv('c2', 'Tea party', { folder: 'Chapter 7/Hatter' }),
        conv('c3', 'Croquet'),
      ],
    });
    render(<SessionBar bookHash='book1' />);

    const groups = [...sessionSelect().querySelectorAll('optgroup')].map((g) => [
      g.label,
      [...g.querySelectorAll('option')].map((o) => o.textContent),
    ]);
    expect(groups).toEqual([
      ['Chapter 1', ['Rabbit hole']],
      ['Chapter 7 / Hatter', ['Tea party']],
    ]);
    expect(sessionSelect().querySelector(':scope > option[value="c3"]')?.textContent).toBe(
      'Croquet',
    );
  });

  it('has nothing to delete in a new chat, but can export saved sessions', () => {
    useAIChatStore.setState({ activeConversationId: null, messages: [] });
    render(<SessionBar bookHash='book1' />);

    expect(screen.getByRole('button', { name: 'Delete session' })).toHaveProperty('disabled', true);
    expect(screen.getByRole('button', { name: 'Export session' })).toHaveProperty(
      'disabled',
      false,
    );
  });

  it('has nothing to export without sessions', () => {
    useAIChatStore.setState({ conversations: [], activeConversationId: null, messages: [] });
    render(<SessionBar bookHash='book1' />);

    expect(screen.getByRole('button', { name: 'Export session' })).toHaveProperty('disabled', true);
  });
});
