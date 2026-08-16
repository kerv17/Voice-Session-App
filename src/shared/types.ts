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
  LIST_PROMPT_CANDIDATES: 'session:listPromptCandidates',
  GET_PROMPT_SELECTION: 'session:getPromptSelection',
  GET_PROMPT_BUDGET: 'session:getPromptBudget',
  TOGGLE_PROMPT_ENTITY: 'session:togglePromptEntity',
  SET_PROMPT_CATEGORY: 'session:setPromptCategory',
  SET_MAX_PROMPT_TOKENS: 'session:setMaxPromptTokens',
  GET_SETTINGS: 'settings:get',
  UPDATE_SETTINGS: 'settings:update',
  LIST_CAMPAIGN_FOLDERS: 'settings:listCampaignFolders',
  SET_CAMPAIGN_OVERRIDE: 'settings:setCampaignOverride',
  DELETE_CAMPAIGN_OVERRIDE: 'settings:deleteCampaignOverride',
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
  /** File content as it stood on disk before this proposal, for 'update' actions — lets the
   * review UI show a diff against the incoming content. Absent for 'create'. */
  previousContent?: string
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

export type PromptEntityKind = 'npc' | 'location' | 'item'

/** One filesystem-shaped node in the entity picker tree. A plain folder (organizational only)
 * has `children` and no `entityName`. A leaf note has `entityName` and no `children`. A
 * "folder note" — a file with the same name as its containing folder, e.g.
 * `Elfes Forestiers/Elfes Forestiers.md` — collapses onto the folder node itself: that folder
 * gets `entityName` set (so it's directly selectable, representing that entity) AND `children`
 * (its other contents), with no separate duplicate leaf for the folder-note file itself. */
export interface PromptTreeNode {
  label: string
  entityName?: string
  children?: PromptTreeNode[]
}

/** Available to pick from for the active campaign, shaped like the actual vault folder
 * structure — the full candidate pool, not the current selection. */
export interface PromptCandidates {
  npcs: PromptTreeNode[]
  locations: PromptTreeNode[]
  items: PromptTreeNode[]
}

/** The names currently selected to bias Whisper's transcription toward, by category. */
export interface PromptSelection {
  npcs: string[]
  locations: string[]
  items: string[]
}

export interface TogglePromptEntityRequest {
  kind: PromptEntityKind
  name: string
  selected: boolean
}

/** Replaces an entire category's selection at once — "select all"/"select none" buttons. */
export interface SetPromptCategoryRequest {
  kind: PromptEntityKind
  names: string[]
}

export interface SetMaxPromptTokensRequest {
  maxTokens: number
}

export interface PromptBudget {
  /** Tokens the current selection actually costs (Whisper's own tokenizer, no special tokens). */
  usedTokens: number
  /** Whisper's hard decoder context ceiling — fixed by the model architecture, same for every
   * checkpoint size, not configurable. */
  maxContextTokens: number
  /** Tokens deliberately kept free for the transcribed output itself plus the ~5 special
   * tokens (startofprev/startoftranscript/language/task/notimestamps) every call needs. */
  reservedTokens: number
  /** The ceiling actually in effect for the prompt — NOT the same as `hardCeiling` below, and
   * not always exactly the user's slider preference either: it floors at whatever the current
   * selection costs (usedTokens), so picking a name never gets it silently dropped for sitting
   * under a smaller preferred value. 0 is the exception — an explicit "off" that disables the
   * prompt regardless of selection. Whisper's prompt conditioning has no adjustable "strength",
   * so the slider preference below this floor is the real lever for how much the model leans on
   * the injected vocabulary: smaller = subtler bias, larger = more coverage but more risk of the
   * model inserting/echoing names that weren't actually said. */
  availableTokens: number
  /** maxContextTokens - reservedTokens — the absolute most availableTokens could ever be raised
   * to without risking the hard 448-token ceiling. Not the recommended value, just the max. */
  hardCeiling: number
  /** True only once the selection itself outgrows hardCeiling — availableTokens floors at
   * usedTokens below that point, so this no longer fires just for sitting above the slider's
   * preferred value. */
  overBudget: boolean
}

export type WhisperDeviceOption = 'auto' | 'cpu' | 'dml' | 'cuda'

export interface SettingsView {
  llmApiKey: string
  llmModelId: string
  whisperModelId: string
  whisperDevice: WhisperDeviceOption
  vaultRootPath: string
  vaultWriteMode: 'dryrun' | 'live'
  vaultCliRootPath: string
}

export interface UpdateSettingsRequest {
  llmApiKey?: string
  llmModelId?: string
  whisperModelId?: string
  whisperDevice?: WhisperDeviceOption
  vaultRootPath?: string
  vaultWriteMode?: 'dryrun' | 'live'
  vaultCliRootPath?: string
}

/** A manually-completed mapping for a campaign folder whose shape CampaignDiscovery couldn't
 * auto-recognize (the "novel shape" fallback) — same fields as CampaignProfile minus the ones
 * derived from the folder itself (id/displayName/rootFolder). */
export interface CampaignProfileOverride {
  npcFolder: string
  locationFolder: string
  itemFolder: string | null
  partyFolder: string
  sessionJournalFolder: string
  combatLogSubfolder: string
  interactionSubfolder: string
  language: string
}

export interface CampaignFolderView {
  folderName: string
  rootFolder: string
  recognized: boolean
  /** Recognized without needing an override — false both for still-unrecognized folders and for
   * ones only recognized because of a saved override. */
  autoDetected: boolean
  /** The current effective mapping, if recognized (either auto-detected or via override). */
  profile: CampaignProfileOverride | null
  /** Real subfolders on disk under this campaign's root (depth 3), to populate the editor's
   * dropdowns instead of relying on free-text paths. */
  availableSubfolders: string[]
}

export interface SetCampaignOverrideRequest {
  folderName: string
  override: CampaignProfileOverride
}
