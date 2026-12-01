import { getReferencePageInfo, type ReferencePageItem } from './progress';

/**
 * References for a passage shared with the AI assistant: the book and the
 * page it is on (or its chapter, when the book has no page numbers to cite).
 */
export const CITATION_STYLES = [
  'APA',
  'AMA',
  'Chicago',
  'Harvard',
  'IEEE',
  'Vancouver',
  'BibTeX',
] as const;
export type CitationStyle = (typeof CITATION_STYLES)[number];

export interface CitationAuthor {
  given: string;
  family: string;
}

export interface CitationSource {
  title: string;
  authors: CitationAuthor[];
  publisher?: string;
  year?: string;
  /** The printed page label, when the book has one. */
  page?: string;
  /** Cited instead of a page when there is none. */
  chapter?: string;
}

const toAuthor = (name: string): CitationAuthor => {
  const [family, given] = name.split(',').map((s) => s.trim());
  if (given !== undefined) return { given, family: family! };
  const words = name.trim().split(/\s+/);
  return { given: words.slice(0, -1).join(' '), family: words.at(-1)! };
};

// "Ann Lee and Bo Chen", "Lee, Ann; Chen, Bo", "Ann Lee, Bo Chen", "Plato".
export function parseAuthors(names: string): CitationAuthor[] {
  return names
    .split(/\s*(?:;|&|\band\b)\s*/i)
    .flatMap((part) => {
      const pieces = part.split(',').map((s) => s.trim());
      // Commas between full names list authors; one comma is "Family, Given".
      return pieces.length > 1 && pieces.every((p) => p.includes(' ')) ? pieces : [part];
    })
    .filter((name) => name.trim())
    .map(toAuthor);
}

const initials = (given: string, dot: string, space: string) =>
  given
    .split(/[\s-]+/)
    .filter(Boolean)
    .map((w) => `${w[0]!.toUpperCase()}${dot}`)
    .join(space);

// "a", "a and b", "a, b and c" (serial: "a, b, and c").
const joinNames = (names: string[], and: string, serial: boolean) =>
  names.length < 3
    ? names.join(` ${and} `)
    : `${names.slice(0, -1).join(', ')}${serial ? ',' : ''} ${and} ${names.at(-1)}`;

const withInitials = (a: CitationAuthor, dot: string, space: string, sep: string) =>
  a.given ? `${a.family}${sep}${initials(a.given, dot, space)}` : a.family;

const clean = (parts: Array<string | undefined>) => parts.filter(Boolean) as string[];

export function formatCitation(style: CitationStyle, source: CitationSource): string {
  const { title, authors, publisher, year, page, chapter } = source;
  const t = `*${title}*`;
  const loc = page ? `p. ${page}` : chapter;
  const tail = (parts: Array<string | undefined>) => {
    const s = clean(parts).join(', ');
    return s ? ` ${s}.` : '';
  };

  switch (style) {
    case 'APA': {
      const names = authors.map((a) => withInitials(a, '.', ' ', ', '));
      const by =
        names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')}, & ${names.at(-1)}`;
      const work = `${t}${loc ? ` (${loc})` : ''}`;
      const date = `(${year || 'n.d.'})`;
      return `${by ? `${by} ${date}. ${work}.` : `${work}. ${date}.`}${publisher ? ` ${publisher}.` : ''}`;
    }
    case 'Chicago': {
      const by = joinNames(
        authors.map((a) => clean([a.given, a.family]).join(' ')),
        'and',
        true,
      );
      const pub = clean([publisher, year]).join(', ');
      return `${by ? `${by}, ` : ''}${t}${pub ? ` (${pub})` : ''}${page ? `, ${page}` : chapter ? `, ${chapter}` : ''}.`;
    }
    case 'Harvard': {
      const by = joinNames(
        authors.map((a) => withInitials(a, '.', '', ', ')),
        'and',
        false,
      );
      return `${by ? `${by} (${year || 'n.d.'}) ` : ''}${t}.${tail([publisher, loc])}`;
    }
    case 'IEEE': {
      const by = joinNames(
        authors.map((a) => clean([initials(a.given, '.', ' '), a.family]).join(' ')),
        'and',
        true,
      );
      return `${by ? `${by}, ` : ''}${t}.${tail([publisher, year, loc])}`;
    }
    case 'AMA':
    case 'Vancouver': {
      const by = authors.map((a) => withInitials(a, '', '', ' ')).join(', ');
      const pub = clean([publisher, year]).join('; ');
      const inline = style === 'AMA' && page && year;
      const end = inline ? '' : loc ? ` ${loc}.` : '';
      const work = style === 'AMA' ? t : title;
      return `${by ? `${by}. ` : ''}${work}.${pub ? ` ${pub}${inline ? `:${page}` : ''}.` : ''}${end}`;
    }
    case 'BibTeX': {
      const word = title
        .toLowerCase()
        .split(/[^\p{L}\p{N}]+/u)
        .find((w) => w && !['a', 'an', 'the'].includes(w));
      const key = clean([
        authors[0]?.family.toLowerCase().replace(/[^\p{L}\p{N}]/gu, ''),
        year,
        word,
      ]).join('');
      const fields = clean([
        authors.length
          ? `author = {${authors.map((a) => clean([a.family, a.given]).join(', ')).join(' and ')}}`
          : undefined,
        `title = {${title}}`,
        publisher && `publisher = {${publisher}}`,
        year && `year = {${year}}`,
        page ? `pages = {${page}}` : chapter && `note = {${chapter}}`,
      ]);
      return `@book{${key},\n${fields.map((f) => `  ${f}`).join(',\n')}\n}`;
    }
  }
}

/**
 * The book and the place in it the reader is at. The page is the printed one
 * (the book's page list, or the page count the reader entered); a screen
 * page can't be cited, so without one the chapter stands in.
 */
export function citationSourceFor({
  book,
  pageList,
  progress,
  referencePageCount,
}: {
  book: { title: string; author: string; metadata?: { publisher?: string; published?: string } };
  pageList?: ReferencePageItem[] | null;
  progress?: {
    pageItem?: ReferencePageItem | null;
    pageinfo?: { current: number; total: number };
    sectionLabel?: string;
  } | null;
  referencePageCount?: number;
}): CitationSource {
  const { current = 0, total = 0 } = progress?.pageinfo ?? {};
  const page = getReferencePageInfo({
    pageList,
    pageItem: progress?.pageItem,
    fraction: total > 0 ? (current + 1) / total : 0,
    referencePageCount,
  })?.current;
  return {
    title: book.title,
    authors: parseAuthors(book.author),
    publisher: book.metadata?.publisher || undefined,
    year: book.metadata?.published?.match(/\d{4}/)?.[0],
    page,
    chapter: progress?.sectionLabel || undefined,
  };
}
