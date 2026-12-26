import type {
  TranscribeChunkRequest,
  TranscribeChunkResult,
  CampaignOption,
  StartSessionRequest,
  SessionStartedInfo,
  AppendTranscriptRequest,
  ProposalView,
  ApproveProposalRequest,
  ExtractionCycleEvent,
  PromptCandidates,
  PromptSelection,
  PromptBudget,
  TogglePromptEntityRequest,
  SetPromptCategoryRequest,
  SetMaxPromptTokensRequest,
  SettingsView,
  UpdateSettingsRequest,
  CampaignFolderView,
  SetCampaignOverrideRequest,
  StartLiveStreamRequest,
  SetSpeakerLabelRequest,
  SpeakerView,
  LiveTurnEvent,
  UnreviewedWork,
  RecordingChunk
} from '@shared/types'

declare global {
  interface Window {
    api: {
      transcribeChunk: (request: TranscribeChunkRequest) => Promise<TranscribeChunkResult>
      listCampaigns: () => Promise<CampaignOption[]>
      startSession: (request: StartSessionRequest) => Promise<SessionStartedInfo>
      stopSession: () => Promise<void>
      getUnreviewedWork: () => Promise<UnreviewedWork>
      appendTranscript: (request: AppendTranscriptRequest) => Promise<void>
      triggerExtraction: () => Promise<void>
      generateRecap: () => Promise<ProposalView>
      streamStart: (request: StartLiveStreamRequest) => Promise<{ keyterms: string[] }>
      streamAudio: (pcm: ArrayBuffer) => void
      recordAudio: (chunk: RecordingChunk) => void
      streamStop: () => Promise<void>
      listSpeakers: () => Promise<SpeakerView[]>
      setSpeakerLabel: (request: SetSpeakerLabelRequest) => Promise<SpeakerView[]>
      listParty: () => Promise<string[]>
      onLiveTurn: (cb: (event: LiveTurnEvent) => void) => () => void
      onLiveInterim: (cb: (text: string) => void) => () => void
      listProposals: () => Promise<ProposalView[]>
      approveProposal: (request: ApproveProposalRequest) => Promise<void>
      rejectProposal: (id: string) => Promise<void>
      listPromptCandidates: () => Promise<PromptCandidates>
      getPromptSelection: () => Promise<PromptSelection>
      getPromptBudget: () => Promise<PromptBudget>
      togglePromptEntity: (request: TogglePromptEntityRequest) => Promise<PromptBudget>
      setPromptCategory: (request: SetPromptCategoryRequest) => Promise<PromptBudget>
      setMaxPromptTokens: (request: SetMaxPromptTokensRequest) => Promise<PromptBudget>
      getSettings: () => Promise<SettingsView>
      updateSettings: (request: UpdateSettingsRequest) => Promise<SettingsView>
      listCampaignFolders: () => Promise<CampaignFolderView[]>
      setCampaignOverride: (request: SetCampaignOverrideRequest) => Promise<CampaignFolderView[]>
      deleteCampaignOverride: (folderName: string) => Promise<CampaignFolderView[]>
      onExtractionCycle: (cb: (event: ExtractionCycleEvent) => void) => () => void
      onProposalApplied: (cb: (id: string) => void) => () => void
      onProposalRejected: (cb: (id: string) => void) => () => void
      onSessionError: (cb: (message: string) => void) => () => void
    }
  }
}
