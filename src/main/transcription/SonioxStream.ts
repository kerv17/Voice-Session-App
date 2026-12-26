import { EventEmitter } from 'node:events'
import type { SpeakerTurn } from './DeepgramStream'

export type SonioxLanguageMode = 'multi' | 'fr' | 'en'

export interface SonioxStreamOptions {
  apiKey: string
  /** 'multi' hints French and English together — Soniox switches between them mid-sentence. */
  language: SonioxLanguageMode
  sampleRate: number
  /** Names and spell/item terms to bias recognition toward (Soniox "context.terms"). */
  terms: string[]
  model?: string
}

export interface SonioxToken {
  text: string
  start_ms?: number
  end_ms?: number
  is_final?: boolean
  speaker?: string
  language?: string
}

/** Soniox marks a detected end of utterance with this special final token. */
const END_TOKEN = '<end>'

export const MAX_SONIOX_TERMS = 300

export function buildSonioxConfig(opts: SonioxStreamOptions): Record<string, unknown> {
  const hints = opts.language === 'multi' ? ['fr', 'en'] : [opts.language]
  return {
    model: opts.model ?? 'stt-rt-v6',
    audio_format: 'pcm_s16le',
    sample_rate: opts.sampleRate,
    num_channels: 1,
    language_hints: hints,
    enable_language_identification: opts.language === 'multi',
    enable_speaker_diarization: true,
    enable_endpoint_detection: true,
    context: {
      general: [
        { key: 'domain', value: 'Tabletop role-playing game (Dungeons & Dragons 5e)' },
        { key: 'setting', value: 'Players speak French; spell, monster and item names are often said in English' }
      ],
      terms: opts.terms.slice(0, MAX_SONIOX_TERMS)
    }
  }
}

/** Soniox speakers are "1", "2", … — mapped to 0-based numbers so they line up with the
 * "Locuteur N" labels used for Deepgram. */
export function sonioxSpeakerId(speaker: string | undefined): number | null {
  if (speaker === undefined) return null
  const n = Number.parseInt(speaker, 10)
  return Number.isFinite(n) ? n - 1 : null
}

/**
 * Collects final tokens into speaker turns. A turn closes when the speaker changes or Soniox
 * signals an end of utterance; tokens carry their own spacing, so text is joined as-is.
 */
export class SonioxTurnAssembler {
  private tokens: SonioxToken[] = []

  /** Feeds the final tokens of one response; returns the turns that closed. */
  push(finalTokens: SonioxToken[]): SpeakerTurn[] {
    const closed: SpeakerTurn[] = []
    for (const token of finalTokens) {
      if (token.text === END_TOKEN) {
        const turn = this.flush()
        if (turn) closed.push(turn)
        continue
      }
      const current = this.tokens[0]
      if (current && sonioxSpeakerId(current.speaker) !== sonioxSpeakerId(token.speaker)) {
        const turn = this.flush()
        if (turn) closed.push(turn)
      }
      this.tokens.push(token)
    }
    return closed
  }

  /** Text of final tokens not yet closed into a turn (shown as in-progress). */
  pendingText(): string {
    return this.tokens.map((t) => t.text).join('')
  }

  flush(): SpeakerTurn | null {
    const tokens = this.tokens
    this.tokens = []
    const text = tokens.map((t) => t.text).join('').trim()
    if (!text) return null
    return {
      speaker: sonioxSpeakerId(tokens[0].speaker),
      text,
      start: (tokens[0].start_ms ?? 0) / 1000,
      end: (tokens[tokens.length - 1].end_ms ?? tokens[tokens.length - 1].start_ms ?? 0) / 1000
    }
  }
}

interface SonioxResponse {
  tokens?: SonioxToken[]
  finished?: boolean
  error_code?: number
  error_type?: string
  error_message?: string
}

/**
 * Live connection to Soniox's real-time API, with the same events as DeepgramStream:
 *   'turn' (SpeakerTurn & { connectionOffsetMs }), 'interim' (text), 'error' (Error), 'reconnected'.
 */
export class SonioxStream extends EventEmitter {
  private ws: WebSocket | null = null
  private keepAlive: NodeJS.Timeout | null = null
  private closing = false
  private startedAt = 0
  private connectionOffsetMs = 0
  private reconnectAttempts = 0
  private assembler = new SonioxTurnAssembler()
  private finishedResolve: (() => void) | null = null

