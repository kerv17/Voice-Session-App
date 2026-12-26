import { distance } from 'fastest-levenshtein'

/** Lowercase, strip accents and punctuation, collapse spaces — for comparing spoken text to terms. */
export function normalizeForCorrection(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[’']/g, '')
    .replace(/[^a-z0-9 ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

export interface Correction {
  from: string
  to: string
}

interface IndexedTerm {
  canonical: string
  normalized: string
}

const MAX_WORDS = 5
/** Multi-word terms ("Crown of Stars") are distinctive enough for a looser match. */
const MULTI_WORD_MIN_SIMILARITY = 0.78
const MULTI_WORD_MIN_LENGTH = 8
/** Single words collide with ordinary French far more easily — only long words, close matches. */
const SINGLE_WORD_MIN_SIMILARITY = 0.86
const SINGLE_WORD_MIN_LENGTH = 7

function similarity(a: string, b: string): number {
  const max = Math.max(a.length, b.length)
  return max === 0 ? 1 : 1 - distance(a, b) / max
}

/**
 * Snaps near-miss spellings of known names to their real spelling, e.g. "crown of stories" ->
 * "Crown of Stars" or "eldrich blast" -> "Eldritch Blast". Exact matches are left untouched (so a
 * normal French "perception" isn't recapitalized), and short single words are never changed, since
 * those are where ordinary French words would get mangled.
 *
 * `rulesTerms` (Perception, Disadvantage, Immunity, …) are only fuzzy-matched when they are
 * phrases: as single words they are too close to everyday French ("intelligente", "immunité")
 * and would be "corrected" in sentences that were right.
 */
export class TermCorrector {
  private readonly byWordCount = new Map<number, IndexedTerm[]>()
  private readonly exact = new Set<string>()

  constructor(terms: string[], rulesTerms: string[] = []) {
    const seen = new Set<string>()
    const rules = new Set(rulesTerms.map(normalizeForCorrection))
    for (const canonical of [...terms, ...rulesTerms]) {
      const normalized = normalizeForCorrection(canonical)
      if (!normalized || seen.has(normalized)) continue
      seen.add(normalized)
      this.exact.add(normalized)
      const words = normalized.split(' ').length
      if (words > MAX_WORDS) continue
      if (words === 1 && rules.has(normalized) && !terms.some((t) => normalizeForCorrection(t) === normalized)) continue
      const minLength = words === 1 ? SINGLE_WORD_MIN_LENGTH : MULTI_WORD_MIN_LENGTH
      if (normalized.length < minLength) continue
      const bucket = this.byWordCount.get(words) ?? []
      bucket.push({ canonical, normalized })
      this.byWordCount.set(words, bucket)
    }
  }

  get size(): number {
    return this.exact.size
  }

  correct(text: string): { text: string; corrections: Correction[] } {
    // Keep each word's surrounding punctuation so "stories," -> "Stars," keeps the comma.
    const tokens = text.split(/(\s+)/)
    const words: { index: number; core: string; lead: string; trail: string }[] = []
    tokens.forEach((tok, index) => {
      if (/^\s*$/.test(tok)) return
      const m = /^([^\p{L}\p{N}]*)(.*?)([^\p{L}\p{N}]*)$/u.exec(tok)!
      words.push({ index, lead: m[1], core: m[2], trail: m[3] })
    })

    const corrections: Correction[] = []
    let i = 0
    while (i < words.length) {
      let replaced = false
      for (let n = Math.min(MAX_WORDS, words.length - i); n >= 1 && !replaced; n--) {
        const window = words.slice(i, i + n)
        // A phrase can't run across a sentence break.
        if (window.slice(0, -1).some((w) => /[.!?;:]/.test(w.trail))) continue
        const spoken = normalizeForCorrection(window.map((w) => w.core).join(' '))
        if (!spoken || this.exact.has(spoken)) {
          if (spoken && this.exact.has(spoken) && n > 1) {
            i += n // already right: skip past it so its words aren't re-matched individually
            replaced = true
          }
          continue
        }
        const best = this.bestMatch(spoken, n)
        if (!best) continue
        const first = window[0]
        const last = window[window.length - 1]
        corrections.push({ from: window.map((w) => w.core).join(' '), to: best.canonical })
        tokens[first.index] = `${first.lead}${best.canonical}${last.trail}`
        for (let k = 1; k < window.length; k++) {
          tokens[window[k].index] = ''
          tokens[window[k].index - 1] = '' // the whitespace before it
        }
        i += n
        replaced = true
      }
      if (!replaced) i += 1
    }
    return { text: corrections.length > 0 ? tokens.join('') : text, corrections }
  }

  private bestMatch(spoken: string, words: number): IndexedTerm | null {
    const pool = this.byWordCount.get(words)
    if (!pool) return null
    const minSimilarity = words === 1 ? SINGLE_WORD_MIN_SIMILARITY : MULTI_WORD_MIN_SIMILARITY
    const minLength = words === 1 ? SINGLE_WORD_MIN_LENGTH : MULTI_WORD_MIN_LENGTH
    if (spoken.length < minLength) return null
    let best: IndexedTerm | null = null
    let bestScore = minSimilarity
    for (const term of pool) {
      // Cheap length filter before the edit distance.
      if (Math.abs(term.normalized.length - spoken.length) > Math.ceil(term.normalized.length * 0.3)) continue
      const score = similarity(spoken, term.normalized)
      if (score >= bestScore) {
        best = term
        bestScore = score
      }
    }
    return best
  }
}
