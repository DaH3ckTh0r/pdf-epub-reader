// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { CITATION_STYLES, citationSourceFor, formatCitation, parseAuthors } from '@/utils/citation';

const book = {
  title: 'Enterprise AI',
  authors: parseAuthors('Shazia Sadiq'),
  publisher: 'Springer Nature',
  year: '2025',
  page: '6',
};
const twoAuthors = { ...book, authors: parseAuthors('Shazia Sadiq; John Ronald Smith') };

// A passage shared with the AI assistant carries a reference to its page,
// in the style the reader picked.
describe('formatCitation', () => {
  it('offers the seven styles', () => {
    expect(CITATION_STYLES).toEqual([
      'APA',
      'AMA',
      'Chicago',
      'Harvard',
      'IEEE',
      'Vancouver',
      'BibTeX',
    ]);
  });

  it.each([
    ['APA', 'Sadiq, S. (2025). *Enterprise AI* (p. 6). Springer Nature.'],
    ['AMA', 'Sadiq S. *Enterprise AI*. Springer Nature; 2025:6.'],
    ['Chicago', 'Shazia Sadiq, *Enterprise AI* (Springer Nature, 2025), 6.'],
    ['Harvard', 'Sadiq, S. (2025) *Enterprise AI*. Springer Nature, p. 6.'],
    ['IEEE', 'S. Sadiq, *Enterprise AI*. Springer Nature, 2025, p. 6.'],
    ['Vancouver', 'Sadiq S. Enterprise AI. Springer Nature; 2025. p. 6.'],
  ] as const)('%s', (style, expected) => {
    expect(formatCitation(style, book)).toBe(expected);
  });

  it('BibTeX', () => {
    expect(formatCitation('BibTeX', book)).toBe(
      [
        '@book{sadiq2025enterprise,',
        '  author = {Sadiq, Shazia},',
        '  title = {Enterprise AI},',
        '  publisher = {Springer Nature},',
        '  year = {2025},',
        '  pages = {6}',
        '}',
      ].join('\n'),
    );
  });

  it.each([
    ['APA', 'Sadiq, S., & Smith, J. R. (2025). *Enterprise AI* (p. 6). Springer Nature.'],
    ['AMA', 'Sadiq S, Smith JR. *Enterprise AI*. Springer Nature; 2025:6.'],
    ['Chicago', 'Shazia Sadiq and John Ronald Smith, *Enterprise AI* (Springer Nature, 2025), 6.'],
    ['Harvard', 'Sadiq, S. and Smith, J.R. (2025) *Enterprise AI*. Springer Nature, p. 6.'],
    ['IEEE', 'S. Sadiq and J. R. Smith, *Enterprise AI*. Springer Nature, 2025, p. 6.'],
    ['Vancouver', 'Sadiq S, Smith JR. Enterprise AI. Springer Nature; 2025. p. 6.'],
    ['BibTeX', 'author = {Sadiq, Shazia and Smith, John Ronald}'],
  ] as const)('%s with two authors', (style, expected) => {
    expect(formatCitation(style, twoAuthors)).toContain(expected);
  });

  // A reflowable book with no printed page numbers: its screen pages can't
  // be cited, so the chapter is.
  it.each([
    ['APA', 'Sadiq, S. (2025). *Enterprise AI* (Chapter 1). Springer Nature.'],
    ['Chicago', 'Shazia Sadiq, *Enterprise AI* (Springer Nature, 2025), Chapter 1.'],
    ['Vancouver', 'Sadiq S. Enterprise AI. Springer Nature; 2025. Chapter 1.'],
    ['BibTeX', '  note = {Chapter 1}'],
  ] as const)('%s cites the chapter when there is no page', (style, expected) => {
    expect(formatCitation(style, { ...book, page: undefined, chapter: 'Chapter 1' })).toContain(
      expected,
    );
  });

  it('leaves out what the book does not say', () => {
    const bare = { title: 'Notes', authors: [] };
    expect(formatCitation('APA', bare)).toBe('*Notes*. (n.d.).');
    expect(formatCitation('Chicago', bare)).toBe('*Notes*.');
    expect(formatCitation('IEEE', bare)).toBe('*Notes*.');
    expect(formatCitation('BibTeX', bare)).toBe('@book{notes,\n  title = {Notes}\n}');
  });
});

describe('parseAuthors', () => {
  it('reads "Family, Given" and lists separated by "and", "&", ";" or commas', () => {
    expect(parseAuthors('Sadiq, Shazia')).toEqual([{ given: 'Shazia', family: 'Sadiq' }]);
    expect(parseAuthors('Ann Lee and Bo Chen & Cy Park')).toEqual([
      { given: 'Ann', family: 'Lee' },
      { given: 'Bo', family: 'Chen' },
      { given: 'Cy', family: 'Park' },
    ]);
    expect(parseAuthors('Ann Lee, Bo Chen')).toEqual([
      { given: 'Ann', family: 'Lee' },
      { given: 'Bo', family: 'Chen' },
    ]);
    expect(parseAuthors('Plato')).toEqual([{ given: '', family: 'Plato' }]);
    expect(parseAuthors('')).toEqual([]);
  });
});

// What the reference is built from when the reader shares a selection.
describe('citationSourceFor', () => {
  const bookInfo = {
    title: 'Enterprise AI',
    author: 'Shazia Sadiq',
    metadata: { publisher: 'Springer Nature', published: '2025-03-01T00:00:00Z' },
  };
  const pdfPages = [0, 1, 2, 3, 4, 5, 6].map((index) => ({ label: String(index + 1), index }));

  it('uses the printed page label the reader is on', () => {
    expect(
      citationSourceFor({
        book: bookInfo,
        pageList: pdfPages,
        progress: {
          pageItem: { label: '6' },
          pageinfo: { current: 5, total: 7 },
          sectionLabel: 'Ch 1',
        },
      }),
    ).toEqual({
      title: 'Enterprise AI',
      authors: [{ given: 'Shazia', family: 'Sadiq' }],
      publisher: 'Springer Nature',
      year: '2025',
      page: '6',
      chapter: 'Ch 1',
    });
  });

  it('maps the position onto the page count the reader entered', () => {
    expect(
      citationSourceFor({
        book: bookInfo,
        progress: { pageinfo: { current: 49, total: 100 }, sectionLabel: 'Ch 3' },
        referencePageCount: 300,
      }).page,
    ).toBe('150');
  });

  it('has no page, only the chapter, when the book has no page numbers', () => {
    const source = citationSourceFor({
      book: bookInfo,
      progress: { pageinfo: { current: 3, total: 10 }, sectionLabel: 'Ch 2' },
    });
    expect(source.page).toBeUndefined();
    expect(source.chapter).toBe('Ch 2');
  });
});
