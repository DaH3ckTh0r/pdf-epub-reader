import { generateText, type LanguageModel } from 'ai';
import type { Book } from '@/types/book';
import type { AIMessage } from './types';

const publishedYear = (book: Book) => book.metadata?.published?.match(/\d{4}/)?.[0];

/** The in-text citation for quotes: (Surname, Year), or the title when there is no author. */
export const bookCitation = (book: Book): string => {
  const firstAuthor = book.author?.split(/,|;|&| and /)[0]?.trim();
  const name = firstAuthor ? firstAuthor.split(/\s+/).pop() : book.title;
  return `(${name}, ${publishedYear(book) ?? 'n.d.'})`;
};

/** A bibliography entry for the book: Author (Year). *Title*. Publisher. ISBN …. */
export const bookReference = (book: Book): string => {
  const year = publishedYear(book);
  const author = book.author?.trim();
  const head = author ? `${author}${year ? ` (${year})` : ''}. ` : year ? `(${year}). ` : '';
  const publisher = book.metadata?.publisher?.trim();
  const isbn = book.metadata?.isbn?.trim();
  return `${head}*${book.title}*.${publisher ? ` ${publisher}.` : ''}${isbn ? ` ISBN ${isbn}.` : ''}`;
};

const INSTRUCTIONS = `You write a study document for a reader, in Markdown, from their conversation with a reading assistant about a book and from their own notes.
- Organize what the reader asked, learned and concluded under clear headings; start with a "# " title.
- Write in your own words, in the reader's language. Do not reproduce or paraphrase long passages of the book.
- Quote the book only when the exact wording matters. Keep quotes short, enclose them in quotation marks, and follow each with exactly the in-text citation you are given (add the chapter when known).
- Do not invent facts that are not in the conversation or the notes.
- End with a "## References" section that lists exactly the reference you are given.
Reply with the document only.`;

/**
 * Generates a Markdown study document from a session (and the book's Notes),
 * with the book cited under References. That section is always the book's
 * real entry: one the model leaves out is added, one it writes is replaced.
 */
export const generateSessionDocument = async (
  model: LanguageModel,
  input: { book: Book; messages: AIMessage[]; notes?: string },
): Promise<string> => {
  const reference = bookReference(input.book);
  const transcript = input.messages
    .map((m) => `${m.role === 'user' ? 'Reader' : 'Assistant'}: ${m.content}`)
    .join('\n\n');
  const prompt = [
    `Book reference: ${reference}`,
    `In-text citation: ${bookCitation(input.book)}`,
    `Conversation:\n${transcript}`,
    input.notes?.trim() ? `Reader's notes:\n${input.notes.trim()}` : '',
  ]
    .filter(Boolean)
    .join('\n\n');
  const { text } = await generateText({ model, system: INSTRUCTIONS, prompt });
  // The model's own References section (possibly wrong) gives way to the
  // book's real entry.
  const body = text
    .trim()
    .replace(/^#{1,6}\s+References\b[\s\S]*$/im, '')
    .trimEnd();
  return `${body}\n\n## References\n\n- ${reference}\n`;
};
