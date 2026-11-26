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
    deleteConversation: vi.fn(async () => {}),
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
});
