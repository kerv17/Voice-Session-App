import { EventEmitter } from 'node:events'
import { basename, join } from 'node:path'
import type { AppConfig } from '../config/AppConfig'
import type { LLMProvider } from '../llm/LLMProvider'
import { discoverCampaigns, type DiscoveredCampaign } from '../vault/CampaignDiscovery'
import type { CampaignProfile } from '../vault/campaignProfiles.default'
import { VaultReader } from '../vault/VaultReader'
import { NoteMatcher } from '../vault/NoteMatcher'
import { CliReferenceIndex } from '../vault/CliReferenceIndex'
import { apply } from '../vault/NoteWriter'
import { runExtractionCycle, type OrchestratorContext } from '../extraction/ExtractionOrchestrator'
import { RollingTranscriptBuffer } from './RollingTranscriptBuffer'
import { ExtractionScheduler } from './ExtractionScheduler'
import { SessionState, type TrackedProposal } from './SessionState'
import { prepareWorkingRoot, seedInGameDate } from './VaultWorkspace'
import type { PromptVocabulary } from '../transcription/PromptVocabulary'
import type {
  CampaignOption,
  ProposalView,
  SessionStartedInfo,
  ExtractionCycleEvent,
  MechanicLinkView,
  PromptCandidates,
  PromptSelection,
  PromptBudget,
  PromptEntityKind
} from '@shared/types'

const EXTRACTION_INTERVAL_MS = 100_000 // ~100s, within the plan's 90-120s target cadence

interface ActiveSession {
  campaignId: string
  profile: CampaignProfile
  workingRoot: string
  isDryRun: boolean
  session: SessionState
  buffer: RollingTranscriptBuffer
  scheduler: ExtractionScheduler
  ctx: OrchestratorContext
  language: string
  extracting: boolean
}

/**
 * Owns the live session lifecycle: buffers incoming transcript, runs periodic extraction
 * cycles, and holds proposed changes until the user explicitly approves or rejects them via the
 * review queue — nothing here writes to disk on its own. Emits events for the renderer:
 *   'proposals' (ProposalView[])   — new/updated proposals to show
 *   'applied'   (id: string)       — a proposal was approved and written
 *   'rejected'  (id: string)       — a proposal was rejected and dropped
 *   'error'     (message: string)  — an extraction cycle failed (session keeps running)
 */
export class SessionManager extends EventEmitter {
  private active: ActiveSession | null = null
  private readonly cli: CliReferenceIndex

  constructor(
    private readonly appConfig: AppConfig,
    private readonly llm: LLMProvider,
    private readonly promptVocabulary: PromptVocabulary
  ) {
    super()
    this.cli = new CliReferenceIndex(appConfig.cliRootPath)
  }

  async listCampaigns(): Promise<CampaignOption[]> {
    const discovered = await discoverCampaigns(this.appConfig.vaultRootPath)
    return discovered.map((c) => toCampaignOption(c))
  }

  isSessionActive(): boolean {
    return this.active !== null
  }

  async start(campaignId: string, sessionNumber: number): Promise<SessionStartedInfo> {
    if (this.active) throw new Error('A session is already active — stop it before starting a new one')

    const discovered = await discoverCampaigns(this.appConfig.vaultRootPath)
    const found = discovered.find((c) => c.recognized && c.profile.id === campaignId)
    if (!found || !found.recognized) {
      throw new Error(`Campaign "${campaignId}" is not recognized — set it up in Settings first`)
    }
    const profile = found.profile

    const { workingRoot, isDryRun } = await prepareWorkingRoot(this.appConfig, profile)
    const initialDate = await seedInGameDate(workingRoot, profile, sessionNumber)

    const reader = new VaultReader(workingRoot, profile)
    const ctx: OrchestratorContext = {
      profile,
      campaignRootAbsolute: join(workingRoot, profile.rootFolder),
      reader,
      matcher: new NoteMatcher(this.llm),
      cli: this.cli,
      extractor: this.llm
    }

    const session = new SessionState(campaignId, sessionNumber, initialDate)
    const buffer = new RollingTranscriptBuffer()
    const scheduler = new ExtractionScheduler(EXTRACTION_INTERVAL_MS, () => void this.tick())

    this.active = {
      campaignId,
      profile,
      workingRoot,
      isDryRun,
      session,
      buffer,
      scheduler,
      ctx,
      language: profile.language,
      extracting: false
    }
    // A previous campaign's names aren't meaningful vocabulary for this one.
    this.promptVocabulary.reset()
    scheduler.start()

    return { campaignId, sessionNumber, isDryRun, workingRoot }
  }

  stop(): void {
    if (!this.active) return
    this.active.scheduler.stop()
    this.active = null
  }

