import { describe, expect, it } from 'vitest'
import {
  isExactMatch,
  levenshteinSimilarity,
  normalizeForMatch,
  tokenOverlapScore,
  topHeuristicMatches
} from '../../src/main/vault/matchHeuristics'

describe('normalizeForMatch', () => {
  it('lowercases, strips diacritics, and collapses whitespace', () => {
    expect(normalizeForMatch('Brannöc')).toBe('brannoc')
    expect(normalizeForMatch('  Old   Man Tobias ')).toBe('old man tobias')
  })
})

describe('levenshteinSimilarity', () => {
  it('is 1 for identical (post-normalization) strings', () => {
    expect(levenshteinSimilarity('Brannoc', 'brannoc')).toBe(1)
  })

  it('is close to 1 for a single-character typo', () => {
    expect(levenshteinSimilarity('Brannoc', 'Branoc')).toBeGreaterThan(0.8)
  })

  it('is low for unrelated strings', () => {
    expect(levenshteinSimilarity('Brannoc', 'Wraith Hollow')).toBeLessThan(0.3)
  })
})

describe('tokenOverlapScore', () => {
  it('scores word-order-independent overlap highly', () => {
    expect(tokenOverlapScore('the old hunter', 'old hunter Ossian')).toBeGreaterThan(0.3)
  })

  it('is 0 for no shared words', () => {
    expect(tokenOverlapScore('Brannoc', 'Wraith Hollow')).toBe(0)
  })
})

describe('isExactMatch', () => {
  const candidate = { name: 'Rholan', aliases: ['le tenancier'] }

  it('matches the name case/diacritic-insensitively', () => {
    expect(isExactMatch('rholan', candidate)).toBe(true)
  })

  it('matches an alias', () => {
    expect(isExactMatch('Le Tenancier', candidate)).toBe(true)
  })

  it('does not match an unrelated string', () => {
    expect(isExactMatch('Ossian', candidate)).toBe(false)
  })
})

describe('topHeuristicMatches', () => {
  const candidates = [
    { name: 'Fire Bolt', aliases: [] },
    { name: 'Fireball', aliases: [] },
    { name: 'Shield', aliases: [] }
  ]

  it('ranks the best match first', () => {
    const top = topHeuristicMatches('Firebolt', candidates, 3)
    expect(top[0].candidate.name).toBe('Fire Bolt')
  })

  it('returns an empty array for an empty candidate pool', () => {
    expect(topHeuristicMatches('anything', [], 3)).toEqual([])
  })

  it('respects the requested result count', () => {
    expect(topHeuristicMatches('Fire', candidates, 1)).toHaveLength(1)
  })
})
