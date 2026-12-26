import { appendFile, mkdir, readFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { atomicWriteFile } from '../vault/atomicWrite'

export interface TranscriptEntry {
  text: string
  /** Display label for who spoke, e.g. "Kenji" or "MJ". Null when unknown (local Whisper has no
   * diarization). */
  speaker: string | null
  /** Diarization speaker number from the streaming provider, when there is one — lets a later
   * rename ("Locuteur 2" -> "Kenji") relabel lines already written. */
  speakerId?: number | null
  /** Milliseconds since the session started. */
  offsetMs: number
}

export function formatOffset(offsetMs: number): string {
  const totalSeconds = Math.max(0, Math.floor(offsetMs / 1000))
  const h = Math.floor(totalSeconds / 3600)
  const m = Math.floor((totalSeconds % 3600) / 60)
  const s = totalSeconds % 60
  return [h, m, s].map((n) => String(n).padStart(2, '0')).join(':')
}

/** One transcript line as it is written to the note and fed to the LLM. */
export function formatTranscriptLine(entry: TranscriptEntry): string {
  const text = entry.text.trim()
  const time = `[${formatOffset(entry.offsetMs)}]`
  return entry.speaker ? `${time} **${entry.speaker} :** ${text}` : `${time} ${text}`
}

export function transcriptNotePath(campaignRootAbsolute: string, sessionJournalFolder: string, sessionNumber: number): string {
  return join(campaignRootAbsolute, sessionJournalFolder, 'Transcriptions', `Session ${sessionNumber} - Transcription.md`)
}

/**
 * Persists the full, raw session transcript as it arrives — append-only, one line per segment —
 * so nothing is lost if the app crashes mid-session, and the DM keeps a verbatim record next to
 * the journal. Unlike the extracted notes this is not a proposal: it's a raw log, so it's written
 * straight into the working root (which is still the dry-run copy unless live mode is on).
 *
 * Writes are serialized through one promise chain so lines never interleave out of order.
 */
export class SessionTranscriptLog {
  private chain: Promise<void> = Promise.resolve()
  private initialized = false
  /** File content from an earlier run of the same session (app restarted mid-game), kept so a
   * full rewrite (after a speaker rename) never drops it. */
  private prefix = ''
  readonly entries: TranscriptEntry[] = []

  constructor(
    readonly path: string,
    private readonly sessionNumber: number,
    private readonly startedAt: Date = new Date()
  ) {}

  append(entry: TranscriptEntry): Promise<void> {
    if (entry.text.trim().length === 0) return this.chain
    this.entries.push(entry)
    const line = formatTranscriptLine(entry)
    return this.enqueue(async () => {
      await this.init()
      await appendFile(this.path, `${line}\n\n`, 'utf-8')
    })
  }

  /** Re-labels every line from a diarized speaker and rewrites the file, so an early
   * "Locuteur 2" becomes "Kenji" everywhere once the DM names them. */
  relabel(speakerId: number, label: string): Promise<void> {
    let changed = false
    for (const e of this.entries) {
      if (e.speakerId === speakerId && e.speaker !== label) {
        e.speaker = label
        changed = true
      }
    }
    if (!changed) return this.chain
    return this.enqueue(async () => {
      await this.init()
      await atomicWriteFile(this.path, this.render())
    })
  }

  /** Waits for every pending write — call before reading the file back or ending the session. */
  flush(): Promise<void> {
    return this.chain
  }

  private enqueue(task: () => Promise<void>): Promise<void> {
    this.chain = this.chain.then(task).catch((err) => {
      // Keep the chain alive for later lines even if one write failed.
      console.error('SessionTranscriptLog: write failed', err)
    })
    return this.chain
  }

  private header(): string {
    const date = this.startedAt.toISOString().slice(0, 10)
    return `---\nsession: ${this.sessionNumber}\ndate: ${date}\ntags: [transcription]\n---\n# Session ${this.sessionNumber} - Transcription\n\n`
  }

  private render(): string {
    const body = this.entries.map((e) => `${formatTranscriptLine(e)}\n\n`).join('')
    return `${this.prefix || this.header()}${body}`
  }

  private async init(): Promise<void> {
    if (this.initialized) return
    await mkdir(dirname(this.path), { recursive: true })
    const existing = await readFile(this.path, 'utf-8').catch(() => null)
    if (existing === null) {
      this.prefix = this.header()
      await appendFile(this.path, this.prefix, 'utf-8')
    } else {
      // Resumed session: mark the break rather than overwrite.
      this.prefix = `${existing.trimEnd()}\n\n---\n*Reprise de l'enregistrement — ${this.startedAt.toLocaleString('fr-CA')}*\n\n`
      await atomicWriteFile(this.path, this.prefix)
    }
    this.initialized = true
  }
}
