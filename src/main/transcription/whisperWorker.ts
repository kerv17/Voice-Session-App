// Runs Whisper inference off the Electron main thread. ONNX inference is CPU/GPU-heavy enough
// (several seconds per chunk) that running it directly in main blocks Electron's own window/IPC
// message pump, making the whole app appear frozen — not just slow. This worker keeps that work
// off main entirely; results come back over postMessage.
import { parentPort } from 'node:worker_threads'
import type { TranscriptQuality } from '@shared/types'

// The prompt-conditioning path below reaches into a couple of underscore-prefixed methods that
// aren't part of @huggingface/transformers' documented public API — verified working against
// the installed version (see modeling_whisper.js), but these could change on a future upgrade
// without a major version bump. Typed narrowly here (just what's actually used) rather than
// importing the library's real types, so a breaking change surfaces as a clear runtime warning +
// graceful fallback (runPromptedInference catches and returns null) instead of a silent miscompile.
interface AsrModelInternals {
  _prepare_generation_config: (generationConfig: unknown, kwargs: Record<string, unknown>) => Record<string, unknown>
  _retrieve_init_tokens: (generationConfig: Record<string, unknown>) => number[]
  generate: (options: Record<string, unknown>) => Promise<{ [index: number]: { tolist: () => (number | bigint)[] } }>
}
interface AsrTokenizerInternals {
  convert_tokens_to_ids: (tokens: string[]) => (number | undefined)[]
  decode: (tokens: (number | bigint)[], options?: { skip_special_tokens?: boolean }) => string
}
interface AsrProcessorInternals {
  (audio: Float32Array): Promise<{ input_features: unknown }>
}

type AsrPipeline = ((
  audio: Float32Array,
  options?: Record<string, unknown>
) => Promise<{ text: string; language?: string }>) & {
  model: AsrModelInternals
  tokenizer: AsrTokenizerInternals
  processor: AsrProcessorInternals
}

type WhisperDevice = 'auto' | 'cpu' | 'dml' | 'cuda'

interface TranscribeRequest {
  id: number
  samples: Float32Array
  language: string
  /** Pre-tokenized vault vocabulary (NPC/Location/Item names) to bias this transcription
   * toward — see PromptVocabulary in main. Undefined/empty means no injected context. */
  promptTokenIds?: number[]
  modelId: string
  device: WhisperDevice
}

interface TranscribeResponse {
  id: number
  text?: string
  detectedLanguage?: string | null
  quality?: TranscriptQuality
  error?: string
}

// 'auto' resolves to plain CPU, not a GPU provider. DirectML was tried here (auto-preferring
// 'dml' on Windows) and produced two different failure modes: a hard decode error in testing
// ("token_ids must be a non-empty array of integers"), and garbled-but-non-crashing output on
// real hardware — the second kind can't be caught by a try/catch, since nothing throws. Until
// onnxruntime-node's DirectML/CUDA execution providers are verified correct for Whisper's
// decoder loop specifically (not just "doesn't crash"), CPU is the only backend we trust by
// default. GPU remains available by passing device 'dml'/'cuda' explicitly if you want to
// experiment — just verify output quality carefully, don't assume silence means correctness.
function resolveDevice(requested: WhisperDevice): WhisperDevice {
  return requested === 'auto' ? 'cpu' : requested
}

let pipelinePromise: Promise<AsrPipeline> | null = null
let pipelineKey = ''
let fellBackToCpu = false

async function createPipeline(modelId: string, device: WhisperDevice, forceCpu = false): Promise<AsrPipeline> {
  const { pipeline } = await import('@huggingface/transformers')

  const candidate: WhisperDevice = forceCpu ? 'cpu' : resolveDevice(device)

  if (candidate === 'cpu') {
    return (await pipeline('automatic-speech-recognition', modelId, {
      device: 'cpu'
    })) as unknown as AsrPipeline
  }

  try {
    // fp16 on GPU roughly halves VRAM use and load time versus the fp32 we run on CPU, for a
    // small accuracy cost — important headroom on lower-memory cards (e.g. a GTX 1050's 2-4GB).
    return (await pipeline('automatic-speech-recognition', modelId, {
      device: candidate,
      dtype: 'fp16'
    })) as unknown as AsrPipeline
  } catch (err) {
    console.warn(`whisperWorker: device "${candidate}" failed, falling back to cpu.`, err)
    fellBackToCpu = true
    return (await pipeline('automatic-speech-recognition', modelId, {
      device: 'cpu'
    })) as unknown as AsrPipeline
  }
}

async function getPipeline(modelId: string, device: WhisperDevice): Promise<AsrPipeline> {
  const key = `${modelId}::${device}`
  if (!pipelinePromise || pipelineKey !== key) {
    pipelineKey = key
    fellBackToCpu = false
    pipelinePromise = createPipeline(modelId, device)
  }
  return pipelinePromise
}

// Whisper's known behavior on a segment with no actual speech (background noise, a chunk that's
// just breathing/silence under the threshold) — it doesn't return empty, it hallucinates "..."
// (or a run of periods/ellipsis characters).
const SILENCE_HALLUCINATION_PATTERN = /^[.…\s]+$/

