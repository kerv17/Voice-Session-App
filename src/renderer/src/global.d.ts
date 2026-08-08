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
  SetMaxPromptTokensRequest
} from '@shared/types'

declare global {
  interface Window {
    api: {
      transcribeChunk: (request: TranscribeChunkRequest) => Promise<TranscribeChunkResult>
      listCampaigns: () => Promise<CampaignOption[]>
      startSession: (request: StartSessionRequest) => Promise<SessionStartedInfo>
      stopSession: () => Promise<void>
      appendTranscript: (request: AppendTranscriptRequest) => Promise<void>
      triggerExtraction: () => Promise<void>
      listProposals: () => Promise<ProposalView[]>
      approveProposal: (request: ApproveProposalRequest) => Promise<void>
      rejectProposal: (id: string) => Promise<void>
      listPromptCandidates: () => Promise<PromptCandidates>
      getPromptSelection: () => Promise<PromptSelection>
      getPromptBudget: () => Promise<PromptBudget>
      togglePromptEntity: (request: TogglePromptEntityRequest) => Promise<PromptBudget>
      setPromptCategory: (request: SetPromptCategoryRequest) => Promise<PromptBudget>
      setMaxPromptTokens: (request: SetMaxPromptTokensRequest) => Promise<PromptBudget>
      onExtractionCycle: (cb: (event: ExtractionCycleEvent) => void) => () => void
      onProposalApplied: (cb: (id: string) => void) => () => void
      onProposalRejected: (cb: (id: string) => void) => () => void
      onSessionError: (cb: (message: string) => void) => () => void
    }
  }
}
