import { contextBridge, ipcRenderer } from 'electron'
import {
  IPC_CHANNELS,
  type TranscribeChunkRequest,
  type TranscribeChunkResult,
  type CampaignOption,
  type StartSessionRequest,
  type SessionStartedInfo,
  type AppendTranscriptRequest,
  type ProposalView,
  type ApproveProposalRequest,
  type ExtractionCycleEvent,
  type PromptCandidates,
  type PromptSelection,
  type PromptBudget,
  type TogglePromptEntityRequest,
  type SetPromptCategoryRequest,
  type SetMaxPromptTokensRequest,
  type SettingsView,
  type UpdateSettingsRequest,
  type CampaignFolderView,
  type SetCampaignOverrideRequest
} from '@shared/types'

const api = {
  transcribeChunk: (request: TranscribeChunkRequest): Promise<TranscribeChunkResult> =>
    ipcRenderer.invoke(IPC_CHANNELS.TRANSCRIBE_CHUNK, request),

  listCampaigns: (): Promise<CampaignOption[]> => ipcRenderer.invoke(IPC_CHANNELS.LIST_CAMPAIGNS),
  startSession: (request: StartSessionRequest): Promise<SessionStartedInfo> =>
    ipcRenderer.invoke(IPC_CHANNELS.START_SESSION, request),
  stopSession: (): Promise<void> => ipcRenderer.invoke(IPC_CHANNELS.STOP_SESSION),
  appendTranscript: (request: AppendTranscriptRequest): Promise<void> =>
    ipcRenderer.invoke(IPC_CHANNELS.APPEND_TRANSCRIPT, request),
  triggerExtraction: (): Promise<void> => ipcRenderer.invoke(IPC_CHANNELS.TRIGGER_EXTRACTION),
  listProposals: (): Promise<ProposalView[]> => ipcRenderer.invoke(IPC_CHANNELS.LIST_PROPOSALS),
  approveProposal: (request: ApproveProposalRequest): Promise<void> =>
    ipcRenderer.invoke(IPC_CHANNELS.APPROVE_PROPOSAL, request),
  rejectProposal: (id: string): Promise<void> => ipcRenderer.invoke(IPC_CHANNELS.REJECT_PROPOSAL, id),

  listPromptCandidates: (): Promise<PromptCandidates> => ipcRenderer.invoke(IPC_CHANNELS.LIST_PROMPT_CANDIDATES),
  getPromptSelection: (): Promise<PromptSelection> => ipcRenderer.invoke(IPC_CHANNELS.GET_PROMPT_SELECTION),
  getPromptBudget: (): Promise<PromptBudget> => ipcRenderer.invoke(IPC_CHANNELS.GET_PROMPT_BUDGET),
  togglePromptEntity: (request: TogglePromptEntityRequest): Promise<PromptBudget> =>
    ipcRenderer.invoke(IPC_CHANNELS.TOGGLE_PROMPT_ENTITY, request),
  setPromptCategory: (request: SetPromptCategoryRequest): Promise<PromptBudget> =>
    ipcRenderer.invoke(IPC_CHANNELS.SET_PROMPT_CATEGORY, request),
  setMaxPromptTokens: (request: SetMaxPromptTokensRequest): Promise<PromptBudget> =>
    ipcRenderer.invoke(IPC_CHANNELS.SET_MAX_PROMPT_TOKENS, request),

  getSettings: (): Promise<SettingsView> => ipcRenderer.invoke(IPC_CHANNELS.GET_SETTINGS),
  updateSettings: (request: UpdateSettingsRequest): Promise<SettingsView> =>
    ipcRenderer.invoke(IPC_CHANNELS.UPDATE_SETTINGS, request),
  listCampaignFolders: (): Promise<CampaignFolderView[]> =>
    ipcRenderer.invoke(IPC_CHANNELS.LIST_CAMPAIGN_FOLDERS),
  setCampaignOverride: (request: SetCampaignOverrideRequest): Promise<CampaignFolderView[]> =>
    ipcRenderer.invoke(IPC_CHANNELS.SET_CAMPAIGN_OVERRIDE, request),
  deleteCampaignOverride: (folderName: string): Promise<CampaignFolderView[]> =>
    ipcRenderer.invoke(IPC_CHANNELS.DELETE_CAMPAIGN_OVERRIDE, folderName),

  onExtractionCycle: (cb: (event: ExtractionCycleEvent) => void): (() => void) => {
    const listener = (_: unknown, payload: ExtractionCycleEvent): void => cb(payload)
    ipcRenderer.on(IPC_CHANNELS.EVENT_EXTRACTION_CYCLE, listener)
    return () => ipcRenderer.removeListener(IPC_CHANNELS.EVENT_EXTRACTION_CYCLE, listener)
  },
  onProposalApplied: (cb: (id: string) => void): (() => void) => {
    const listener = (_: unknown, id: string): void => cb(id)
    ipcRenderer.on(IPC_CHANNELS.EVENT_PROPOSAL_APPLIED, listener)
    return () => ipcRenderer.removeListener(IPC_CHANNELS.EVENT_PROPOSAL_APPLIED, listener)
  },
  onProposalRejected: (cb: (id: string) => void): (() => void) => {
    const listener = (_: unknown, id: string): void => cb(id)
    ipcRenderer.on(IPC_CHANNELS.EVENT_PROPOSAL_REJECTED, listener)
    return () => ipcRenderer.removeListener(IPC_CHANNELS.EVENT_PROPOSAL_REJECTED, listener)
  },
  onSessionError: (cb: (message: string) => void): (() => void) => {
    const listener = (_: unknown, message: string): void => cb(message)
    ipcRenderer.on(IPC_CHANNELS.EVENT_SESSION_ERROR, listener)
    return () => ipcRenderer.removeListener(IPC_CHANNELS.EVENT_SESSION_ERROR, listener)
  }
}

contextBridge.exposeInMainWorld('api', api)

export type Api = typeof api
