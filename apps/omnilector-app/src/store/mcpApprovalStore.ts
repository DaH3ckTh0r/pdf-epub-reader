import { create } from 'zustand';
import type { McpApprovalRequest } from '@/services/ai/mcp/mcpTools';

interface PendingApproval extends McpApprovalRequest {
  id: number;
  answer: (allowed: boolean) => void;
}

interface McpApprovalState {
  pending: PendingApproval[];
  /** Waits for the reader to allow or deny an MCP tool call. */
  request: (request: McpApprovalRequest, signal?: AbortSignal) => Promise<boolean>;
}

let nextId = 1;

export const useMcpApprovalStore = create<McpApprovalState>((set) => ({
  pending: [],
  request: (request, signal) =>
    new Promise<boolean>((resolve) => {
      const id = nextId++;
      const answer = (allowed: boolean) => {
        set((s) => ({ pending: s.pending.filter((p) => p.id !== id) }));
        resolve(allowed);
      };
      // Stopping the answer declines whatever is still waiting.
      if (signal?.aborted) return answer(false);
      signal?.addEventListener('abort', () => answer(false), { once: true });
      set((s) => ({ pending: [...s.pending, { ...request, id, answer }] }));
    }),
}));
