import { create } from 'zustand';
import { AIConversation, AIMessage } from '@/services/ai/types';
import { aiStore } from '@/services/ai/storage/aiStore';

interface AIChatState {
  activeConversationId: string | null;
  conversations: AIConversation[];
  messages: AIMessage[];
  isLoadingHistory: boolean;
  currentBookHash: string | null;
  /** Changes when the AI tab must show another session (remounts its thread). */
  threadKey: number;

  loadConversations: (bookHash: string) => Promise<void>;
  setActiveConversation: (id: string | null) => Promise<void>;
  /** `keepThread`: the session is saved from the chat on screen, so keep showing it. */
  createConversation: (
    bookHash: string,
    title: string,
    options?: { keepThread?: boolean },
  ) => Promise<string>;
  addMessage: (message: Omit<AIMessage, 'id' | 'createdAt'>) => Promise<void>;
  deleteConversation: (id: string) => Promise<void>;
  renameConversation: (id: string, title: string) => Promise<void>;
  setConversationSummary: (id: string, summary: string, messageCount: number) => Promise<void>;
  clearActiveConversation: () => void;
}

function generateId(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

export const useAIChatStore = create<AIChatState>((set, get) => ({
  activeConversationId: null,
  conversations: [],
  messages: [],
  isLoadingHistory: false,
  currentBookHash: null,
  threadKey: 0,

  loadConversations: async (bookHash: string) => {
    if (get().currentBookHash === bookHash && get().conversations.length > 0) {
      return;
    }
    set({ isLoadingHistory: true });
    try {
      const conversations = await aiStore.getConversations(bookHash);
      // Sessions belong to their book: another book starts with no session
      // open, so its chat isn't saved into the previous book's session.
      set((s) =>
        s.currentBookHash === bookHash
          ? { conversations, isLoadingHistory: false }
          : {
              conversations,
              currentBookHash: bookHash,
              isLoadingHistory: false,
              activeConversationId: null,
              messages: [],
              threadKey: s.threadKey + 1,
            },
      );
    } catch {
      set({ isLoadingHistory: false });
    }
  },

  setActiveConversation: async (id: string | null) => {
    if (id === null) {
      set((s) => ({ activeConversationId: null, messages: [], threadKey: s.threadKey + 1 }));
      return;
    }
    set({ isLoadingHistory: true });
    try {
      const messages = await aiStore.getMessages(id);
      set((s) => ({
        activeConversationId: id,
        messages,
        isLoadingHistory: false,
        threadKey: s.threadKey + 1,
      }));
    } catch {
      set((s) => ({
        activeConversationId: id,
        messages: [],
        isLoadingHistory: false,
        threadKey: s.threadKey + 1,
      }));
    }
  },

  createConversation: async (bookHash, title, options) => {
    const id = generateId();
    const now = Date.now();
    const conversation: AIConversation = {
      id,
      bookHash,
      title: title.slice(0, 50) || 'New conversation',
      createdAt: now,
      updatedAt: now,
    };
    await aiStore.saveConversation(conversation);
    const conversations = await aiStore.getConversations(bookHash);
    set((s) => ({
      conversations,
      activeConversationId: id,
      messages: [],
      currentBookHash: bookHash,
      threadKey: options?.keepThread ? s.threadKey : s.threadKey + 1,
    }));
    return id;
  },

  addMessage: async (message: Omit<AIMessage, 'id' | 'createdAt'>) => {
    const id = generateId();
    const fullMessage: AIMessage = {
      ...message,
      id,
      createdAt: Date.now(),
    };
    await aiStore.saveMessage(fullMessage);

    // update conversation updatedAt
    const { activeConversationId, currentBookHash } = get();
    if (activeConversationId && currentBookHash) {
      const conversations = get().conversations;
      const conv = conversations.find((c) => c.id === activeConversationId);
      if (conv) {
        conv.updatedAt = Date.now();
        await aiStore.saveConversation(conv);
      }
    }

    set((state) => ({
      messages: [...state.messages, fullMessage],
    }));
  },

  deleteConversation: async (id: string) => {
    const { currentBookHash, activeConversationId } = get();
    await aiStore.deleteConversation(id);

    if (currentBookHash) {
      const conversations = await aiStore.getConversations(currentBookHash);
      set((s) => ({
        conversations,
        // The thread on screen showed the deleted session: start a new chat.
        ...(activeConversationId === id
          ? { activeConversationId: null, messages: [], threadKey: s.threadKey + 1 }
          : {}),
      }));
    }
  },

  renameConversation: async (id: string, title: string) => {
    const { currentBookHash } = get();
    await aiStore.updateConversationTitle(id, title);

    if (currentBookHash) {
      const conversations = await aiStore.getConversations(currentBookHash);
      set({ conversations });
    }
  },

  setConversationSummary: async (id, summary, messageCount) => {
    const conv = get().conversations.find((c) => c.id === id);
    if (!conv) return;
    const updated = { ...conv, summary, summaryMessageCount: messageCount };
    await aiStore.saveConversation(updated);
    set((s) => ({ conversations: s.conversations.map((c) => (c.id === id ? updated : c)) }));
  },

  clearActiveConversation: () => {
    set({ activeConversationId: null, messages: [] });
  },
}));