  /** Full candidate pool for the active campaign's Whisper prompt picker — every known NPC/
   * Location/Item, not just the ones currently selected. */
  async listPromptCandidates(): Promise<PromptCandidates> {
    if (!this.active) return { npcs: [], locations: [], items: [] }
    const { reader } = this.active.ctx
    const [npcs, locations, items] = await Promise.all([reader.npcTree(), reader.locationTree(), reader.itemTree()])
    return { npcs, locations, items }
  }

  getPromptSelection(): PromptSelection {
    return this.promptVocabulary.getSelection()
  }

  async getPromptBudget(): Promise<PromptBudget> {
    return this.promptVocabulary.getBudget()
  }

  async togglePromptEntity(kind: PromptEntityKind, name: string, selected: boolean): Promise<PromptBudget> {
    this.promptVocabulary.toggle(kind, name, selected)
    return this.promptVocabulary.getBudget()
  }

  /** "Select all"/"select none" for one category at once. */
  async setPromptCategorySelection(kind: PromptEntityKind, names: string[]): Promise<PromptBudget> {
    this.promptVocabulary.setCategorySelection(kind, names)
    return this.promptVocabulary.getBudget()
  }

  async setMaxPromptTokens(maxTokens: number): Promise<PromptBudget> {
    this.promptVocabulary.setMaxPromptTokens(maxTokens)
    return this.promptVocabulary.getBudget()
  }

  appendTranscript(text: string, language: string): void {
    if (!this.active) return
    this.active.buffer.append(text)
    if (language) this.active.language = language
  }

  /** Forces an extraction cycle immediately rather than waiting for the timer — used for a
   * manual "extract now" action and by tests/scripts driving the pipeline deterministically. */
  async triggerExtractionNow(): Promise<void> {
    await this.tick()
  }

  private async tick(): Promise<void> {
    const active = this.active
    if (!active || active.extracting || !active.buffer.hasUnprocessed()) return

    active.extracting = true
    try {
      const slice = active.buffer.takeUnprocessedSlice()
      const result = await runExtractionCycle(active.ctx, active.session, slice, active.language)
      const payload: ExtractionCycleEvent = {
        proposals: result.touchedProposals.map((p) => this.toProposalView(p)),
        mechanicLinks: result.mechanicLinks.map(
          (m): MechanicLinkView => ({
            term: m.term,
            category: m.category,
            matched: m.match !== null,
            slug: m.match?.slug,
            displayName: m.match?.displayName
          })
        ),
        dateSuggestion: result.dateSuggestion
      }
      this.emit('proposals', payload)
    } catch (err) {
      this.emit('error', (err as Error).message)
    } finally {
      active.extracting = false
    }
  }

  listPendingProposals(): ProposalView[] {
    if (!this.active) return []
    return this.active.session.allPending().map((p) => this.toProposalView(p))
  }

  async approveProposal(id: string, editedContent?: string): Promise<void> {
    const active = this.active
    if (!active) throw new Error('No active session')
    const proposal = active.session.resolveProposal(id)
    if (!proposal) throw new Error(`No pending proposal with id "${id}"`)

    const change = editedContent !== undefined ? { ...proposal.change, content: editedContent } : proposal.change
    await apply(change)

    if (change.kind === 'npc' || change.kind === 'location') {
      active.ctx.reader.refreshAfterWrite(
        { name: basename(change.path, '.md'), aliases: [], path: change.path },
        change.kind
      )
    }
    if (change.kind === 'sessionJournal') active.session.clearSessionBulletsBuffer()
    if (change.kind === 'combatLog') active.session.clearCombatEventsBuffer()

    active.session.clearPending(change.path)
    this.emit('applied', id)
  }

  rejectProposal(id: string): void {
    const active = this.active
    if (!active) throw new Error('No active session')
    const proposal = active.session.resolveProposal(id)
    if (!proposal) throw new Error(`No pending proposal with id "${id}"`)

    if (proposal.change.kind === 'npc' || proposal.change.kind === 'location') {
      active.session.markFactsRejected(proposal.change.path, proposal.factsSoFar)
    }
    active.session.clearPending(proposal.change.path)
    this.emit('rejected', id)
  }

  private toProposalView(p: TrackedProposal): ProposalView {
    const workingRoot = this.active?.workingRoot ?? ''
    const displayPath = this.active?.ctx.reader.relativePath(p.change.path) ?? p.change.path
    return {
      id: p.id,
      kind: p.change.kind,
      action: p.change.action,
      displayPath: workingRoot ? displayPath : p.change.path,
      summary: p.change.summary,
      content: p.change.content,
      previousContent: p.change.previousContent
    }
  }
}

function toCampaignOption(c: DiscoveredCampaign): CampaignOption {
  return c.recognized
    ? { id: c.profile.id, displayName: c.profile.displayName, recognized: true }
    : { id: c.folderName, displayName: `${c.folderName} (unrecognized)`, recognized: false }
}
