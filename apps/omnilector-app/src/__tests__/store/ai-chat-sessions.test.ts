// @vitest-environment node
import { beforeEach, describe, expect, test, vi } from 'vitest';
import type { AIConversation, AIMessage } from '@/services/ai/types';

const h = vi.hoisted(() => ({
  conversations: [] as AIConversation[],
  messages: [] as AIMessage[],
}));

vi.mock('@/services/ai/storage/aiStore', () => ({
  aiStore: {
    getConversations: vi.fn(async (bookHash: string) =>
      h.conversations.filter((c) => c.bookHash === bookHash),
    ),
    getMessages: vi.fn(async (id: string) => h.messages.filter((m) => m.conversationId === id)),
    saveConversation: vi.fn(async (conv: AIConversation) => {
      h.conversations = [...h.conversations.filter((c) => c.id !== conv.id), { ...conv }];
    }),
    saveMessage: vi.fn(async (msg: AIMessage) => {
      h.messages.push(msg);
    }),
    deleteConversation: vi.fn(async (id: string) => {
      h.conversations = h.conversations.filter((c) => c.id !== id);
      h.messages = h.messages.filter((m) => m.conversationId !== id);
    }),
    updateConversationTitle: vi.fn(async () => {}),
  },
}));

import { useAIChatStore } from '@/store/aiChatStore';

beforeEach(() => {
  h.conversations = [];
  h.messages = [];
  useAIChatStore.setState({
    activeConversationId: null,
    conversations: [],
    messages: [],
    isLoadingHistory: false,
    currentBookHash: null,
    threadKey: 0,
  });
});

// The AI tab remounts its chat thread when `threadKey` changes: resuming a
// session or starting a new one shows that session; the session created when
// the first message of a chat is saved must not wipe the chat on screen.
describe('aiChatStore sessions', () => {
  test('resuming a session or starting a new one swaps the thread', async () => {
    const store = useAIChatStore.getState();
    await store.createConversation('book1', 'First');
    expect(useAIChatStore.getState().threadKey).toBe(1);

    await useAIChatStore.getState().setActiveConversation(null);
    expect(useAIChatStore.getState().threadKey).toBe(2);

    const id = h.conversations[0]!.id;
    await useAIChatStore.getState().setActiveConversation(id);
    expect(useAIChatStore.getState().threadKey).toBe(3);
  });

  test('the session saved from a chat in progress keeps the thread on screen', async () => {
    const id = await useAIChatStore
      .getState()
      .createConversation('book1', 'What is chapter 2 about?', { keepThread: true });

    const state = useAIChatStore.getState();
    expect(state.threadKey).toBe(0);
    expect(state.activeConversationId).toBe(id);
    expect(state.conversations.map((c) => c.title)).toEqual(['What is chapter 2 about?']);
  });

  test('saves token usage with an assistant message', async () => {
    const id = await useAIChatStore.getState().createConversation('book1', 'Q');
    await useAIChatStore.getState().addMessage({
      conversationId: id,
      role: 'assistant',
      content: 'A',
      usage: { inputTokens: 1200, outputTokens: 80 },
    });

    expect(h.messages[0]!.usage).toEqual({ inputTokens: 1200, outputTokens: 80 });
  });

  test('stores a compaction summary on the session', async () => {
    const id = await useAIChatStore.getState().createConversation('book1', 'Q');

    await useAIChatStore.getState().setConversationSummary(id, 'They discussed chapter 1.', 4);

    const saved = h.conversations.find((c) => c.id === id)!;
    expect(saved.summary).toBe('They discussed chapter 1.');
    expect(saved.summaryMessageCount).toBe(4);
    expect(useAIChatStore.getState().conversations[0]!.summary).toBe('They discussed chapter 1.');
  });

  test('deleting the session on screen clears the thread', async () => {
    const id = await useAIChatStore.getState().createConversation('book1', 'Q');
    const key = useAIChatStore.getState().threadKey;

    await useAIChatStore.getState().deleteConversation(id);

    const state = useAIChatStore.getState();
    expect(state.conversations).toEqual([]);
    expect(state.activeConversationId).toBeNull();
    expect(state.threadKey).toBe(key + 1);
  });

  // Sessions belong to a book: opening another book must not keep adding to
  // the previous book's session.
  test("loading another book's sessions drops the previous book's session", async () => {
    await useAIChatStore.getState().createConversation('book1', 'About book 1');
    h.conversations.push({
      id: 'b2',
      bookHash: 'book2',
      title: 'About book 2',
      createdAt: 0,
      updatedAt: 0,
    });
    const key = useAIChatStore.getState().threadKey;

    await useAIChatStore.getState().loadConversations('book2');

    const state = useAIChatStore.getState();
    expect(state.activeConversationId).toBeNull();
    expect(state.messages).toEqual([]);
    expect(state.conversations.map((c) => c.title)).toEqual(['About book 2']);
    expect(state.threadKey).toBe(key + 1);
  });

  // Folders: a session moves into a folder path; renaming or deleting a
  // folder updates every session under it (deleting removes that level).
  describe('folders', () => {
    const seed = () => {
      h.conversations = [
        { id: 's1', bookHash: 'book1', title: 'One', createdAt: 0, updatedAt: 0 },
        { id: 's2', bookHash: 'book1', title: 'Two', createdAt: 0, updatedAt: 0, folder: 'A/B' },
        {
          id: 's3',
          bookHash: 'book1',
          title: 'Three',
          createdAt: 0,
          updatedAt: 0,
          folder: 'A/B/C',
        },
        { id: 'x', bookHash: 'book2', title: 'Other', createdAt: 0, updatedAt: 0, folder: 'A/B' },
      ];
      useAIChatStore.setState({
        currentBookHash: 'book1',
        conversations: h.conversations.filter((c) => c.bookHash === 'book1'),
      });
    };
    const folderOf = (id: string) => h.conversations.find((c) => c.id === id)!.folder;

    test('moves a session into a folder, or back to the top', async () => {
      seed();
      await useAIChatStore.getState().moveConversation('s1', ' Characters / Elizabeth ');
      expect(folderOf('s1')).toBe('Characters/Elizabeth');

      await useAIChatStore.getState().moveConversation('s1', '');
      expect(folderOf('s1')).toBeUndefined();
      expect(
        useAIChatStore.getState().conversations.find((c) => c.id === 's1')!.folder,
      ).toBeUndefined();
    });

    test('renames a folder and its subfolders in this book only', async () => {
      seed();
      await useAIChatStore.getState().renameFolder('A', 'Z');

      expect(folderOf('s2')).toBe('Z/B');
      expect(folderOf('s3')).toBe('Z/B/C');
      expect(folderOf('x')).toBe('A/B');
    });

    test('deleting a folder moves its sessions up a level', async () => {
      seed();
      await useAIChatStore.getState().deleteFolder('A/B');

      expect(folderOf('s2')).toBe('A');
      expect(folderOf('s3')).toBe('A/C');
      expect(h.conversations).toHaveLength(4);
    });
  });
});
