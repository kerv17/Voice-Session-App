import type { WebContents } from 'electron'
import { IPC_CHANNELS, type LiveTurnEvent } from '@shared/types'
import type { SessionManager } from '../session/SessionManager'
import type { SettingsStore } from '../config/SettingsStore'
import { DeepgramStream, prepareKeyterms, type SpeakerTurn } from './DeepgramStream'
import { SonioxStream, MAX_SONIOX_TERMS } from './SonioxStream'

type LiveStream = DeepgramStream | SonioxStream

/**
 * Owns the cloud transcription connection (Deepgram or Soniox) for the active session: the renderer streams raw PCM in, finished
 * speaker turns go straight into the SessionManager (transcript note + extraction buffer) and are
 * echoed to the renderer for display. Nothing here touches the local Whisper path.
 */
export class LiveStreamController {
  private stream: LiveStream | null = null
  private stopping: Promise<void> | null = null

  constructor(
    private readonly sessionManager: SessionManager,
    private readonly settings: SettingsStore,
    private readonly webContents: WebContents
  ) {}

  isRunning(): boolean {
    return this.stream !== null
  }

  async start(sampleRate: number): Promise<{ keyterms: string[] }> {
    if (this.stream) await this.stop()
    if (!this.sessionManager.isRecording()) throw new Error('Start a session before streaming audio')
    const config = this.settings.getTranscriptionConfig()
    let stream: LiveStream
    let keyterms: string[]
    if (config.provider === 'soniox') {
      if (!config.sonioxApiKey) throw new Error('No Soniox API key — add one in Settings')
      // Soniox allows a longer term list than Deepgram's ~100-word budget.
      keyterms = prepareKeyterms(await this.sessionManager.buildKeyterms(MAX_SONIOX_TERMS), MAX_SONIOX_TERMS)
      stream = new SonioxStream({ apiKey: config.sonioxApiKey, language: config.deepgramLanguage, sampleRate, terms: keyterms })
    } else {
      if (!config.deepgramApiKey) throw new Error('No Deepgram API key — add one in Settings')
      keyterms = await this.sessionManager.buildKeyterms()
      stream = new DeepgramStream({ apiKey: config.deepgramApiKey, language: config.deepgramLanguage, sampleRate, keyterms })
    }
    const providerName = config.provider === 'soniox' ? 'Soniox' : 'Deepgram'
    const streamStartOffsetMs = this.sessionManager.elapsedMs()

    stream.on('turn', (turn: SpeakerTurn & { connectionOffsetMs: number }) => {
      const offsetMs = Math.round(streamStartOffsetMs + turn.connectionOffsetMs + turn.start * 1000)
      const recorded = this.sessionManager.appendDiarizedTurn(turn.text, turn.speaker, offsetMs)
      if (!recorded) return
      const event: LiveTurnEvent = { text: recorded.text, speaker: recorded.speaker, offsetMs }
      this.send(IPC_CHANNELS.EVENT_LIVE_TURN, event)
    })
    stream.on('interim', (text: string) => this.send(IPC_CHANNELS.EVENT_LIVE_INTERIM, text))
    stream.on('reconnected', () =>
      this.send(
        IPC_CHANNELS.EVENT_SESSION_ERROR,
        `${providerName} reconnected after a network drop. Speaker numbers may have changed: check the speaker names.`
      )
    )
    stream.on('error', (err: Error) => this.send(IPC_CHANNELS.EVENT_SESSION_ERROR, err.message))

    await stream.start()
    this.stream = stream
    return { keyterms }
  }

  sendAudio(pcm: ArrayBuffer | Uint8Array): void {
    this.stream?.sendAudio(pcm)
  }

  /** Waits for the provider's last results. Safe to call again while that's in progress: every
   * caller waits, so nobody closes the session before the last words have been recorded. */
  async stop(): Promise<void> {
    if (this.stopping) return this.stopping
    const stream = this.stream
    this.stream = null
    if (!stream) return
    this.stopping = stream.stop().finally(() => {
      this.stopping = null
    })
    return this.stopping
  }

  private send(channel: string, payload: unknown): void {
    if (!this.webContents.isDestroyed()) this.webContents.send(channel, payload)
  }
}
