import { Worker } from 'node:worker_threads'
import { join } from 'node:path'
import type { TranscriptQuality } from '@shared/types'
import type { TranscribeOptions, TranscriptionProvider, TranscriptionResult } from './TranscriptionProvider'

// whisper-base was noticeably inaccurate, especially for French; whisper-small trades some
// speed for a substantial multilingual accuracy jump and is still CPU-viable per chunk. On a
// GPU-equipped machine (device 'dml'/'cuda'), a larger model such as whisper-medium or
// large-v3-turbo becomes viable at similar latency — pass a bigger modelId in that case.
// Exported so PromptVocabulary can load the exact same tokenizer this provider transcribes
// with — token ids from a mismatched tokenizer would be meaningless (or wrong) to inject.
export const DEFAULT_MODEL = 'onnx-community/whisper-small'

export type WhisperDevice = 'auto' | 'cpu' | 'dml' | 'cuda'

interface WorkerResponse {
  id: number
  text?: string
  detectedLanguage?: string | null
  quality?: TranscriptQuality
  error?: string
}

interface PendingRequest {
  resolve: (result: TranscriptionResult) => void
  reject: (err: Error) => void
}

/**
 * Runs Whisper inference in a worker_thread rather than directly on Electron's main process.
 * Inference takes long enough (and is CPU/GPU-heavy enough) that running it in main would block
 * Electron's own window/IPC message pump — the app would appear frozen, not just slow, for the
 * duration of every chunk. The worker keeps main free; results arrive over postMessage.
 */
export class LocalWhisperProvider implements TranscriptionProvider {
  private worker: Worker | null = null
  private nextId = 0
  private readonly pending = new Map<number, PendingRequest>()

  constructor(
    private modelId: string = DEFAULT_MODEL,
    private device: WhisperDevice = 'auto'
  ) {}

  /** Changes which model/device future transcribe() calls use — no worker restart needed, since
   * modelId/device are already sent per-message and whisperWorker.ts caches pipelines keyed by
   * `${modelId}::${device}`, loading a new one on demand. */
  setModel(modelId: string, device: WhisperDevice): void {
    this.modelId = modelId
    this.device = device
  }

  private getWorker(): Worker {
    if (this.worker) return this.worker

    // electron-vite compiles whisperWorker.ts as a second entry into the same out/main
    // directory as index.js (see electron.vite.config.ts), in both dev and build.
    const worker = new Worker(join(__dirname, 'whisperWorker.js'))

    worker.on('message', (res: WorkerResponse) => {
      const request = this.pending.get(res.id)
      if (!request) return
      this.pending.delete(res.id)
      if (res.error) {
        request.reject(new Error(res.error))
      } else {
        request.resolve({
          text: res.text ?? '',
          detectedLanguage: res.detectedLanguage ?? null,
          quality: res.quality ?? 'normal'
        })
      }
    })
    worker.on('error', (err) => {
      for (const request of this.pending.values()) request.reject(err)
      this.pending.clear()
    })
    worker.on('exit', (code) => {
      if (code !== 0) {
        const err = new Error(`whisperWorker exited unexpectedly with code ${code}`)
        for (const request of this.pending.values()) request.reject(err)
        this.pending.clear()
      }
      this.worker = null
    })

    this.worker = worker
    return worker
  }

  async transcribe(
    samples: Float32Array,
    sampleRate: number,
    options: TranscribeOptions
  ): Promise<TranscriptionResult> {
    if (sampleRate !== 16000) {
      throw new Error(`LocalWhisperProvider expects 16000Hz audio, got ${sampleRate}Hz`)
    }
    const worker = this.getWorker()
    const id = this.nextId++
    return new Promise<TranscriptionResult>((resolve, reject) => {
      this.pending.set(id, { resolve, reject })
      worker.postMessage({
        id,
        samples,
        language: options.language,
        promptTokenIds: options.promptTokenIds,
        modelId: this.modelId,
        device: this.device
      })
    })
  }
}
