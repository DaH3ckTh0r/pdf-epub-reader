import { generateText, type LanguageModel } from 'ai';
import type { AIMessage } from './types';

export interface SessionUsage {
  inputTokens: number;
  outputTokens: number;
  /** What the latest reply put in the model's context: its input plus output. */
  contextTokens: number;
}

export const sessionUsage = (messages: AIMessage[]): SessionUsage => {
  let inputTokens = 0;
  let outputTokens = 0;
  let contextTokens = 0;
  for (const { usage } of messages) {
    if (!usage) continue;
    inputTokens += usage.inputTokens;
    outputTokens += usage.outputTokens;
    contextTokens = usage.inputTokens + usage.outputTokens;
  }
  return { inputTokens, outputTokens, contextTokens };
};

const SUMMARY_INSTRUCTIONS = `You compact a conversation between a reader and their reading assistant about a book.
Write a concise summary the assistant can use instead of the transcript to continue the conversation.
Keep: the questions the reader asked, the answers and facts given (characters, places, chapters, quotes),
the reader's stated preferences, and anything left open. Drop pleasantries. Write in the reader's language.
Reply with the summary only.`;

// Summarize a session so its earlier turns can be replaced by the summary.
export const summarizeConversation = async (
  model: LanguageModel,
  messages: AIMessage[],
  previousSummary?: string,
): Promise<string> => {
  const transcript = messages
    .map((m) => `${m.role === 'user' ? 'Reader' : 'Assistant'}: ${m.content}`)
    .join('\n\n');
  const prompt = previousSummary
    ? `Summary of the conversation before this transcript:\n${previousSummary}\n\nTranscript:\n${transcript}`
    : `Transcript:\n${transcript}`;
  const { text } = await generateText({ model, system: SUMMARY_INSTRUCTIONS, prompt });
  return text.trim();
};
