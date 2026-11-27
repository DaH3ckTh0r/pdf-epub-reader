import type { Book } from '@/types/book';
import type { AIConversation, AIMessage } from './types';

/** A bibliography entry for the book: Author (Year). *Title*. Publisher. ISBN …. */
export const bookReference = (book: Book): string => {
  const year = book.metadata?.published?.match(/\d{4}/)?.[0];
  const author = book.author?.trim();
  const head = author ? `${author}${year ? ` (${year})` : ''}. ` : year ? `(${year}). ` : '';
  const publisher = book.metadata?.publisher?.trim();
  const isbn = book.metadata?.isbn?.trim();
  return `${head}*${book.title}*.${publisher ? ` ${publisher}.` : ''}${isbn ? ` ISBN ${isbn}.` : ''}`;
};

export interface StudySession {
  conversation: AIConversation;
  messages: AIMessage[];
}

/**
 * The study document: the Study Panel's own content, without asking the
 * model. The chosen sessions as written (questions, answers, diagrams), the
 * reader's notes when given, and the book under References.
 */
export const buildStudyDocument = (input: {
  book: Book;
  sessions: StudySession[];
  notes?: string;
}): string => {
  const reference = bookReference(input.book);
  const parts = [`# ${input.book.title}`, reference];
  for (const { conversation, messages } of input.sessions) {
    parts.push(`## ${conversation.title}`);
    if (conversation.folder) parts.push(`*${conversation.folder.split('/').join(' / ')}*`);
    for (const m of messages) {
      parts.push(m.role === 'user' ? `**Q:** ${m.content.trim()}` : m.content.trim());
    }
  }
  if (input.notes?.trim()) parts.push(`## Notes\n\n${input.notes.trim()}`);
  parts.push(`## References\n\n- ${reference}`);
  return `${parts.join('\n\n')}\n`;
};
