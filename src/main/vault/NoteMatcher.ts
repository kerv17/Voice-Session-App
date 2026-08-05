import type { LLMProvider } from '../llm/LLMProvider'
import { isExactMatch, topHeuristicMatches } from './matchHeuristics'
import { uniqueFilePath } from './slugify'
import type { VaultEntity } from './VaultReader'

export interface MatchResult {
  action: 'create' | 'update'
  /** Absolute path — existing file for 'update', intended new file for 'create'. */
  targetPath: string
  displayName: string
  confidence: 'exact' | 'fuzzy' | 'llm' | 'new'
  reason: string
}

// Heuristics-first: exact match, then a strong-enough-and-unambiguous fuzzy match, and only
// then the LLM — kept as a genuine last resort to bound cost/latency, per the plan's explicit
// decision that a plain string-distance check shouldn't need an LLM call to resolve.
const FUZZY_STRONG_THRESHOLD = 0.82
const FUZZY_MARGIN = 0.12
// Below this, the best heuristic candidate is such a poor fit that asking the LLM to consider
// it would just waste a call — go straight to "new" instead.
const FUZZY_ASK_LLM_MIN = 0.35

export class NoteMatcher {
  constructor(private readonly llm: LLMProvider) {}

  async resolve(
    candidateName: string,
    snippet: string,
    entities: VaultEntity[],
    createFolderAbsolute: string
  ): Promise<MatchResult> {
    const exact = entities.find((e) => isExactMatch(candidateName, e))
    if (exact) {
      return {
        action: 'update',
        targetPath: exact.path,
        displayName: exact.name,
        confidence: 'exact',
        reason: 'Exact name/alias match'
      }
    }

    const top = topHeuristicMatches(candidateName, entities, 3)
    const [best, second] = top

    if (best) {
      const margin = second ? best.score - second.score : best.score
      if (best.score >= FUZZY_STRONG_THRESHOLD && margin >= FUZZY_MARGIN) {
        return {
          action: 'update',
          targetPath: best.candidate.path,
          displayName: best.candidate.name,
          confidence: 'fuzzy',
          reason: `Heuristic match, score ${best.score.toFixed(2)} (margin ${margin.toFixed(2)} over next candidate)`
        }
      }
    }

    if (best && best.score >= FUZZY_ASK_LLM_MIN) {
      const shortlist = top.map((m, index) => ({
        index,
        name: m.candidate.name,
        aliases: m.candidate.aliases
      }))
      const result = await this.llm.disambiguate({ candidateName, snippet, shortlist })
      if (result.matchIndex !== null && top[result.matchIndex]) {
        const matched = top[result.matchIndex].candidate
        return {
          action: 'update',
          targetPath: matched.path,
          displayName: matched.name,
          confidence: 'llm',
          reason: result.reason
        }
      }
    }

    return {
      action: 'create',
      targetPath: uniqueFilePath(createFolderAbsolute, candidateName, '.md'),
      displayName: candidateName,
      confidence: 'new',
      reason: best ? 'No confident match among existing entries' : 'No existing entries to compare against'
    }
  }
}