// Whisper is trained on a lot of YouTube audio, and on silent/near-silent segments it commonly
// hallucinates a stock video outro line instead of "..." — "Thank you." and "Merci." (this app's
// two languages) are by far the most common, alongside the (in)famous Amara.org subtitle credit.
// Only flagged when the ENTIRE utterance is one of these bare phrases (trailing punctuation
// stripped, case-insensitive) — "Thank you, that means a lot" still passes through untouched, so
// this only catches the isolated hallucination, not a real sentence that happens to contain it.
const KNOWN_HALLUCINATION_PHRASES = new Set([
  'thank you',
  'thanks',
  'thank you for watching',
  'thanks for watching',
  'merci',
  'merci beaucoup',
  "merci d'avoir regardé",
  "merci d'avoir regardé cette vidéo",
  "sous-titres réalisés par la communauté d'amara.org",
  'subtitles by the amara.org community'
])

/** Classifies already-trimmed Whisper output: 'silence' (the bare "..." hallucination — never
 * worth showing, there's nothing there) vs 'hallucination' (a real-looking stock phrase like
 * "Thank you."/"Merci." — worth showing greyed out, since something was at least detected) vs
 * 'normal' (real speech). */
export function classifyTranscript(text: string): TranscriptQuality {
  if (text.length === 0 || SILENCE_HALLUCINATION_PATTERN.test(text)) return 'silence'
  const bare = text.toLowerCase().replace(/[.!?…]+$/, '').trim()
  return KNOWN_HALLUCINATION_PHRASES.has(bare) ? 'hallucination' : 'normal'
}

// Whisper's own mechanism for "prompt engineering" (OpenAI calls it initial_prompt): a
// <|startofprev|> token followed by prompt token ids, prepended before the normal
// <|startoftranscript|>/language/task/<|notimestamps|> sequence. The convenient `prompt_ids`
// generation-config option this library documents doesn't actually do anything in this version
// (nothing reads it — verified by inspection), so this rebuilds that sequence by hand using the
// same internal methods the library itself uses to build the normal sequence.
//
// Calling the high-level pipeline (transcriber(samples, {decoder_input_ids})) for this ALMOST
// worked, but the pipeline decodes the model's ENTIRE returned sequence — which starts from
// whatever decoder_input_ids you gave it — with no way to know which of those tokens were our
// injected prefix versus newly generated. Verified against the real model: a 2-name prompt
// ("Antarès, Stellarius") on pure silence decoded to literally "Antarès, Stellarius Stellarius"
// — the prompt text echoed back verbatim as if it had been transcribed, not just a bias toward
// those words. Calling model.generate() directly and slicing off exactly `decoderInputIds.length`
// tokens before decoding fixes this: same silent input decodes to just " Stellarius" — a much
// smaller (though not zero) hallucination, and the real fix for the bug the echoing was.
async function runPromptedInference(
  transcriber: AsrPipeline,
  samples: Float32Array,
  language: string,
  promptTokenIds: number[]
): Promise<string | null> {
  try {
    const [startOfPrevId] = transcriber.tokenizer.convert_tokens_to_ids(['<|startofprev|>'])
    if (startOfPrevId === undefined) return null
    const generationConfig = transcriber.model._prepare_generation_config(null, { language, task: 'transcribe' })
    const initTokens = transcriber.model._retrieve_init_tokens(generationConfig)
    const decoderInputIds = [startOfPrevId, ...promptTokenIds, ...initTokens]

    const inputs = await transcriber.processor(samples)
    const output = await transcriber.model.generate({
      inputs: inputs.input_features,
      decoder_input_ids: decoderInputIds,
      language,
      task: 'transcribe'
    })
    const fullSequence = output[0].tolist()
    const newTokensOnly = fullSequence.slice(decoderInputIds.length)
    return transcriber.tokenizer.decode(newTokensOnly, { skip_special_tokens: true }).trim()
  } catch (err) {
    console.warn('whisperWorker: prompt-conditioned inference failed, transcribing without it.', err)
    return null
  }
}

async function runInference(
  transcriber: AsrPipeline,
  samples: Float32Array,
  language: string,
  promptTokenIds: number[] | undefined
): Promise<{ text: string; detectedLanguage: string; quality: TranscriptQuality }> {
  let text: string | null = null
  if (promptTokenIds && promptTokenIds.length > 0) {
    text = await runPromptedInference(transcriber, samples, language, promptTokenIds)
  }
  if (text === null) {
    const output = await transcriber(samples, { task: 'transcribe', language })
    text = output.text.trim()
  }
  return { text, detectedLanguage: language, quality: classifyTranscript(text) }
}

parentPort?.on('message', async (req: TranscribeRequest) => {
  const response: TranscribeResponse = { id: req.id }
  try {
    const transcriber = await getPipeline(req.modelId, req.device)
    try {
      const result = await runInference(transcriber, req.samples, req.language, req.promptTokenIds)
      response.text = result.text
      response.detectedLanguage = result.detectedLanguage
      response.quality = result.quality
    } catch (err) {
      if (fellBackToCpu) throw err // already on cpu — nothing left to fall back to

      // A GPU pipeline can load fine and still fail during inference — e.g. an out-of-memory
      // error on a lower-VRAM card once a longer chunk pushes past what fit at load time.
      console.warn('whisperWorker: GPU inference failed, retrying this chunk on cpu.', err)
      fellBackToCpu = true
      pipelinePromise = createPipeline(req.modelId, req.device, true)
      const cpuTranscriber = await pipelinePromise
      const result = await runInference(cpuTranscriber, req.samples, req.language, req.promptTokenIds)
      response.text = result.text
      response.detectedLanguage = result.detectedLanguage
      response.quality = result.quality
    }
  } catch (err) {
    response.error = err instanceof Error ? err.message : String(err)
  }
  parentPort?.postMessage(response)
})
