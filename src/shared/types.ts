export const IPC_CHANNELS = {
  TRANSCRIBE_CHUNK: 'transcription:chunk',
  LIST_CAMPAIGNS: 'session:listCampaigns',
  START_SESSION: 'session:start',
  STOP_SESSION: 'session:stop',
  APPEND_TRANSCRIPT: 'session:appendTranscript',
  TRIGGER_EXTRACTION: 'session:triggerExtraction',
  LIST_PROPOSALS: 'session:listProposals',
  APPROVE_PROPOSAL: 'session:approveProposal',
  REJECT_PROPOSAL: 'session:rejectProposal',
  // main -> renderer push events
  EVENT_EXTRACTION_CYCLE: 'session:event:extractionCycle',
  EVENT_PROPOSAL_APPLIED: 'session:event:proposalApplied',
  EVENT_PROPOSAL_REJECTED: 'session:event:proposalRejected',
  EVENT_SESSION_ERROR: 'session:event:error'
} as const

export interface TranscribeChunkRequest {
  /** Mono PCM samples at `sampleRate` (structured-clonable typed array over IPC). */
  samples: Float32Array
  sampleRate: number
  /** Language hint (e.g. "french", "english") — see TranscribeOptions for why this is required. */
  language: string
}

/** 'silence': Whisper's bare "..." hallucination on a segment with no actual speech — never
 * worth showing, there's nothing there. 'hallucination': a real-looking stock phrase Whisper
 * hallucinates on silence (e.g. "Thank you.", "Merci.") — worth showing, greyed out, since
 * something was at least detected. 'normal': real transcribed speech. */
export type TranscriptQuality = 'normal' | 'silence' | 'hallucination'

export interface TranscribeChunkResult {
  text: string
  detectedLanguage: string | null
  durationMs: number
  quality: TranscriptQuality
}

export interface CampaignOption {
  id: string
  displayName: string
  recognized: boolean
}

export interface StartSessionRequest {
  campaignId: string
  sessionNumber: number
}

export interface SessionStartedInfo {
  campaignId: string
  sessionNumber: number
  /** True unless VAULT_WRITE_MODE=live was explicitly set — dry-run is the default, and writes
   * land in a throwaway copy rather than the real vault. */
  isDryRun: boolean
  /** Where dry-run writes are actually landing, shown to the user for transparency. */
  workingRoot: string
}

export interface AppendTranscriptRequest {
  text: string
  language: string
}

export interface ProposalView {
  id: string
  kind: 'npc' | 'location' | 'interaction' | 'combatLog' | 'sessionJournal'
  action: 'create' | 'update'
  /** Vault-relative, for display — never the raw filesystem path. */
  displayPath: string
  summary: string
  content: string
}

export interface ApproveProposalRequest {
  id: string
  /** If the user edited the proposed text in the review UI before approving. */
  editedContent?: string
}

export interface MechanicLinkView {
  term: string
  category: 'spell' | 'monster' | 'item' | 'feat' | 'other'
  matched: boolean
  slug?: string
  displayName?: string
}

export interface DateSuggestionView {
  suggestedDate: string | null
  reason: string
  needsConfirmation: boolean
}

export interface ExtractionCycleEvent {
  proposals: ProposalView[]
  mechanicLinks: MechanicLinkView[]
  dateSuggestion: DateSuggestionView
}
