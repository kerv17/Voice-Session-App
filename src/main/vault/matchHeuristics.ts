import { distance } from 'fastest-levenshtein'

export interface HeuristicCandidate {
  name: string
  aliases: string[]
}

export interface HeuristicMatch<T extends HeuristicCandidate> {
  candidate: T
  score: number
}

/** Lowercases, strips diacritics, and collapses whitespace so "Brannoc" ~= "brannoc " ~= "Brannöc". */
export function normalizeForMatch(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim()
    .replace(/\s+/g, ' ')
}

/** 1 = identical after normalization, 0 = completely different, scaled by edit distance / length. */
export function levenshteinSimilarity(a: string, b: string): number {
  const na = normalizeForMatch(a)
  const nb = normalizeForMatch(b)
  if (na === nb) return 1
  const maxLen = Math.max(na.length, nb.length)
  if (maxLen === 0) return 1
  return 1 - distance(na, nb) / maxLen
}

/** Jaccard similarity over whitespace-split tokens — catches word-order-independent matches
 * that raw edit distance scores poorly (e.g. "the old hunter" vs "old hunter Ossian"). */
export function tokenOverlapScore(a: string, b: string): number {
  const ta = new Set(normalizeForMatch(a).split(' ').filter(Boolean))
  const tb = new Set(normalizeForMatch(b).split(' ').filter(Boolean))
  if (ta.size === 0 || tb.size === 0) return 0
  let intersection = 0
  for (const t of ta) if (tb.has(t)) intersection++
  const union = new Set([...ta, ...tb]).size
  return intersection / union
}

function candidateScore(query: string, candidate: HeuristicCandidate): number {
  const names = [candidate.name, ...candidate.aliases]
  // max, not a weighted blend — the two signals catch different failure modes (Levenshtein:
  // typos on an otherwise-matching word; token overlap: reordered/partial multi-word names) and
  // are usually not both applicable at once. A blend drags down a near-exact single-word typo
  // match (e.g. "Rholann" vs "Rholan") just because token overlap is inherently 0 for two
  // single-token strings, which isn't a signal the match is actually weaker.
  return Math.max(...names.map((n) => Math.max(levenshteinSimilarity(query, n), tokenOverlapScore(query, n))))
}

export function isExactMatch(query: string, candidate: HeuristicCandidate): boolean {
  const q = normalizeForMatch(query)
  return normalizeForMatch(candidate.name) === q || candidate.aliases.some((a) => normalizeForMatch(a) === q)
}

/** Top `n` candidates by combined heuristic score, descending. Empty array if `candidates` is empty. */
export function topHeuristicMatches<T extends HeuristicCandidate>(
  query: string,
  candidates: T[],
  n = 3
): HeuristicMatch<T>[] {
  return candidates
    .map((candidate) => ({ candidate, score: candidateScore(query, candidate) }))
    .sort((a, b) => b.score - a.score)
    .slice(0, n)
}
