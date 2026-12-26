import type { ExtractionResult } from './schema/extractionResult.schema'
import type { DisambiguationCandidate } from './prompts/disambiguation.prompt'
import type { SessionRecapContext } from './prompts/sessionRecap.prompt'

export type { SessionRecapContext }

export interface ExtractionContext {
  /** The new, unprocessed portion of the session transcript to extract from. */
  transcriptSlice: string
  /** Language hint from the STT step (e.g. "french", "english"), for prompt framing. */
  language: string
  /** Formatted KNOWN CONTEXT block (see extraction.prompt.ts's buildKnownContextBlock), or
   * null/absent when there's nothing recently active to include yet. */
  knownContext?: string | null
}

export interface DisambiguationContext {
  /** The name as it appeared in the transcript. */
  candidateName: string
  /** A sentence or two of surrounding context, for judgment. */
  snippet: string
  /** Existing entities heuristics couldn't confidently rule in or out. */
  shortlist: DisambiguationCandidate[]
}

export interface DisambiguationResult {
  /** Index into the shortlist, or null if this is a new entity. */
  matchIndex: number | null
  reason: string
}

export interface LLMProvider {
  extract(context: ExtractionContext): Promise<ExtractionResult>
  /** Last-resort entity resolution — only called when deterministic heuristics
   * (matchHeuristics.ts) leave a genuine tie or no confident match. */
  disambiguate(context: DisambiguationContext): Promise<DisambiguationResult>
  /** End-of-session recap as Obsidian markdown (Résumé / Qui a fait quoi / …). Optional so
   * test doubles and providers that don't support it still satisfy the interface. */
  summarizeSession?(context: SessionRecapContext): Promise<string>
}
