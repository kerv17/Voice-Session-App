import { join } from 'node:path'
import type { LLMProvider } from '../llm/LLMProvider'
import type { CampaignProfile } from '../vault/campaignProfiles.default'
import type { VaultReader } from '../vault/VaultReader'
import type { NoteMatcher, MatchResult } from '../vault/NoteMatcher'
import type { CliReferenceIndex, CliEntry } from '../vault/CliReferenceIndex'
import type { MechanicCategory } from '../llm/schema/extractionResult.schema'
import { readExistingNote } from '../vault/NoteWriter'
import { buildKnownContextBlock } from '../llm/prompts/extraction.prompt'
import { proposeNpcNote } from '../vault/writers/NpcNoteWriter'
import { proposeLocationNote } from '../vault/writers/LocationNoteWriter'
import { proposeInteractionNote } from '../vault/writers/InteractionNoteWriter'
import { proposeCombatLogNote } from '../vault/writers/CombatLogWriter'
import { proposeSessionJournalNote } from '../vault/writers/SessionJournalWriter'
import { suggestNextDate, type DateSuggestion } from '../vault/InGameDateTracker'
import { SessionState, type TrackedProposal } from '../session/SessionState'

export interface OrchestratorContext {
  profile: CampaignProfile
  campaignRootAbsolute: string
  reader: VaultReader
  matcher: NoteMatcher
  cli: CliReferenceIndex
  extractor: LLMProvider
}

export interface MechanicLinkResult {
  term: string
  category: MechanicCategory
  match: CliEntry | null
}

export interface ExtractionCycleResult {
  /** Proposals created or updated by this cycle (a subset of session.allPending()). */
  touchedProposals: TrackedProposal[]
  mechanicLinks: MechanicLinkResult[]
  dateSuggestion: DateSuggestion
}

async function resolveEntity(
  session: SessionState,
  reader: VaultReader,
  matcher: NoteMatcher,
  kind: 'npc' | 'location',
  name: string,
  snippet: string
): Promise<MatchResult> {
  const cached = session.resolutionFor(name)
  if (cached) return cached

  const entities = kind === 'npc' ? await reader.indexNpcs() : await reader.indexLocations()
  const folder = kind === 'npc' ? reader.npcFolderAbsolute() : reader.locationFolderAbsolute()
  const resolution = await matcher.resolve(name, snippet, entities, folder)
  session.rememberResolution(name, resolution)
  return resolution
}

/** Runs one extraction cycle: LLM extract() on the new transcript slice, resolves/merges each
 * entity into the session's pending-proposal set, and returns what changed — never writes to
 * disk itself, that only happens when the user approves a proposal (see SessionManager). */
