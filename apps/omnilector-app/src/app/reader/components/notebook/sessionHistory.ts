import type { ThreadHistoryAdapter, ThreadMessage } from '@assistant-ui/react';
import { useAIChatStore } from '@/store/aiChatStore';
import type { AIMessage, AITokenUsage } from '@/services/ai/types';

// Stored messages as the runtime's message repository: a linear chain.
export const convertToExportedMessages = (
  aiMessages: AIMessage[],
): { message: ThreadMessage; parentId: string | null }[] =>
  aiMessages.map((msg, idx) => {
    const base = {
      id: msg.id,
      content: [{ type: 'text' as const, text: msg.content }],
      createdAt: new Date(msg.createdAt),
      metadata: { custom: {} },
    };
    const message =
      msg.role === 'user'
        ? { ...base, role: 'user' as const, attachments: [] as const }
        : {
            ...base,
            role: 'assistant' as const,
            status: { type: 'complete' as const, reason: 'stop' as const },
          };
    return {
      message: message as unknown as ThreadMessage,
      parentId: idx > 0 ? (aiMessages[idx - 1]?.id ?? null) : null,
    };
  });

const messageText = (msg: ThreadMessage) =>
  msg.content
    .filter((part): part is { type: 'text'; text: string } => part.type === 'text')
    .map((part) => part.text)
    .join('\n');

// A message that discusses quoted book text ("Discuss with AI") opens with a
// Markdown blockquote; name the session after the question that follows it.
const sessionTitle = (content: string) =>
  content
    .split('\n')
    .filter((line) => !line.startsWith('>'))
    .join(' ')
    .trim() || content;

/**
 * Loads the active session into the AI tab's thread and saves what is said in
 * it. A chat started with no session becomes one, named after its first
 * question. Saves run one at a time: the runtime does not wait for the user
 * message to be saved before the reply is, and the reply must land in the
 * session that message created.
 */
export const createSessionHistoryAdapter = (getBookHash: () => string): ThreadHistoryAdapter => {
  let queue: Promise<void> = Promise.resolve();

  const save = async (msg: ThreadMessage) => {
    if (msg.role === 'system') return;
    const content = messageText(msg);
    if (!content) return;
    const store = useAIChatStore.getState();
    const conversationId =
      store.activeConversationId ??
      (await store.createConversation(getBookHash(), sessionTitle(content), { keepThread: true }));
    const usage = msg.metadata?.custom?.['usage'] as AITokenUsage | undefined;
    await useAIChatStore.getState().addMessage({
      conversationId,
      role: msg.role,
      content,
      ...(usage ? { usage } : {}),
    });
  };

  return {
    async load() {
      return { messages: convertToExportedMessages(useAIChatStore.getState().messages) };
    },
    append(item) {
      queue = queue.then(() => save(item.message)).catch(() => {});
      return queue;
    },
  };
};
