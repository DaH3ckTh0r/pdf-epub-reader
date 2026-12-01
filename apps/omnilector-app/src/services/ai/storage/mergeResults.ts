import type { ScoredChunk } from '../types';

/**
 * One ranked list from vector and keyword results: each list's scores are
 * scaled to its best match (keyword weighted 0.8), and a passage found by
 * both keeps its higher score as a 'hybrid' result.
 */
export function mergeHybridResults(
  vectorResults: ScoredChunk[],
  bm25Results: ScoredChunk[],
  topK: number,
): ScoredChunk[] {
  const normalize = (results: ScoredChunk[], weight: number) => {
    if (results.length === 0) return [];
    const max = Math.max(...results.map((r) => r.score));
    return results.map((r) => ({ ...r, score: max > 0 ? (r.score / max) * weight : 0 }));
  };
  const weighted = [...normalize(vectorResults, 1.0), ...normalize(bm25Results, 0.8)];
  const merged = new Map<string, ScoredChunk>();
  for (const r of weighted) {
    const key = r.text.slice(0, 100);
    const existing = merged.get(key);
    if (existing) {
      existing.score = Math.max(existing.score, r.score);
      existing.searchMethod = 'hybrid';
    } else merged.set(key, { ...r });
  }
  return Array.from(merged.values())
    .sort((a, b) => b.score - a.score)
    .slice(0, topK);
}
