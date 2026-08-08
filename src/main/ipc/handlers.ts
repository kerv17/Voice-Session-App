import { ipcMain, type WebContents } from 'electron'
import {
  IPC_CHANNELS,
  type TranscribeChunkRequest,
  type TranscribeChunkResult,
  type StartSessionRequest,
  type SessionStartedInfo,
  type AppendTranscriptRequest,
  type ApproveProposalRequest,
  type ProposalView,
  type CampaignOption,
  type ExtractionCycleEvent,
  type PromptCandidates,
  type PromptSelection,
  type PromptBudget,
  type TogglePromptEntityRequest,
  type SetPromptCategoryRequest,
  type SetMaxPromptTokensRequest
} from '@shared/types'
import type { TranscriptionProvider } from '../transcription/TranscriptionProvider'
import type { PromptVocabulary } from '../transcription/PromptVocabulary'
import type { SessionManager } from '../session/SessionManager'

export function registerIpcHandlers(
  transcriptionProvider: TranscriptionProvider,
  sessionManager: SessionManager,
  promptVocabulary: PromptVocabulary,
  webContents: WebContents
): void {
  ipcMain.handle(
    IPC_CHANNELS.TRANSCRIBE_CHUNK,
    async (_event, request: TranscribeChunkRequest): Promise<TranscribeChunkResult> => {
      const start = performance.now()
      const promptTokenIds = await promptVocabulary.getPromptTokenIds()
      const { text, detectedLanguage, quality } = await transcriptionProvider.transcribe(
        request.samples,
        request.sampleRate,
        { language: request.language, promptTokenIds }
      )
      // A bare echo of one of our own injected context names — Whisper's prompt conditioning
      // does this on segments with little/no real speech (see whisperWorker.ts) — is a
      // hallucination the generic classifier can't know about, since it has no idea what's
      // currently in the prompt.
      const finalQuality = quality === 'normal' && promptVocabulary.isSelectedName(text) ? 'hallucination' : quality
      return { text, detectedLanguage, quality: finalQuality, durationMs: performance.now() - start }
    }
  )

  ipcMain.handle(IPC_CHANNELS.LIST_CAMPAIGNS, async (): Promise<CampaignOption[]> => {
    return sessionManager.listCampaigns()
  })

  ipcMain.handle(
    IPC_CHANNELS.START_SESSION,
    async (_event, request: StartSessionRequest): Promise<SessionStartedInfo> => {
      return sessionManager.start(request.campaignId, request.sessionNumber)
    }
  )

  ipcMain.handle(IPC_CHANNELS.STOP_SESSION, async (): Promise<void> => {
    sessionManager.stop()
  })

  ipcMain.handle(
    IPC_CHANNELS.APPEND_TRANSCRIPT,
    async (_event, request: AppendTranscriptRequest): Promise<void> => {
      sessionManager.appendTranscript(request.text, request.language)
    }
  )

  ipcMain.handle(IPC_CHANNELS.TRIGGER_EXTRACTION, async (): Promise<void> => {
    await sessionManager.triggerExtractionNow()
  })

  ipcMain.handle(IPC_CHANNELS.LIST_PROPOSALS, async (): Promise<ProposalView[]> => {
    return sessionManager.listPendingProposals()
  })

  ipcMain.handle(
    IPC_CHANNELS.APPROVE_PROPOSAL,
    async (_event, request: ApproveProposalRequest): Promise<void> => {
      await sessionManager.approveProposal(request.id, request.editedContent)
    }
  )

  ipcMain.handle(IPC_CHANNELS.REJECT_PROPOSAL, async (_event, id: string): Promise<void> => {
    sessionManager.rejectProposal(id)
  })

  ipcMain.handle(IPC_CHANNELS.LIST_PROMPT_CANDIDATES, async (): Promise<PromptCandidates> => {
    return sessionManager.listPromptCandidates()
  })

  ipcMain.handle(IPC_CHANNELS.GET_PROMPT_SELECTION, async (): Promise<PromptSelection> => {
    return sessionManager.getPromptSelection()
  })

  ipcMain.handle(IPC_CHANNELS.GET_PROMPT_BUDGET, async (): Promise<PromptBudget> => {
    return sessionManager.getPromptBudget()
  })

  ipcMain.handle(
    IPC_CHANNELS.TOGGLE_PROMPT_ENTITY,
    async (_event, request: TogglePromptEntityRequest): Promise<PromptBudget> => {
      return sessionManager.togglePromptEntity(request.kind, request.name, request.selected)
    }
  )

  ipcMain.handle(
    IPC_CHANNELS.SET_PROMPT_CATEGORY,
    async (_event, request: SetPromptCategoryRequest): Promise<PromptBudget> => {
      return sessionManager.setPromptCategorySelection(request.kind, request.names)
    }
  )

  ipcMain.handle(
    IPC_CHANNELS.SET_MAX_PROMPT_TOKENS,
    async (_event, request: SetMaxPromptTokensRequest): Promise<PromptBudget> => {
      return sessionManager.setMaxPromptTokens(request.maxTokens)
    }
  )

  sessionManager.on('proposals', (payload: ExtractionCycleEvent) => {
    webContents.send(IPC_CHANNELS.EVENT_EXTRACTION_CYCLE, payload)
  })
  sessionManager.on('applied', (id: string) => {
    webContents.send(IPC_CHANNELS.EVENT_PROPOSAL_APPLIED, id)
  })
  sessionManager.on('rejected', (id: string) => {
    webContents.send(IPC_CHANNELS.EVENT_PROPOSAL_REJECTED, id)
  })
  sessionManager.on('error', (message: string) => {
    webContents.send(IPC_CHANNELS.EVENT_SESSION_ERROR, message)
  })
}
