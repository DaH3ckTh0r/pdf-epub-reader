// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { bookReference, buildStudyDocument } from '@/services/ai/sessionDocument';
import type { AIConversation, AIMessage } from '@/services/ai/types';
import type { Book } from '@/types/book';

const book = {
  hash: 'h1',
  title: 'Building the Agentic Software Factory',
  author: 'Alex Merced',
  format: 'EPUB',
  metadata: { publisher: 'Packt', published: '2026-03-01', isbn: '9781836640000' },
} as unknown as Book;

const conv = (id: string, title: string, folder?: string): AIConversation => ({
  id,
  bookHash: 'h1',
  title,
  createdAt: 0,
  updatedAt: 0,
  ...(folder ? { folder } : {}),
});
const msg = (role: 'user' | 'assistant', content: string): AIMessage => ({
  id: content,
  conversationId: 'c',
  role,
  content,
  createdAt: 0,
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

// The study document is the Study Panel's own content: the chosen sessions as
// they were written, and the reader's notes, with the book under References.
describe('buildStudyDocument', () => {
  const sessions = [
    {
      conversation: conv('s1', 'Vibe coding', 'Part 1/Chapter 1'),
      messages: [
        msg('user', 'Why does vibe coding fail?'),
        msg('assistant', 'It ignores **constraints**.\n\n```mermaid\nflowchart TD\n  A --> B\n```'),
      ],
    },
    {
      conversation: conv('s2', 'Agents'),
      messages: [msg('user', 'What is an agent?'), msg('assistant', 'A loop.')],
    },
  ];

  it('puts each chosen session, its folder and its exchanges in order', () => {
    const doc = buildStudyDocument({ book, sessions });

    expect(doc.startsWith('# Building the Agentic Software Factory')).toBe(true);
    const order = [
      '## Vibe coding',
      'Part 1 / Chapter 1',
      '**Q:** Why does vibe coding fail?',
      'It ignores **constraints**.',
      '```mermaid',
      '## Agents',
      '**Q:** What is an agent?',
      'A loop.',
    ];
    let at = -1;
    for (const piece of order) {
      const next = doc.indexOf(piece, at + 1);
      expect(next, piece).toBeGreaterThan(at);
      at = next;
    }
  });

  it('adds the notes when given, and always ends with the reference', () => {
    const doc = buildStudyDocument({ book, sessions: sessions.slice(1), notes: 'Rigor matters.' });

    expect(doc).toContain('## Notes\n\nRigor matters.');
    expect(doc.trimEnd().endsWith(`## References\n\n- ${bookReference(book)}`)).toBe(true);
    expect(doc).not.toContain('Vibe coding');
  });
});
