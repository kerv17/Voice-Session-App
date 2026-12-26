import { basename } from 'node:path'
import { normalizeForMatch } from '../vault/matchHeuristics'
import type { ProposedChange } from '../vault/NoteWriter'
import type { MatchResult } from '../vault/NoteMatcher'
import type { CombatLogEvent } from '../vault/writers/CombatLogWriter'

export interface TrackedProposal {
  id: string
  change: ProposedChange
  /** For npc/location: facts accumulated across cycles this session (minus anything explicitly
   * rejected) — regenerated fresh from the on-disk baseline each cycle, so this pending
   * proposal always contains exactly one clean delineated block, never one per cycle. */
  factsSoFar: string[]
  /** The cycle number (see SessionState.beginCycle) this proposal was last created/updated in —
   * drives the known-context staleness tiers in knownContextEntities(). */
  lastTouchedCycle: number
}

/** An npc/location proposal still fresh enough to hand the LLM its full accumulated facts. */
export interface FreshContextEntity {
  name: string
  facts: string[]
}

/** An npc/location proposal old enough that only its name (not its facts) is worth mentioning. */
export interface StaleContextEntity {
  name: string
}

/**
 * Per-session dedup/merge state. Avoids the two failure modes called out in the plan:
 * (1) the same entity mentioned again in a later cycle re-running fuzzy/LLM disambiguation
 *     instead of reusing what was already resolved this session, and
 * (2) a still-unapproved "create" proposal getting a duplicate sibling proposal instead of
 *     having new facts merged into it.
 * Nothing here is written to disk — SessionManager owns actually calling NoteWriter.apply().
 */
export class SessionState {
  /** normalized entity name -> the matcher's original resolution (path + whether it was a
   * create or an update against what's on disk). Kept so a later cycle can reuse it without
   * re-running fuzzy/LLM disambiguation for the same name. */
  private readonly resolutionByName = new Map<string, MatchResult>()
  /** target path -> the pending (not yet approved/rejected) proposal for it, if any. */
  private readonly pendingByPath = new Map<string, TrackedProposal>()
  /** `${path}::${normalized fact}` for facts dropped by a rejected proposal, so they don't
   * silently resurface verbatim in a later cycle. */
  private readonly rejectedFactFingerprints = new Set<string>()
  private nextId = 1
  /** Advanced once per extraction cycle (see beginCycle) — stamped onto proposals as they're
   * touched, so knownContextEntities() can tell how many cycles ago each one was last active. */
  private cycle = 0

  /** All session-journal bullets and combat events extracted so far this session (across all
   * cycles) — there's exactly one session-journal and one combat-log proposal per session, so
   * these are tracked directly rather than per-path like the entity fact accumulation above. */
  private cumulativeSessionBullets: string[] = []
  private cumulativeCombatEvents: CombatLogEvent[] = []
  /** Every bullet extracted this session, never cleared on approval — the end-of-session recap
   * cross-checks against the whole session, not just what's still pending. */
  private sessionBulletHistory: string[] = []

  currentInGameDate: string | null

  constructor(
    public readonly campaignId: string,
    public readonly sessionNumber: number,
    seedInGameDate: string | null
  ) {
    this.currentInGameDate = seedInGameDate
  }

  resolutionFor(name: string): MatchResult | undefined {
    return this.resolutionByName.get(normalizeForMatch(name))
  }

  rememberResolution(name: string, resolution: MatchResult): void {
    this.resolutionByName.set(normalizeForMatch(name), resolution)
  }

  pendingAt(path: string): TrackedProposal | undefined {
    return this.pendingByPath.get(path)
  }

  /** Filters out facts that were explicitly rejected earlier this session for this path. */
  filterRejectedFacts(path: string, facts: string[]): string[] {
    return facts.filter((f) => !this.rejectedFactFingerprints.has(`${path}::${normalizeForMatch(f)}`))
  }

  trackNew(path: string, change: ProposedChange, facts: string[]): TrackedProposal {
    const proposal: TrackedProposal = { id: `p${this.nextId++}`, change, factsSoFar: facts, lastTouchedCycle: this.cycle }
    this.pendingByPath.set(path, proposal)
    return proposal
  }

  /** Replaces a pending proposal's content/facts in place (same id) after merging in new facts. */
  updatePending(path: string, change: ProposedChange, facts: string[]): TrackedProposal {
    const existing = this.pendingByPath.get(path)
    const proposal: TrackedProposal = {
      id: existing?.id ?? `p${this.nextId++}`,
      change,
      factsSoFar: facts,
      lastTouchedCycle: this.cycle
    }
    this.pendingByPath.set(path, proposal)
    return proposal
  }

  /** Marks the start of a new extraction cycle — call once, before building this cycle's known-
   * context (so staleness is measured against *previous* cycles' activity, not this one's). */
  beginCycle(): number {
    this.cycle += 1
    return this.cycle
  }

  /** npc/location proposals still pending, tiered by how many cycles ago they were last
   * touched: fresh (this cycle or the last one) get their full accumulated facts, stale (up to
   * 3 cycles ago) get just their name, anything older is dropped entirely from context — it
   * stays in the review queue, it just stops being fed to the LLM. */
  knownContextEntities(): { fresh: FreshContextEntity[]; stale: StaleContextEntity[] } {
    const fresh: FreshContextEntity[] = []
    const stale: StaleContextEntity[] = []
    for (const [path, proposal] of this.pendingByPath) {
      if (proposal.change.kind !== 'npc' && proposal.change.kind !== 'location') continue
      const age = this.cycle - proposal.lastTouchedCycle
      const name = basename(path, '.md')
      if (age <= 1) fresh.push({ name, facts: proposal.factsSoFar })
      else if (age <= 3) stale.push({ name })
    }
    return { fresh, stale }
  }

  resolveProposal(id: string): TrackedProposal | undefined {
    for (const proposal of this.pendingByPath.values()) {
      if (proposal.id === id) return proposal
    }
    return undefined
  }

  pathForProposalId(id: string): string | undefined {
    for (const [path, proposal] of this.pendingByPath) {
      if (proposal.id === id) return path
    }
    return undefined
  }

  /** Called once a proposal has been approved-and-applied or explicitly rejected — it's no
   * longer "pending" either way, so a later cycle mentioning the same entity starts a fresh one. */
  clearPending(path: string): void {
    this.pendingByPath.delete(path)
  }

  markFactsRejected(path: string, facts: string[]): void {
    for (const f of facts) this.rejectedFactFingerprints.add(`${path}::${normalizeForMatch(f)}`)
  }

  allPending(): TrackedProposal[] {
    return Array.from(this.pendingByPath.values())
  }

  addSessionBullets(bullets: string[]): string[] {
    this.cumulativeSessionBullets.push(...bullets)
    this.sessionBulletHistory.push(...bullets)
    return this.cumulativeSessionBullets
  }

  allSessionBullets(): string[] {
    return [...this.sessionBulletHistory]
  }

  addCombatEvents(events: CombatLogEvent[]): CombatLogEvent[] {
    this.cumulativeCombatEvents.push(...events)
    return this.cumulativeCombatEvents
  }

  /** Once the session-journal proposal is actually applied to disk, its accumulated bullets are
   * now part of the on-disk baseline — the buffer must reset or the next cycle would re-append
   * them as duplicates on top of what's already there. */
  clearSessionBulletsBuffer(): void {
    this.cumulativeSessionBullets = []
  }

  clearCombatEventsBuffer(): void {
    this.cumulativeCombatEvents = []
  }
}
