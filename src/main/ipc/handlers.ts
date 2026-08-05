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
  type ExtractionCycleEvent
} from '@shared/types'
import type { TranscriptionProvider } from '../transcription/TranscriptionProvider'
import type { SessionManager } from '../session/SessionManager'

export function registerIpcHandlers(
  transcriptionProvider: TranscriptionProvider,
  sessionManager: SessionManager,
  webContents: WebContents
): void {
  ipcMain.handle(
    IPC_CHANNELS.TRANSCRIBE_CHUNK,
    async (_event, request: TranscribeChunkRequest): Promise<TranscribeChunkResult> => {
      const start = performance.now()
      const { text, detectedLanguage, quality } = await transcriptionProvider.transcribe(
        request.samples,
        request.sampleRate,
        { language: request.language }
      )
      return { text, detectedLanguage, quality, durationMs: performance.now() - start }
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