  constructor(private readonly opts: SonioxStreamOptions) {
    super()
  }

  async start(): Promise<void> {
    this.startedAt = Date.now()
    this.closing = false
    await this.connect()
  }

  private connect(): Promise<void> {
    return new Promise((resolve, reject) => {
      // Soniox takes the key as a subprotocol pair: ["soniox-api-key", <key>].
      const ws = new WebSocket('wss://stt-rt.soniox.com/transcribe-websocket', ['soniox-api-key', this.opts.apiKey])
      ws.binaryType = 'arraybuffer'
      let opened = false

      ws.addEventListener('open', () => {
        opened = true
        ws.send(JSON.stringify(buildSonioxConfig(this.opts)))
        this.ws = ws
        this.assembler = new SonioxTurnAssembler()
        this.connectionOffsetMs = Date.now() - this.startedAt
        this.reconnectAttempts = 0
        this.keepAlive = setInterval(() => this.sendJson({ type: 'keepalive' }), 10_000)
        resolve()
      })
      ws.addEventListener('message', (event) => this.onMessage(event.data))
      ws.addEventListener('error', () => {
        if (!opened) reject(new Error('Could not connect to Soniox (check the API key and network)'))
      })
      ws.addEventListener('close', (event) => {
        if (this.keepAlive) clearInterval(this.keepAlive)
        this.keepAlive = null
        this.ws = null
        this.emitTurn(this.assembler.flush())
        this.finishedResolve?.()
        if (!opened) {
          reject(new Error(`Soniox refused the connection (code ${event.code}${event.reason ? `: ${event.reason}` : ''})`))
          return
        }
        if (!this.closing) void this.reconnect(event.code, event.reason)
      })
    })
  }

  private async reconnect(code: number, reason: string): Promise<void> {
    if (this.reconnectAttempts >= 5) {
      this.emit('error', new Error(`Soniox connection lost (code ${code}${reason ? `: ${reason}` : ''}) — gave up after 5 retries`))
      return
    }
    this.reconnectAttempts += 1
    await new Promise((r) => setTimeout(r, 500 * this.reconnectAttempts))
    if (this.closing) return
    try {
      await this.connect()
      this.emit('reconnected')
    } catch {
      await this.reconnect(code, reason)
    }
  }

  private onMessage(data: unknown): void {
    if (typeof data !== 'string') return
    let msg: SonioxResponse
    try {
      msg = JSON.parse(data)
    } catch {
      return
    }
    if (msg.error_code) {
      this.closing = true // the server closes after an error; retrying a bad config won't help
      this.emit('error', new Error(`Soniox error ${msg.error_code}: ${msg.error_message ?? msg.error_type ?? 'unknown'}`))
      return
    }
    const tokens = msg.tokens ?? []
    const finals = tokens.filter((t) => t.is_final)
    const interim = tokens.filter((t) => !t.is_final && t.text !== END_TOKEN)
    for (const turn of this.assembler.push(finals)) this.emitTurn(turn)
    const preview = (this.assembler.pendingText() + interim.map((t) => t.text).join('')).trim()
    if (preview) this.emit('interim', preview)
    if (msg.finished) this.finishedResolve?.()
  }

  private emitTurn(turn: ReturnType<SonioxTurnAssembler['flush']>): void {
    if (turn) this.emit('turn', { ...turn, connectionOffsetMs: this.connectionOffsetMs })
  }

  sendAudio(pcm: ArrayBuffer | Uint8Array): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) this.ws.send(pcm)
  }

  private sendJson(obj: unknown): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(obj))
  }

  /** Sends the end-of-audio signal (an empty text frame) and waits for the last results. */
  async stop(): Promise<void> {
    this.closing = true
    const ws = this.ws
    if (!ws) return
    await new Promise<void>((resolve) => {
      const timer = setTimeout(() => {
        ws.close()
        resolve()
      }, 5000)
      this.finishedResolve = () => {
        clearTimeout(timer)
        resolve()
      }
      ws.send('')
    })
    this.finishedResolve = null
    this.emitTurn(this.assembler.flush())
  }
}