export async function runExtractionCycle(
  ctx: OrchestratorContext,
  session: SessionState,
  transcriptSlice: string,
  language: string,
  /** Called once the LLM has answered, before anything is merged into the session: a failure up to
   * this point left the session untouched, so the same slice can safely be tried again. */
  onExtracted?: () => void
): Promise<ExtractionCycleResult> {
  const { profile, campaignRootAbsolute, reader, matcher, cli, extractor } = ctx
  // Advance before building context so staleness is measured against previous cycles' activity,
  // not proposals this cycle is about to touch.
  session.beginCycle()
  const { fresh, stale } = session.knownContextEntities()
  const knownContext = buildKnownContextBlock(fresh, stale)
  const extraction = await extractor.extract({ transcriptSlice, language, knownContext })
  onExtracted?.()
  const date = new Date().toISOString().slice(0, 10)
  const touched: TrackedProposal[] = []

  for (const npc of extraction.npcs) {
    const resolution = await resolveEntity(session, reader, matcher, 'npc', npc.name, npc.facts.join(' '))
    const pending = session.pendingAt(resolution.targetPath)
    // Always regenerate from the real on-disk baseline (ignoring any earlier pending render) and
    // fold in every fact accumulated this session so far — one clean delineated block per
    // pending proposal, never one per cycle.
    const newFacts = session.filterRejectedFacts(resolution.targetPath, npc.facts)
    const cumulativeFacts = [...(pending?.factsSoFar ?? []), ...newFacts]
    const existing = await readExistingNote(resolution.targetPath)
    const change = proposeNpcNote({
      matchResult: pending || existing ? { ...resolution, action: 'update' } : resolution,
      aliases: npc.aliases,
      facts: cumulativeFacts,
      campaign: profile.displayName,
      sessionNumber: session.sessionNumber,
      date,
      existing
    })
    touched.push(
      pending
        ? session.updatePending(resolution.targetPath, change, cumulativeFacts)
        : session.trackNew(resolution.targetPath, change, cumulativeFacts)
    )
  }

  for (const loc of extraction.locations) {
    const resolution = await resolveEntity(session, reader, matcher, 'location', loc.name, loc.facts.join(' '))
    const pending = session.pendingAt(resolution.targetPath)
    const newFacts = session.filterRejectedFacts(resolution.targetPath, loc.facts)
    const cumulativeFacts = [...(pending?.factsSoFar ?? []), ...newFacts]
    const existing = await readExistingNote(resolution.targetPath)
    const change = proposeLocationNote({
      matchResult: pending || existing ? { ...resolution, action: 'update' } : resolution,
      aliases: [],
      facts: cumulativeFacts,
      campaign: profile.displayName,
      sessionNumber: session.sessionNumber,
      date,
      existing
    })
    touched.push(
      pending
        ? session.updatePending(resolution.targetPath, change, cumulativeFacts)
        : session.trackNew(resolution.targetPath, change, cumulativeFacts)
    )
  }

  for (const interaction of extraction.interactions) {
    const change = proposeInteractionNote({
      title: interaction.title,
      participants: interaction.participants,
      location: interaction.location,
      kind: interaction.kind,
      summary: interaction.summary,
      campaign: profile.displayName,
      campaignRootAbsolute,
      sessionJournalFolder: profile.sessionJournalFolder,
      interactionSubfolder: profile.interactionSubfolder,
      sessionNumber: session.sessionNumber,
      date
    })
    // Each interaction gets a fresh unique filename (never matched/updated) — always new, never
    // a merge target for a later cycle.
    touched.push(session.trackNew(change.path, change, []))
  }

  const combatLogPath = join(
    campaignRootAbsolute,
    profile.sessionJournalFolder,
    profile.combatLogSubfolder,
    `Combat Log - Session ${session.sessionNumber}.md`
  )
  if (extraction.combatEvents.length > 0) {
    const pending = session.pendingAt(combatLogPath)
    const cumulativeEvents = session.addCombatEvents(extraction.combatEvents)
    const existing = await readExistingNote(combatLogPath)
    const change = proposeCombatLogNote({
      campaign: profile.displayName,
      campaignRootAbsolute,
      sessionJournalFolder: profile.sessionJournalFolder,
      combatLogSubfolder: profile.combatLogSubfolder,
      sessionNumber: session.sessionNumber,
      date,
      events: cumulativeEvents,
      existing
    })
    touched.push(
      pending ? session.updatePending(combatLogPath, change, []) : session.trackNew(combatLogPath, change, [])
    )
  }
  // A combat log from an earlier cycle this session may already be on disk (approved) or still
  // pending — either way the journal's backlink bullet must keep showing up every time the
  // journal is regenerated, not just on the cycle that introduced it.
  const combatLogExists =
    extraction.combatEvents.length > 0 ||
    session.pendingAt(combatLogPath) !== undefined ||
    (await readExistingNote(combatLogPath)) !== null

  const mechanicLinks: MechanicLinkResult[] = []
  for (const mention of extraction.mechanicMentions) {
    const match = await cli.match(mention.term, mention.category)
    mechanicLinks.push({ term: mention.term, category: mention.category, match })
  }

  const dateSuggestion = suggestNextDate(session.currentInGameDate, extraction.inGameDate)
  // Optimistic: carried forward immediately so the next cycle's suggestion builds on this one.
  // Still shown as an editable field in the review queue before the session-journal write
  // actually happens — this only affects what the *next* suggestion is computed from.
  if (dateSuggestion.suggestedDate) session.currentInGameDate = dateSuggestion.suggestedDate

  const sjPath = join(campaignRootAbsolute, profile.sessionJournalFolder, `Session ${session.sessionNumber}.md`)
  const sjPending = session.pendingAt(sjPath)
  const cumulativeBullets = session.addSessionBullets(extraction.sessionBullets)
  const sjExisting = await readExistingNote(sjPath)
  const sjChange = proposeSessionJournalNote({
    campaignRootAbsolute,
    sessionJournalFolder: profile.sessionJournalFolder,
    sessionNumber: session.sessionNumber,
    bullets: cumulativeBullets,
    fcDate: dateSuggestion.suggestedDate,
    combatLogCreatedThisSession: combatLogExists,
    existing: sjExisting
  })
  touched.push(
    sjPending ? session.updatePending(sjPath, sjChange, []) : session.trackNew(sjPath, sjChange, [])
  )

  return { touchedProposals: touched, mechanicLinks, dateSuggestion }
}
