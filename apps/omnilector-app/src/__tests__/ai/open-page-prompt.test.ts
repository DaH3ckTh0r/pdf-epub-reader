// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { buildSystemPrompt } from '@/services/ai/prompts';
import type { ScoredChunk } from '@/services/ai/types';

const chunk = (id: string, chapterTitle: string, text: string): ScoredChunk =>
  ({
    id,
    bookHash: 'b',
    sectionIndex: 15,
    chapterIndex: 5,
    chapterTitle,
    text,
    pageNumber: 10,
    score: 1,
  }) as ScoredChunk;

const open = [
  chunk(
    's15-a',
    '1 Resource-Efficient Model Deployment',
    '1.2 Resource-Efficient Machine Learning. Before designing...',
  ),
];
const matched = [chunk('contents', 'Contents', '1.2 Resource-Efficient Machine Learning ..... 6')];

// The passages on the reader's open page come first, labeled, so the model
// answers "this section" from the section and not from the Contents page.
describe('system prompt with the open page', () => {
  it('names the open chapter and gives its passages before the matched ones', () => {
    const p = buildSystemPrompt('Enterprise AI', 'Shazia Sadiq', matched, 10, 'companion', open);

    expect(p).toContain('has this open: "1 Resource-Efficient Model Deployment"');
    const openAt = p.indexOf('<OPEN_PAGE');
    const matchedAt = p.indexOf('<BOOK_PASSAGES');
    expect(openAt).toBeGreaterThan(-1);
    expect(openAt).toBeLessThan(matchedAt);
    expect(p.slice(openAt, matchedAt)).toContain(
      '1.2 Resource-Efficient Machine Learning. Before designing',
    );
    expect(p).toMatch(/"this page", "this section"/);
  });

  it('is unchanged when nothing on the open page is indexed', () => {
    expect(buildSystemPrompt('Emma', '', matched, 3, 'companion', [])).toBe(
      buildSystemPrompt('Emma', '', matched, 3, 'companion'),
    );
    expect(buildSystemPrompt('Emma', '', matched, 3)).not.toContain('<OPEN_PAGE');
  });
});
