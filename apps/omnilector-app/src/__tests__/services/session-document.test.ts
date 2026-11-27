// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { MockLanguageModelV3 } from 'ai/test';
import {
  bookCitation,
  bookReference,
  generateSessionDocument,
} from '@/services/ai/sessionDocument';
import type { AIMessage } from '@/services/ai/types';
import type { Book } from '@/types/book';

const book = {
  hash: 'h1',
  title: 'Building the Agentic Software Factory',
  author: 'Alex Merced',
  format: 'EPUB',
  metadata: { publisher: 'Packt', published: '2026-03-01', isbn: '9781836640000' },
} as unknown as Book;

const msg = (role: 'user' | 'assistant', content: string): AIMessage => ({
  id: content,
  conversationId: 'c1',
  role,
  content,
  createdAt: 0,
});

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

describe('bookCitation', () => {
  it("cites the author's surname and the year", () => {
    expect(bookCitation(book)).toBe('(Merced, 2026)');
  });

  it('falls back to the title and n.d.', () => {
    expect(bookCitation({ ...book, author: '', metadata: undefined } as Book)).toBe(
      '(Building the Agentic Software Factory, n.d.)',
    );
  });
});

describe('bookReference', () => {
  it('cites author, year, title, publisher and ISBN', () => {
    expect(bookReference(book)).toBe(
      'Alex Merced (2026). *Building the Agentic Software Factory*. Packt. ISBN 9781836640000.',
    );
  });

  it('leaves out what the book does not say', () => {
    expect(bookReference({ ...book, author: '', metadata: undefined } as Book)).toBe(
      '*Building the Agentic Software Factory*.',
    );
  });
});

// The document is the reader's own: built from their conversation and notes,
// not from the book. Any quote from the book is marked and cited, and the book
// is listed under References.
describe('generateSessionDocument', () => {
  const messages = [
    msg('user', 'Why does vibe coding fail on real codebases?'),
    msg('assistant', 'It ignores security constraints and team conventions.'),
  ];

  it('writes from the conversation and notes under the quoting rules', async () => {
    const m = model('# Vibe coding\n\nNotes on what I learned.\n\n## References\n\n- ref');

    await generateSessionDocument(m, { book, messages, notes: 'My note: rigor matters.' });

    const prompt = JSON.stringify(m.doGenerateCalls[0]!.prompt);
    expect(prompt).toContain('Why does vibe coding fail on real codebases?');
    expect(prompt).toContain('It ignores security constraints and team conventions.');
    expect(prompt).toContain('My note: rigor matters.');
    expect(prompt).toContain('quotation marks');
    expect(prompt).toContain(bookReference(book));
    expect(prompt).toContain('(Merced, 2026)');
  });

  it("always ends with the book's reference", async () => {
    const doc = await generateSessionDocument(model('# Vibe coding\n\nWhat I learned.'), {
      book,
      messages,
    });

    expect(doc.trimEnd().endsWith(`## References\n\n- ${bookReference(book)}`)).toBe(true);
  });

  it('does not add a second References section', async () => {
    const reply = `# Vibe coding\n\n"Quote" (Merced, 2026).\n\n## References\n\n- ${bookReference(book)}`;

    const doc = await generateSessionDocument(model(reply), { book, messages });

    expect(doc.match(/## References/g)).toHaveLength(1);
  });

  it("replaces a made-up reference with the book's real one", async () => {
    const reply = '# Notes\n\nText.\n\n## References\n\n- Someone (1999). *Another Book*.';

    const doc = await generateSessionDocument(model(reply), { book, messages });

    expect(doc).not.toContain('Another Book');
    expect(doc).toContain(`- ${bookReference(book)}`);
  });
});
