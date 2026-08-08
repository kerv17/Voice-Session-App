import type { TranscriptQuality } from '@shared/types'

export interface TranscriptionResult {
  text: string
  detectedLanguage: string | null
  quality: TranscriptQuality
}

export interface TranscribeOptions {
  /**
   * Language hint (e.g. "french", "english"). The underlying local Whisper model
   * (`@huggingface/transformers`) does not implement true acoustic language
   * auto-detection in its high-level API — it silently defaults to English if no
   * language is given — so this is required for non-English audio to transcribe
   * correctly. Callers should supply the active campaign's configured language.
   */
  language: string
  /** Pre-tokenized vocabulary (proper nouns etc.) to bias this transcription toward — see
   * PromptVocabulary. Empty/omitted means transcribe with no injected context, unchanged from
   * before this existed. */
  promptTokenIds?: number[]
}

export interface TranscriptionProvider {
  /** Transcribes mono PCM samples at `sampleRate` (expected 16000Hz). */
  transcribe(
    samples: Float32Array,
    sampleRate: number,
    options: TranscribeOptions
  ): Promise<TranscriptionResult>
}
