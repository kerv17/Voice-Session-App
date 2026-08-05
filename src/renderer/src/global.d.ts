import type {
  TranscribeChunkRequest,
  TranscribeChunkResult,
  CampaignOption,
  StartSessionRequest,
  SessionStartedInfo,
  AppendTranscriptRequest,
  ProposalView,
  ApproveProposalRequest,
  ExtractionCycleEvent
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
      onExtractionCycle: (cb: (event: ExtractionCycleEvent) => void) => () => void
      onProposalApplied: (cb: (id: string) => void) => () => void
      onProposalRejected: (cb: (id: string) => void) => () => void
      onSessionError: (cb: (message: string) => void) => () => void
    }
  }
}
