import { EventEmitter } from 'node:events'
import { basename, join } from 'node:path'
import type { AppConfig } from '../config/AppConfig'
import type { LLMProvider } from '../llm/LLMProvider'
import { discoverCampaigns, listVaultSubfolders, type DiscoveredCampaign } from '../vault/CampaignDiscovery'
import type { CampaignProfile } from '../vault/campaignProfiles.default'
import { VaultReader } from '../vault/VaultReader'
import { NoteMatcher } from '../vault/NoteMatcher'
import { CliReferenceIndex } from '../vault/CliReferenceIndex'
import { apply, readExistingNote } from '../vault/NoteWriter'
import { walkMarkdownFiles } from '../vault/walkMarkdownFiles'
import { readFile } from 'node:fs/promises'
import { prepareKeyterms } from '../transcription/DeepgramStream'
import { extractWikilinkLabels } from '../vault/wikilinks'
import { TermCorrector } from '../transcription/TermCorrector'
import { DEFAULT_MECHANICS_TERMS } from '@shared/commonMechanicsTerms'
import { proposeSessionRecapNote, sessionRecapPath } from '../vault/writers/SessionRecapWriter'
import { runExtractionCycle, type OrchestratorContext } from '../extraction/ExtractionOrchestrator'
import { RollingTranscriptBuffer } from './RollingTranscriptBuffer'
import { SessionTranscriptLog, formatTranscriptLine, transcriptNotePath } from './SessionTranscriptLog'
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
  PromptEntityKind,
  CampaignFolderView,
  CampaignProfileOverride,
  SpeakerView,
  UnreviewedWork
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
  /** 'recording' until stop() is called; then 'review': no more audio, but the session stays open
   * so its pending cards can still be approved, until the next start() replaces it. */
  phase: 'recording' | 'review'
  /** The extraction cycle currently running, if any. */
  cycle: Promise<void> | null
  /** Set by the first stop() call; later calls wait on the same work. */
  stopping: Promise<void> | null
  transcriptLog: SessionTranscriptLog
  startedAtMs: number
  /** Diarization speaker number -> name the DM assigned ("MJ", a PC name, …). */
  speakerLabels: Map<number, string>
  /** Speaker numbers heard so far this session, in order of first appearance. */
  speakersSeen: number[]
  /** Fixes near-miss spell/mechanics/name spellings; null until built (it loads in the background). */
  corrector: TermCorrector | null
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
  private cli: CliReferenceIndex
  private campaignOverrides: Record<string, CampaignProfileOverride> = {}
  private mechanicsTerms: string[] = DEFAULT_MECHANICS_TERMS
  private cleanupEnabled = true

  constructor(
    private appConfig: AppConfig,
    private llm: LLMProvider,
    private readonly promptVocabulary: PromptVocabulary
  ) {
    super()
    this.cli = new CliReferenceIndex(appConfig.cliRootPath)
  }

  /** Swaps the LLM provider in place (e.g. after an API key/model change in Settings) — no
   * restart needed, the next extraction/disambiguation call just uses the new instance. */
  setLLMProvider(llm: LLMProvider): void {
    this.llm = llm
  }

  /** Applies a vault root/write-mode/CLI-path change in place. Campaign discovery and write mode
   * are read fresh off `this.appConfig` on every call, so this takes effect immediately for the
   * next listCampaigns()/start() — an already-active session is unaffected, since it captured its
   * own workingRoot/profile at start() time. Rebuilds the CLI reference index only when
   * cliRootPath actually changed, since that one IS cached (mechanic-term lookups need a stable
   * in-memory index, not a fresh read per lookup). */
  updateVaultConfig(config: AppConfig): void {
    const cliRootChanged = config.cliRootPath !== this.appConfig.cliRootPath
    this.appConfig = config
    if (cliRootChanged) this.cli = new CliReferenceIndex(config.cliRootPath)
  }

  /** Replaces the full set of campaign-folder overrides from Settings — consulted fresh by
   * listCampaigns()/start() via discoverCampaigns(), so a saved override is visible immediately. */
  setCampaignOverrides(overrides: Record<string, CampaignProfileOverride>): void {
    this.campaignOverrides = overrides
  }

  async listCampaigns(): Promise<CampaignOption[]> {
    const discovered = await discoverCampaigns(this.appConfig.vaultRootPath, undefined, this.campaignOverrides)
    return discovered.map((c) => toCampaignOption(c))
  }

  /** Every campaign folder under the vault root, with its current effective mapping (if any) and
   * the real subfolders on disk — feeds the Settings campaign-profile editor. */
  async listCampaignFolders(): Promise<CampaignFolderView[]> {
    const discovered = await discoverCampaigns(this.appConfig.vaultRootPath, undefined, this.campaignOverrides)
    return Promise.all(
      discovered.map(async (c) => {
        const rootFolder = c.recognized ? c.profile.rootFolder : c.rootFolder
        const folderName = c.recognized ? c.profile.displayName : c.folderName
        const availableSubfolders = await listVaultSubfolders(join(this.appConfig.vaultRootPath, rootFolder))
        return {
          folderName,
          rootFolder,
          recognized: c.recognized,
          autoDetected: c.recognized && !(folderName in this.campaignOverrides),
          profile: c.recognized
            ? {
                npcFolder: c.profile.npcFolder,
                locationFolder: c.profile.locationFolder,
                itemFolder: c.profile.itemFolder,
                partyFolder: c.profile.partyFolder,
                sessionJournalFolder: c.profile.sessionJournalFolder,
                combatLogSubfolder: c.profile.combatLogSubfolder,
                interactionSubfolder: c.profile.interactionSubfolder,
                language: c.profile.language
              }
            : null,
          availableSubfolders
        }
      })
    )
  }

  /** True while audio is being recorded: false once stopped, even though the cards of a stopped
   * session can still be reviewed. */
  isRecording(): boolean {
    return this.active?.phase === 'recording'
  }

  /** What starting a new session would throw away from the previous one. */
  unreviewedWork(): UnreviewedWork {
    if (!this.active) return { pendingCards: 0, unanalysedTranscript: false }
    return {
      pendingCards: this.active.session.allPending().length,
      unanalysedTranscript: this.active.cycle !== null || this.active.buffer.hasUnprocessed()
    }
  }

  /** Milliseconds since the active session started (0 when none is active). */
  elapsedMs(): number {
    return this.active ? Date.now() - this.active.startedAtMs : 0
  }

  /** Starting replaces a stopped session, so it refuses to while that one still has cards to review
   * (or transcript to analyse) unless `discardUnreviewed` says that's intended. */
  async start(campaignId: string, sessionNumber: number, discardUnreviewed = false): Promise<SessionStartedInfo> {
    if (this.active?.phase === 'recording') {
      throw new Error('A session is already active — stop it before starting a new one')
    }
    const { pendingCards, unanalysedTranscript } = this.unreviewedWork()
    if (!discardUnreviewed && (pendingCards > 0 || unanalysedTranscript)) {
      throw new Error('The previous session still has cards to review')
    }

    const discovered = await discoverCampaigns(this.appConfig.vaultRootPath, undefined, this.campaignOverrides)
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
    const startedAt = new Date()
    const transcriptLog = new SessionTranscriptLog(
      transcriptNotePath(ctx.campaignRootAbsolute, profile.sessionJournalFolder, sessionNumber),
      sessionNumber,
      startedAt
    )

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
      phase: 'recording',
      cycle: null,
      stopping: null,
      transcriptLog,
      startedAtMs: startedAt.getTime(),
      speakerLabels: new Map(),
      speakersSeen: [],
      corrector: null
    }
    // A previous campaign's names aren't meaningful vocabulary for this one.
    this.promptVocabulary.reset()
    scheduler.start()
    void this.buildCorrector()
      .then((corrector) => {
        if (this.active?.transcriptLog === transcriptLog) this.active.corrector = corrector
      })
      .catch((err) => this.emit('error', `Transcript cleanup unavailable: ${(err as Error).message}`))

    return { campaignId, sessionNumber, isDryRun, workingRoot }
  }

  /**
   * Ends the recording, not the session: analyses whatever was said since the last extraction
   * cycle, then leaves every pending card open for review (see ActiveSession.phase). Resolves once
   * that last analysis is done. Call it only after the last transcribed text has been appended.
   */
  async stop(): Promise<void> {
    const active = this.active
    if (!active) return
    active.stopping ??= this.finishRecording(active)
    await active.stopping
  }

  private async finishRecording(active: ActiveSession): Promise<void> {
    active.phase = 'review'
    active.scheduler.stop()
    // A cycle already running took its slice before the last words arrived, so it's not enough.
    if (active.cycle) await active.cycle
    await this.runCycle(active)
    await active.transcriptLog.flush()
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

  /** The rules vocabulary from Settings, used for key terms and the cleanup pass. */
  setMechanicsTerms(terms: string[]): void {
    this.mechanicsTerms = terms
  }

  setCleanupEnabled(enabled: boolean): void {
    this.cleanupEnabled = enabled
  }

  /** Vocabulary for the cleanup pass: party and vault names, every spell and feat in Mechanics/CLI,
   * and the rules terms. Monsters and items are left out on purpose — there are thousands, and
   * short monster names would "correct" ordinary French words. */
  private async buildCorrector(): Promise<TermCorrector> {
    const active = this.active
    if (!active) return new TermCorrector([])
    const [keyterms, cliNames, npcs, locations] = await Promise.all([
      this.buildKeyterms(Number.MAX_SAFE_INTEGER),
      this.cli.allNames(['spell', 'feat']),
      active.ctx.reader.indexNpcs(),
      active.ctx.reader.indexLocations()
    ])
    return new TermCorrector([
      ...keyterms,
      ...npcs.flatMap((e) => [e.name, ...e.aliases]),
      ...locations.flatMap((e) => [e.name, ...e.aliases]),
      ...cliNames
    ].filter((t) => !this.mechanicsTerms.includes(t)), this.mechanicsTerms)
  }

  /** Records one transcribed segment: appended to the on-disk transcript note, and fed (with its
   * speaker label, when known) to the rolling buffer so extraction knows who said what. */
  appendTranscript(
    text: string,
    language: string,
    speaker: string | null = null,
    offsetMs?: number,
    speakerId: number | null = null
  ): string | null {
    if (!this.active) return null
    if (text.trim().length === 0) return null
    if (this.cleanupEnabled && this.active.corrector) text = this.active.corrector.correct(text).text
    const entry = {
      text,
      speaker,
      speakerId,
      offsetMs: offsetMs ?? Date.now() - this.active.startedAtMs
    }
    void this.active.transcriptLog.append(entry)
    this.active.buffer.append(speaker ? formatTranscriptLine(entry) : text)
    if (language) this.active.language = language
    return text
  }

  /** Records one diarized turn from the streaming provider, labelled with the name the DM gave
   * that voice (or "Locuteur N" until they do). Returns the label used, for display. */
  appendDiarizedTurn(
    text: string,
    speakerId: number | null,
    offsetMs: number
  ): { speaker: SpeakerView | null; text: string } | null {
    const active = this.active
    if (!active) return null
    let view: SpeakerView | null = null
    if (speakerId !== null) {
      if (!active.speakersSeen.includes(speakerId)) active.speakersSeen.push(speakerId)
      view = this.speakerView(speakerId)
    }
    const recorded = this.appendTranscript(text, active.language, view?.label ?? null, offsetMs, speakerId)
    return recorded === null ? null : { speaker: view, text: recorded }
  }

  listSpeakers(): SpeakerView[] {
    if (!this.active) return []
    return this.active.speakersSeen.map((id) => this.speakerView(id))
  }

  /** Names a diarized voice. Past lines in the transcript note are relabelled too. */
  async setSpeakerLabel(speakerId: number, label: string): Promise<SpeakerView[]> {
    const active = this.active
    if (!active) throw new Error('No active session')
    const trimmed = label.trim()
    if (trimmed) active.speakerLabels.set(speakerId, trimmed)
    else active.speakerLabels.delete(speakerId)
    await active.transcriptLog.relabel(speakerId, this.speakerView(speakerId).label)
    return this.listSpeakers()
  }

  private speakerView(id: number): SpeakerView {
    const named = this.active?.speakerLabels.get(id)
    return { id, label: named ?? `Locuteur ${id + 1}`, named: named !== undefined }
  }

  /** Player-character names from the campaign's party folder (one note per PC). */
  async listPartyMembers(): Promise<string[]> {
    const active = this.active
    if (!active) return []
    const files = await walkMarkdownFiles(join(active.ctx.campaignRootAbsolute, active.profile.partyFolder))
    return files.map((f) => basename(f, '.md')).sort((a, b) => a.localeCompare(b))
  }

  /**
   * Words for the streaming provider to listen for, most important first: PC names, then the
   * NPCs/places/items picked in the vocabulary panel, then everything the PC notes link to (their
   * spells, items and features — mostly English names said in the middle of French speech).
   */
  async buildKeyterms(max?: number): Promise<string[]> {
    const active = this.active
    if (!active) return []
    const partyFiles = await walkMarkdownFiles(join(active.ctx.campaignRootAbsolute, active.profile.partyFolder))
    const party = partyFiles.map((f) => basename(f, '.md'))
    const selection = this.promptVocabulary.getSelection()
    const linked: string[] = []
    for (const file of partyFiles) {
      const content = await readFile(file, 'utf-8').catch(() => '')
      linked.push(...extractWikilinkLabels(content))
    }
    return prepareKeyterms(
      [...party, ...selection.npcs, ...selection.locations, ...selection.items, ...linked, ...this.mechanicsTerms],
      max
    )
  }

  /** Forces an extraction cycle immediately rather than waiting for the timer — used for a
   * manual "extract now" action and by tests/scripts driving the pipeline deterministically. */
  async triggerExtractionNow(): Promise<void> {
    await this.tick()
  }

  private async tick(): Promise<void> {
    if (this.active) await this.runCycle(this.active)
  }

  /** Runs one extraction cycle, or waits for the one already running. */
  private runCycle(active: ActiveSession): Promise<void> {
    if (active.cycle) return active.cycle
    if (!active.buffer.hasUnprocessed()) return Promise.resolve()
    active.cycle = this.extractPending(active).finally(() => {
      active.cycle = null
    })
    return active.cycle
  }

  private async extractPending(active: ActiveSession): Promise<void> {
    let extracted = false
    try {
      const slice = active.buffer.takeUnprocessedSlice()
      const result = await runExtractionCycle(active.ctx, active.session, slice, active.language, () => {
        extracted = true
      })
      // Replaced by a new session meanwhile: its cards would mix with (and share ids with) the new ones.
      if (this.active !== active) return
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
      if (this.active !== active) return
      const message = (err as Error).message
      // After Stop there is no later cycle to carry on with, so keep the slice for a manual retry.
      // While recording it is still skipped: a slice that always fails would block all later ones.
      if (active.phase === 'review' && !extracted) {
        active.buffer.restoreLastSlice()
        this.emit('error', `The last part of the session was not analysed: ${message}. Click "Extract now" to retry.`)
      } else {
        this.emit('error', message)
      }
    }
  }

  /**
   * Writes the end-of-session recap from the whole transcript and queues it for review like any
   * other proposal (nothing lands on disk until approved). Works during the session or after
   * stopping, until the next one starts. Safe to run again: it regenerates the same
   * pending proposal (same path) rather than adding a second one.
   */
  async generateRecap(): Promise<ProposalView> {
    const active = this.active
    if (!active) throw new Error('No active session')
    if (!this.llm.summarizeSession) throw new Error('The configured LLM provider cannot write session recaps')

    await active.transcriptLog.flush()
    const transcript = active.transcriptLog.entries.map((e) => formatTranscriptLine(e)).join('\n')
    if (transcript.trim().length === 0) throw new Error('Nothing has been transcribed yet this session')

    const partyFiles = await walkMarkdownFiles(join(active.ctx.campaignRootAbsolute, active.profile.partyFolder))
    const party = partyFiles.map((f) => basename(f, '.md'))

    const recapMarkdown = await this.llm.summarizeSession({
      sessionNumber: active.session.sessionNumber,
      transcript,
      language: active.language,
      party,
      sessionBullets: active.session.allSessionBullets()
    })

    const recapInput = {
      campaignRootAbsolute: active.ctx.campaignRootAbsolute,
      sessionJournalFolder: active.profile.sessionJournalFolder,
      sessionNumber: active.session.sessionNumber,
      campaign: active.profile.displayName,
      date: new Date().toISOString().slice(0, 10),
      recapMarkdown
    }
    const existing = await readExistingNote(
      sessionRecapPath(recapInput.campaignRootAbsolute, recapInput.sessionJournalFolder, recapInput.sessionNumber)
    )
    const change = proposeSessionRecapNote({ ...recapInput, existing })

    const proposal = active.session.updatePending(change.path, change, [])
    const view = this.toProposalView(proposal)
    return view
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
