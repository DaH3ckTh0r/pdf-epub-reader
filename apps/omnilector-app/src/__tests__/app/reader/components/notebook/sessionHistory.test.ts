// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ThreadMessage } from '@assistant-ui/react';
import type { AIConversation, AIMessage } from '@/services/ai/types';

const h = vi.hoisted(() => ({
  conversations: [] as AIConversation[],
  messages: [] as AIMessage[],
}));

vi.mock('@/services/ai/storage/aiStore', () => ({
  aiStore: {
    getConversations: vi.fn(async () => [...h.conversations]),
    getMessages: vi.fn(async (id: string) => h.messages.filter((m) => m.conversationId === id)),
    saveConversation: vi.fn(async (conv: AIConversation) => {
      // Slow write: a second message must still wait for the session to exist.
      await new Promise((r) => setTimeout(r, 5));
      h.conversations = [...h.conversations.filter((c) => c.id !== conv.id), conv];
    }),
    saveMessage: vi.fn(async (msg: AIMessage) => {
      h.messages.push(msg);
    }),
  },
}));

import { useAIChatStore } from '@/store/aiChatStore';
import { createSessionHistoryAdapter } from '@/app/reader/components/notebook/sessionHistory';

const item = (role: 'user' | 'assistant', text: string, custom: Record<string, unknown> = {}) => ({
  parentId: null,
  message: {
    id: text,
    role,
    content: [{ type: 'text', text }],
    metadata: { custom },
  } as unknown as ThreadMessage,
});

beforeEach(() => {
  h.conversations = [];
  h.messages = [];
  useAIChatStore.setState({
    activeConversationId: null,
    conversations: [],
    messages: [],
    currentBookHash: null,
    threadKey: 0,
  });
});

// Chats typed straight into the AI tab used to vanish: nothing saved them
// unless a session had been created from the sidebar first.
describe('session history adapter', () => {
  it('saves a new chat as a session named after its first question', async () => {
    const history = createSessionHistoryAdapter(() => 'book1');

    // The runtime does not await the user message before the reply's append.
    void history.append(item('user', 'Who is the White Rabbit?'));
    await history.append(
      item('assistant', 'A nervous rabbit.', { usage: { inputTokens: 40, outputTokens: 6 } }),
    );

    expect(h.conversations).toHaveLength(1);
    expect(h.conversations[0]!.title).toBe('Who is the White Rabbit?');
    expect(h.conversations[0]!.bookHash).toBe('book1');
    expect(h.messages.map((m) => [m.conversationId, m.role, m.content, m.usage])).toEqual([
      [h.conversations[0]!.id, 'user', 'Who is the White Rabbit?', undefined],
      [
        h.conversations[0]!.id,
        'assistant',
        'A nervous rabbit.',
        { inputTokens: 40, outputTokens: 6 },
      ],
    ]);
    expect(useAIChatStore.getState().threadKey).toBe(0);
  });

  it('names a session started from quoted book text after the question, not the quote markup', async () => {
    const adapter = createSessionHistoryAdapter(() => 'book-1');

    await adapter.append(
      item(
        'user',
        '> It was the best of times,\n> it was the worst of times.\n\nWhy the contrast?',
      ),
    );

    expect(h.conversations[0]!.title).toBe('Why the contrast?');
    // the saved message keeps the quote
    expect(h.messages[0]!.content).toContain('> It was the best of times,');
  });

  it('adds to the session being resumed and loads its messages', async () => {
    h.conversations = [{ id: 'c1', bookHash: 'book1', title: 'Old', createdAt: 0, updatedAt: 0 }];
    h.messages = [
      { id: 'm1', conversationId: 'c1', role: 'user', content: 'Hi', createdAt: 1 },
      { id: 'm2', conversationId: 'c1', role: 'assistant', content: 'Hello', createdAt: 2 },
    ];
    await useAIChatStore.getState().setActiveConversation('c1');
    const history = createSessionHistoryAdapter(() => 'book1');

    const loaded = await history.load();
    expect(loaded.messages.map((m) => [m.message.role, m.parentId])).toEqual([
      ['user', null],
      ['assistant', 'm1'],
    ]);

    await history.append(item('user', 'Again'));
    expect(h.conversations).toHaveLength(1);
    expect(h.messages.at(-1)).toMatchObject({ conversationId: 'c1', content: 'Again' });
  });
});
