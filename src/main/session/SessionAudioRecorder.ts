import { mkdir, open, type FileHandle } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { RECORDING_SAMPLE_RATE } from '@shared/types'

const HEADER_BYTES = 44
const BYTES_PER_SAMPLE = 2
/** Smaller differences are ordinary jitter; anything larger means audio really was missing (e.g.
 * the computer slept), and is left as silence so later audio keeps its place on the timeline. */
const GAP_TOLERANCE_MS = 2000

/** Header of a mono 16-bit PCM WAV file. */
export function wavHeader(dataBytes: number, sampleRate: number): Buffer {
  const h = Buffer.alloc(HEADER_BYTES)
  // The format can't express more than 4 GB (~37 h here).
  const size = Math.min(dataBytes, 0xffffffff - 36)
  h.write('RIFF', 0, 'ascii')
  h.writeUInt32LE(size + 36, 4)
  h.write('WAVEfmt ', 8, 'ascii')
  h.writeUInt32LE(16, 16)
  h.writeUInt16LE(1, 20) // PCM
  h.writeUInt16LE(1, 22) // mono
  h.writeUInt32LE(sampleRate, 24)
  h.writeUInt32LE(sampleRate * BYTES_PER_SAMPLE, 28)
  h.writeUInt16LE(BYTES_PER_SAMPLE, 32)
  h.writeUInt16LE(BYTES_PER_SAMPLE * 8, 34)
  h.write('data', 36, 'ascii')
  h.writeUInt32LE(size, 40)
  return h
}

export function recordingPath(folder: string, campaignId: string, sessionNumber: number, startedAt: Date): string {
  const p = (n: number): string => String(n).padStart(2, '0')
  const date = `${startedAt.getFullYear()}-${p(startedAt.getMonth() + 1)}-${p(startedAt.getDate())}`
  const time = `${p(startedAt.getHours())}-${p(startedAt.getMinutes())}-${p(startedAt.getSeconds())}`
  const campaign = campaignId.replace(/[^\p{L}\p{N} _-]+/gu, '_')
  return join(folder, `${campaign} - Session ${sessionNumber} - ${date} ${time}.wav`)
}

/**
 * Saves the session's audio to a WAV file as it arrives, independently of transcription, so a
 * provider failure never loses what was said and the session can be transcribed again later.
 *
 * Time in the file equals time since the session started, i.e. a transcript line at [00:12:34] is
 * at 12:34 in the audio. The header is refreshed on every write, so the file stays playable if the
 * app crashes.
 */
export class SessionAudioRecorder {
  private chain: Promise<void> = Promise.resolve()
  private file: FileHandle | null = null
  private dataBytes = 0
  private closed = false
  private errorReported = false

  constructor(
    readonly path: string,
    private readonly startedAtMs: number,
    private readonly onError: (err: Error) => void
  ) {}

  /** `endedAtMs`: wall-clock time at which the last sample of this chunk was captured. */
  write(pcm: ArrayBuffer | Uint8Array, endedAtMs: number): void {
    if (this.closed) return
    const data = pcm instanceof Uint8Array ? Buffer.from(pcm.buffer, pcm.byteOffset, pcm.byteLength) : Buffer.from(pcm)
    if (data.length === 0) return
    void this.enqueue(async () => {
      if (!this.file) {
        await mkdir(dirname(this.path), { recursive: true })
        this.file = await open(this.path, 'wx') // never overwrite an earlier recording
      }
      const endSample = Math.round(((endedAtMs - this.startedAtMs) / 1000) * RECORDING_SAMPLE_RATE)
      const expected = endSample * BYTES_PER_SAMPLE - data.length
      const tolerance = (GAP_TOLERANCE_MS / 1000) * RECORDING_SAMPLE_RATE * BYTES_PER_SAMPLE
      // Skipping ahead leaves a hole, which reads back as zeros: silence.
      const isFirst = this.dataBytes === 0
      const start = expected - this.dataBytes > (isFirst ? 0 : tolerance) ? expected : this.dataBytes

      await this.writeFully(this.file, data, HEADER_BYTES + start)
      this.dataBytes = start + data.length
      await this.writeFully(this.file, wavHeader(this.dataBytes, RECORDING_SAMPLE_RATE), 0)
    })
  }

  /** Resolves once everything received so far is on disk. */
  close(): Promise<void> {
    if (!this.closed) {
      this.closed = true
      void this.enqueue(async () => {
        const file = this.file
        this.file = null
        if (!file) return
        try {
          await file.sync()
        } finally {
          await file.close()
        }
      })
    }
    return this.chain
  }

  private async writeFully(file: FileHandle, data: Buffer, position: number): Promise<void> {
    let done = 0
    while (done < data.length) {
      const { bytesWritten } = await file.write(data, done, data.length - done, position + done)
      done += bytesWritten
    }
  }

  private enqueue(task: () => Promise<void>): Promise<void> {
    this.chain = this.chain.then(task).catch((err: Error) => {
      // Later chunks still get their chance (e.g. disk space was freed), but one message is enough.
      console.error('SessionAudioRecorder: write failed', err)
      if (this.errorReported) return
      this.errorReported = true
      this.onError(err)
    })
    return this.chain
  }
}
