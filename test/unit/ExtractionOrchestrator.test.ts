import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { runExtractionCycle, type OrchestratorContext } from '../../src/main/extraction/ExtractionOrchestrator'
import { SessionState } from '../../src/main/session/SessionState'
import { VaultReader } from '../../src/main/vault/VaultReader'
import { NoteMatcher } from '../../src/main/vault/NoteMatcher'
import { CliReferenceIndex } from '../../src/main/vault/CliReferenceIndex'
import type { LLMProvider } from '../../src/main/llm/LLMProvider'
import type { ExtractionResult } from '../../src/main/llm/schema/extractionResult.schema'
import type { CampaignProfile } from '../../src/main/vault/campaignProfiles.default'

function emptyExtraction(overrides: Partial<ExtractionResult> = {}): ExtractionResult {
  return {
    detectedLanguage: 'french',
    sessionBullets: [],
    npcs: [],
    locations: [],
    interactions: [],
    combatEvents: [],
    mechanicMentions: [],
    inGameDate: { signal: 'none', detail: null },
    ...overrides
  }
}

let vaultRoot: string
let profile: CampaignProfile
let ctx: OrchestratorContext
let extract: ReturnType<typeof vi.fn>

beforeEach(async () => {
  vaultRoot = await mkdtemp(join(tmpdir(), 'orchestrator-test-'))
  profile = {
    id: 'test-campaign',
    displayName: 'Test Campaign',
    rootFolder: 'Campaigns/Test Campaign',
    npcFolder: 'NPCs',
    locationFolder: 'Locations',
    itemFolder: null,
    partyFolder: 'The Party',
    sessionJournalFolder: 'Session Journals',
    combatLogSubfolder: 'Combat Logs',
    interactionSubfolder: 'Interactions',
    language: 'french'
  }

  extract = vi.fn()
  const llm: LLMProvider = { extract, disambiguate: vi.fn(async () => ({ matchIndex: null, reason: 'unused' })) }

  ctx = {
    profile,
    campaignRootAbsolute: join(vaultRoot, profile.rootFolder),
    reader: new VaultReader(vaultRoot, profile),
    matcher: new NoteMatcher(llm),
    cli: new CliReferenceIndex(join(vaultRoot, 'Mechanics', 'CLI')), // empty/nonexistent — no mechanic mentions used here
    extractor: llm
  }
})

afterEach(async () => {
  await rm(vaultRoot, { recursive: true, force: true })
})

describe('runExtractionCycle — cross-cycle dedup', () => {
  it('merges a second mention of the same brand-new NPC into the still-pending proposal instead of a duplicate', async () => {
    const session = new SessionState('test-campaign', 36, null)

    extract.mockResolvedValueOnce(
      emptyExtraction({ npcs: [{ name: 'Brannoc', aliases: [], facts: ['Owns the tavern'] }] })
    )
    const cycle1 = await runExtractionCycle(ctx, session, 'slice one', 'french')
    expect(session.allPending().filter((p) => p.change.kind === 'npc')).toHaveLength(1)
    const npcProposal1 = cycle1.touchedProposals.find((p) => p.change.kind === 'npc')!
    expect(npcProposal1.change.action).toBe('create')
    expect(npcProposal1.change.content).toContain('Owns the tavern')

    extract.mockResolvedValueOnce(
      emptyExtraction({ npcs: [{ name: 'Brannoc', aliases: [], facts: ['Has a scar on his cheek'] }] })
    )
    const cycle2 = await runExtractionCycle(ctx, session, 'slice two', 'french')

    // Still exactly one pending NPC proposal for Brannoc — not a second, duplicate one.
    const npcPending = session.allPending().filter((p) => p.change.kind === 'npc')
    expect(npcPending).toHaveLength(1)
    expect(npcPending[0].id).toBe(npcProposal1.id)

    const npcProposal2 = cycle2.touchedProposals.find((p) => p.change.kind === 'npc')!
    // Both facts present, and the first fact is not duplicated by the second cycle's regeneration.
    expect(npcProposal2.change.content).toContain('Owns the tavern')
    expect(npcProposal2.change.content).toContain('Has a scar on his cheek')
    const occurrences = npcProposal2.change.content.split('Owns the tavern').length - 1
    expect(occurrences).toBe(1)
  })

  it('does not re-run entity resolution for a name already resolved earlier this session', async () => {
    const session = new SessionState('test-campaign', 36, null)
    extract.mockResolvedValueOnce(
      emptyExtraction({ npcs: [{ name: 'Ossian', aliases: [], facts: ['A grumpy blacksmith'] }] })
    )
    await runExtractionCycle(ctx, session, 'slice one', 'french')
    const firstResolution = session.resolutionFor('Ossian')
    expect(firstResolution).toBeDefined()

    extract.mockResolvedValueOnce(
      emptyExtraction({ npcs: [{ name: 'Ossian', aliases: [], facts: ['Sells fine swords'] }] })
    )
    await runExtractionCycle(ctx, session, 'slice two', 'french')
    // Same cached resolution object/path reused, not recomputed into something new.
    expect(session.resolutionFor('Ossian')).toEqual(firstResolution)
  })

  it('accumulates session-journal bullets across cycles without duplicating the on-disk baseline', async () => {
    const session = new SessionState('test-campaign', 36, null)
    extract.mockResolvedValueOnce(emptyExtraction({ sessionBullets: ['The party arrives at the tavern'] }))
    const cycle1 = await runExtractionCycle(ctx, session, 'slice one', 'french')
    const sj1 = cycle1.touchedProposals.find((p) => p.change.kind === 'sessionJournal')!

    extract.mockResolvedValueOnce(emptyExtraction({ sessionBullets: ['A fight breaks out'] }))
    const cycle2 = await runExtractionCycle(ctx, session, 'slice two', 'french')
    const sj2 = cycle2.touchedProposals.find((p) => p.change.kind === 'sessionJournal')!

    expect(sj2.id).toBe(sj1.id)
    expect(sj2.change.content).toContain('The party arrives at the tavern')
    expect(sj2.change.content).toContain('A fight breaks out')
    expect(sj2.change.content.split('The party arrives at the tavern').length - 1).toBe(1)
  })
})
