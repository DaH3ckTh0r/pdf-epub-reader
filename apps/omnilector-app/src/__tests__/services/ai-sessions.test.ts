// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { MockLanguageModelV3 } from 'ai/test';
import { sessionUsage, summarizeConversation } from '@/services/ai/sessions';
import type { AIMessage } from '@/services/ai/types';

const msg = (role: 'user' | 'assistant', content: string, usage?: AIMessage['usage']) =>
  ({ id: content, conversationId: 'c', role, content, createdAt: 0, usage }) as AIMessage;

describe('sessionUsage', () => {
  it('adds up the tokens of every reply and keeps the latest context size', () => {
    const usage = sessionUsage([
      msg('user', 'q1'),
      msg('assistant', 'a1', { inputTokens: 1000, outputTokens: 50 }),
      msg('user', 'q2'),
      msg('assistant', 'a2', { inputTokens: 1100, outputTokens: 70 }),
    ]);

    expect(usage).toEqual({ inputTokens: 2100, outputTokens: 120, contextTokens: 1170 });
  });

  it('is zero for messages saved before usage was recorded', () => {
    expect(sessionUsage([msg('user', 'q'), msg('assistant', 'a')])).toEqual({
      inputTokens: 0,
      outputTokens: 0,
      contextTokens: 0,
    });
  });
});

describe('summarizeConversation', () => {
  const model = (reply: string) =>
    new MockLanguageModelV3({
      doGenerate: async () => ({
        content: [{ type: 'text', text: reply }],
        finishReason: { unified: 'stop', raw: 'stop' },
        usage: {
          inputTokens: { total: 10, noCache: 10, cacheRead: 0, cacheWrite: 0 },
          outputTokens: { total: 5, text: 5, reasoning: 0 },
        },
        warnings: [],
      }),
    });

  it('summarizes the transcript, folding in the previous summary', async () => {
    const m = model('  They talked about Alice.  ');

    const summary = await summarizeConversation(
      m,
      [msg('user', 'Who is Alice?'), msg('assistant', 'The heroine.')],
      'Earlier: the user opened chapter 1.',
    );

    expect(summary).toBe('They talked about Alice.');
    const prompt = JSON.stringify(m.doGenerateCalls[0]!.prompt);
    expect(prompt).toContain('Who is Alice?');
    expect(prompt).toContain('The heroine.');
    expect(prompt).toContain('Earlier: the user opened chapter 1.');
  });
});
