import { join } from 'node:path'
import { app, ipcMain, type WebContents } from 'electron'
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
  type SetMaxPromptTokensRequest,
  type SettingsView,
  type UpdateSettingsRequest,
  type CampaignFolderView,
  type SetCampaignOverrideRequest,
  type StartLiveStreamRequest,
  type SetSpeakerLabelRequest,
  type SpeakerView,
  type UnreviewedWork,
  type RecordingChunk
} from '@shared/types'
import { LiveStreamController } from '../transcription/LiveStreamController'
import type { LocalWhisperProvider } from '../transcription/LocalWhisperProvider'
import type { PromptVocabulary } from '../transcription/PromptVocabulary'
import type { SessionManager } from '../session/SessionManager'
import { SessionAudioRecorder, recordingPath } from '../session/SessionAudioRecorder'
import type { SettingsStore } from '../config/SettingsStore'
import { GeminiProvider } from '../llm/GeminiProvider'
import { UnconfiguredLLMProvider } from '../llm/UnconfiguredLLMProvider'

export function registerIpcHandlers(
  transcriptionProvider: LocalWhisperProvider,
  sessionManager: SessionManager,
  promptVocabulary: PromptVocabulary,
  webContents: WebContents,
  settingsStore: SettingsStore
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

  const liveStream = new LiveStreamController(sessionManager, settingsStore, webContents)

  ipcMain.handle(IPC_CHANNELS.STREAM_START, async (_event, request: StartLiveStreamRequest) => {
    return liveStream.start(request.sampleRate)
  })
  ipcMain.on(IPC_CHANNELS.STREAM_AUDIO, (_event, pcm: ArrayBuffer | Uint8Array) => {
    liveStream.sendAudio(pcm)
  })
  ipcMain.handle(IPC_CHANNELS.STREAM_STOP, async (): Promise<void> => {
    await liveStream.stop()
  })
  ipcMain.handle(IPC_CHANNELS.LIST_SPEAKERS, async (): Promise<SpeakerView[]> => sessionManager.listSpeakers())
  ipcMain.handle(
    IPC_CHANNELS.SET_SPEAKER_LABEL,
    async (_event, request: SetSpeakerLabelRequest): Promise<SpeakerView[]> =>
      sessionManager.setSpeakerLabel(request.speakerId, request.label)
  )
  ipcMain.handle(IPC_CHANNELS.LIST_PARTY, async (): Promise<string[]> => sessionManager.listPartyMembers())

  ipcMain.handle(IPC_CHANNELS.LIST_CAMPAIGNS, async (): Promise<CampaignOption[]> => {
    return sessionManager.listCampaigns()
  })

  // Kept in the app's own data folder: the vault may be synced, and dry-run output is temporary.
  const recordingsFolder = join(app.getPath('userData'), 'recordings')
  let recorder: SessionAudioRecorder | null = null
  const closeRecorder = async (): Promise<void> => {
    const closing = recorder
    recorder = null
    await closing?.close()
  }
  ipcMain.on(IPC_CHANNELS.RECORD_AUDIO, (_event, chunk: RecordingChunk) => {
    recorder?.write(chunk.pcm, chunk.endedAtMs)
  })

  ipcMain.handle(
    IPC_CHANNELS.START_SESSION,
    async (_event, request: StartSessionRequest): Promise<SessionStartedInfo> => {
      const info = await sessionManager.start(request.campaignId, request.sessionNumber, request.discardUnreviewed)
      const startedAtMs = Date.now() - sessionManager.elapsedMs()
      await closeRecorder()
      recorder = new SessionAudioRecorder(
        recordingPath(recordingsFolder, info.campaignId, info.sessionNumber, new Date(startedAtMs)),
        startedAtMs,
        (err) => {
          if (webContents.isDestroyed()) return
          webContents.send(IPC_CHANNELS.EVENT_SESSION_ERROR, `The session audio is not being saved: ${err.message}`)
        }
      )
      return { ...info, recordingPath: recorder.path }
    }
  )

  ipcMain.handle(IPC_CHANNELS.STOP_SESSION, async (): Promise<void> => {
    await closeRecorder()
    // Let the provider flush its last words into the session before the final extraction runs.
    await liveStream.stop()
    await sessionManager.stop()
  })

  ipcMain.handle(IPC_CHANNELS.GET_UNREVIEWED_WORK, async (): Promise<UnreviewedWork> => {
    return sessionManager.unreviewedWork()
  })

  ipcMain.handle(
    IPC_CHANNELS.APPEND_TRANSCRIPT,
    async (_event, request: AppendTranscriptRequest): Promise<void> => {
      sessionManager.appendTranscript(request.text, request.language, request.speaker ?? null, request.offsetMs)
    }
  )

  ipcMain.handle(IPC_CHANNELS.TRIGGER_EXTRACTION, async (): Promise<void> => {
    await sessionManager.triggerExtractionNow()
  })

  ipcMain.handle(IPC_CHANNELS.GENERATE_RECAP, async (): Promise<ProposalView> => {
    return sessionManager.generateRecap()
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

  ipcMain.handle(IPC_CHANNELS.GET_SETTINGS, async (): Promise<SettingsView> => {
    return settingsStore.toView()
  })

  ipcMain.handle(
    IPC_CHANNELS.UPDATE_SETTINGS,
    async (_event, request: UpdateSettingsRequest): Promise<SettingsView> => {
      if (request.llmApiKey !== undefined || request.llmModelId !== undefined) {
        const current = settingsStore.getLLMConfig()
        const apiKey = request.llmApiKey ?? current.apiKey
        const modelId = request.llmModelId ?? current.modelId
        settingsStore.setLLMConfig(apiKey, modelId)
        try {
          sessionManager.setLLMProvider(new GeminiProvider(apiKey, modelId))
        } catch (err) {
          sessionManager.setLLMProvider(new UnconfiguredLLMProvider((err as Error).message))
        }
      }

      if (
        request.transcriptionProvider !== undefined ||
        request.deepgramApiKey !== undefined ||
        request.deepgramLanguage !== undefined ||
        request.sonioxApiKey !== undefined
      ) {
        settingsStore.setTranscriptionConfig({
          provider: request.transcriptionProvider,
          deepgramApiKey: request.deepgramApiKey,
          deepgramLanguage: request.deepgramLanguage,
          sonioxApiKey: request.sonioxApiKey
        })
      }

      if (request.mechanicsGroups !== undefined || request.transcriptCleanup !== undefined) {
        settingsStore.setVocabularyConfig({
          mechanicsGroups: request.mechanicsGroups?.map((g) => ({
            ...g,
            name: g.name.trim() || 'Untitled',
            terms: g.terms.map((t) => t.trim()).filter(Boolean)
          })),
          transcriptCleanup: request.transcriptCleanup
        })
        const vocab = settingsStore.getVocabularyConfig()
        sessionManager.setMechanicsTerms(settingsStore.getEnabledMechanicsTerms())
        sessionManager.setCleanupEnabled(vocab.transcriptCleanup)
      }

      if (request.whisperModelId !== undefined || request.whisperDevice !== undefined) {
        const current = settingsStore.getWhisperConfig()
        const modelId = request.whisperModelId ?? current.modelId
        const device = request.whisperDevice ?? current.device
        settingsStore.setWhisperConfig(modelId, device)
        transcriptionProvider.setModel(modelId, device)
        promptVocabulary.setModel(modelId)
      }

      if (request.vaultRootPath !== undefined || request.vaultWriteMode !== undefined || request.vaultCliRootPath !== undefined) {
        settingsStore.setVaultConfig({
          vaultRootPath: request.vaultRootPath,
          writeMode: request.vaultWriteMode,
          cliRootPath: request.vaultCliRootPath
        })
        sessionManager.updateVaultConfig(settingsStore.getVaultConfig())
      }

      return settingsStore.toView()
    }
  )

  ipcMain.handle(IPC_CHANNELS.LIST_CAMPAIGN_FOLDERS, async (): Promise<CampaignFolderView[]> => {
    return sessionManager.listCampaignFolders()
  })

  ipcMain.handle(
    IPC_CHANNELS.SET_CAMPAIGN_OVERRIDE,
    async (_event, request: SetCampaignOverrideRequest): Promise<CampaignFolderView[]> => {
      settingsStore.setCampaignOverride(request.folderName, request.override)
      sessionManager.setCampaignOverrides(settingsStore.getCampaignOverrides())
      return sessionManager.listCampaignFolders()
    }
  )

  ipcMain.handle(
    IPC_CHANNELS.DELETE_CAMPAIGN_OVERRIDE,
    async (_event, folderName: string): Promise<CampaignFolderView[]> => {
      settingsStore.deleteCampaignOverride(folderName)
      sessionManager.setCampaignOverrides(settingsStore.getCampaignOverrides())
      return sessionManager.listCampaignFolders()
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
