import { EventEmitter } from 'node:events'

export type DeepgramLanguage = 'multi' | 'fr' | 'en'

export interface DeepgramStreamOptions {
  apiKey: string
  /** 'multi' = Nova-3 code-switching (French speech with English spell names mid-sentence). */
  language: DeepgramLanguage
  sampleRate: number
  /** Proper nouns/spell names to bias recognition toward (Nova-3 keyterm prompting). Deepgram
   * caps the total at roughly 500 tokens, so callers should pass the most useful ones first. */
  keyterms: string[]
  model?: string
}

export interface DeepgramWord {
  word: string
  punctuated_word?: string
  start: number
  end: number
  speaker?: number
}

/** One speaker turn from a final Deepgram result. Times are seconds since the stream opened. */
export interface SpeakerTurn {
  speaker: number | null
  text: string
  start: number
  end: number
}

/** Max keyterms we send — Deepgram's documented budget is ~500 tokens (~100 words). */
export const MAX_KEYTERMS = 100

/**
 * Splits a final result's words into consecutive same-speaker turns. Deepgram diarizes per word,
 * so one "final" chunk can contain the end of one person's sentence and the start of another's.
 */
export function groupWordsBySpeaker(words: DeepgramWord[]): SpeakerTurn[] {
  const turns: SpeakerTurn[] = []
  for (const w of words) {
    const speaker = typeof w.speaker === 'number' ? w.speaker : null
    const token = w.punctuated_word ?? w.word
    const last = turns[turns.length - 1]
    if (last && last.speaker === speaker) {
      last.text += ` ${token}`
      last.end = w.end
    } else {
      turns.push({ speaker, text: token, start: w.start, end: w.end })
    }
  }
  return turns
}

/** De-duplicates, trims, and caps the keyterm list, keeping caller order (most important first). */
export function prepareKeyterms(terms: string[], max = MAX_KEYTERMS): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const raw of terms) {
    const t = raw.trim()
    if (!t || seen.has(t.toLowerCase())) continue
    seen.add(t.toLowerCase())
    out.push(t)
    if (out.length >= max) break
  }
  return out
}

export function buildDeepgramUrl(opts: DeepgramStreamOptions): string {
  const params = new URLSearchParams({
    model: opts.model ?? 'nova-3',
    language: opts.language,
    encoding: 'linear16',
    sample_rate: String(opts.sampleRate),
    channels: '1',
    diarize: 'true',
    punctuate: 'true',
    smart_format: 'true',
    interim_results: 'true',
    utterance_end_ms: '1000',
    // Deepgram recommends 100ms endpointing for code-switching streams.
    endpointing: opts.language === 'multi' ? '100' : '300'
  })
  for (const term of prepareKeyterms(opts.keyterms)) params.append('keyterm', term)
  return `wss://api.deepgram.com/v1/listen?${params.toString()}`
}

interface DeepgramResultsMessage {
  type: 'Results'
  is_final?: boolean
  start?: number
  channel?: { alternatives?: { transcript?: string; words?: DeepgramWord[] }[] }
}

/**
 * Live connection to Deepgram's streaming API. Emits:
 *   'turn'    (SpeakerTurn & { connectionOffsetMs: number }) — final text, one per speaker turn
 *   'interim' (text: string)  — in-progress text for display only
 *   'error'   (Error)
 *   'reconnected' ()          — speaker numbers may restart after this
 *
 * Deepgram's word timings restart at 0 on each connection; connectionOffsetMs is how long after
 * start() the current connection opened, so callers can place turns on one session timeline.
 */
export class DeepgramStream extends EventEmitter {
  private ws: WebSocket | null = null
  private keepAlive: NodeJS.Timeout | null = null
  private closing = false
  private startedAt = 0
  private connectionOffsetMs = 0
  private reconnectAttempts = 0

  constructor(private readonly opts: DeepgramStreamOptions) {
    super()
  }

  async start(): Promise<void> {
    this.startedAt = Date.now()
    this.closing = false
    await this.connect()
  }

  private connect(): Promise<void> {
    return new Promise((resolve, reject) => {
      // Node's built-in WebSocket can't set an Authorization header; Deepgram accepts the key as
      // the "token" subprotocol instead.
      const ws = new WebSocket(buildDeepgramUrl(this.opts), ['token', this.opts.apiKey])
      ws.binaryType = 'arraybuffer'
      let opened = false

      ws.addEventListener('open', () => {
        opened = true
        this.ws = ws
        this.connectionOffsetMs = Date.now() - this.startedAt
        this.reconnectAttempts = 0
        // Deepgram closes idle streams after ~10s without audio; KeepAlive covers pauses.
        this.keepAlive = setInterval(() => this.sendJson({ type: 'KeepAlive' }), 5000)
        resolve()
      })
      ws.addEventListener('message', (event) => this.onMessage(event.data))
      ws.addEventListener('error', () => {
        if (!opened) reject(new Error('Could not connect to Deepgram (check the API key and network)'))
      })
      ws.addEventListener('close', (event) => {
        if (this.keepAlive) clearInterval(this.keepAlive)
        this.keepAlive = null
        this.ws = null
        if (!opened) {
          reject(new Error(`Deepgram refused the connection (code ${event.code}${event.reason ? `: ${event.reason}` : ''})`))
          return
        }
        if (!this.closing) void this.reconnect(event.code, event.reason)
      })
    })
  }

  private async reconnect(code: number, reason: string): Promise<void> {
    if (this.reconnectAttempts >= 5) {
      this.emit('error', new Error(`Deepgram connection lost (code ${code}${reason ? `: ${reason}` : ''}) — gave up after 5 retries`))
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
    let msg: DeepgramResultsMessage
    try {
      msg = JSON.parse(data)
    } catch {
      return
    }
    if (msg.type !== 'Results') return
    const alt = msg.channel?.alternatives?.[0]
    if (!alt) return
    if (!msg.is_final) {
      if (alt.transcript) this.emit('interim', alt.transcript)
      return
    }
    for (const turn of groupWordsBySpeaker(alt.words ?? [])) {
      this.emit('turn', { ...turn, connectionOffsetMs: this.connectionOffsetMs })
    }
  }

  /** Raw linear16 PCM at the sample rate given in the options. Dropped while reconnecting. */
  sendAudio(pcm: ArrayBuffer | Uint8Array): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) this.ws.send(pcm)
  }

  private sendJson(obj: unknown): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(obj))
  }

  /** Asks Deepgram to flush its last results, then closes. */
  async stop(): Promise<void> {
    this.closing = true
    const ws = this.ws
    if (!ws) return
    await new Promise<void>((resolve) => {
      const timer = setTimeout(() => {
        ws.close()
        resolve()
      }, 3000)
      ws.addEventListener('close', () => {
        clearTimeout(timer)
        resolve()
      })
      this.sendJson({ type: 'CloseStream' })
    })
  }
}
