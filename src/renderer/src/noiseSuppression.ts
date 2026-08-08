import { RnnoiseWorkletNode, loadRnnoise } from '@sapphi-red/web-noise-suppressor'
import rnnoiseWorkletPath from '@sapphi-red/web-noise-suppressor/rnnoiseWorklet.js?url'
import rnnoiseWasmPath from '@sapphi-red/web-noise-suppressor/rnnoise.wasm?url'
import rnnoiseWasmSimdPath from '@sapphi-red/web-noise-suppressor/rnnoise_simd.wasm?url'

let wasmBinaryPromise: Promise<ArrayBuffer> | null = null

/** The wasm binary is a static ~150KB asset, not session state — fetched once per renderer
 * process and reused across every session start/stop rather than refetched each time. */
function getRnnoiseWasmBinary(): Promise<ArrayBuffer> {
  if (!wasmBinaryPromise) {
    wasmBinaryPromise = loadRnnoise({ url: rnnoiseWasmPath, simdUrl: rnnoiseWasmSimdPath })
  }
  return wasmBinaryPromise
}

/**
 * Routes `inputStream` through RNNoise (github.com/xiph/rnnoise — the same model Discord's
 * default, non-Krisp noise suppression is built on) inside `audioCtx`, returning the denoised
 * stream. `audioCtx` MUST be running at 48000Hz: RnnoiseWorkletNode assumes that rate and
 * produces garbage output otherwise (it does not resample internally).
 */
export async function suppressNoise(
  audioCtx: AudioContext,
  inputStream: MediaStream
): Promise<{ stream: MediaStream; destroy: () => void }> {
  const [wasmBinary] = await Promise.all([
    getRnnoiseWasmBinary(),
    audioCtx.audioWorklet.addModule(rnnoiseWorkletPath)
  ])

  const source = audioCtx.createMediaStreamSource(inputStream)
  const rnnoise = new RnnoiseWorkletNode(audioCtx, { maxChannels: 1, wasmBinary })
  // The worklet's own wasm init failures (e.g. a CSP blocking WebAssembly.instantiate — see
  // index.html's script-src) don't throw anywhere catchable from here; they only ever surface
  // as the node silently producing no output, which is exactly why this took so long to find
  // the first time. This at least gets a real error into the console going forward.
  rnnoise.onprocessorerror = (e) => console.error('RnnoiseWorkletNode processor error', e)
  const dest = audioCtx.createMediaStreamDestination()

  // MediaStreamAudioDestinationNode defaults to 2 (stereo) channels; RnnoiseWorkletNode only
  // ever produces 1 (maxChannels: 1 above), so pin dest to match rather than silently running a
  // mismatched channel count.
  dest.channelCount = 1
  dest.channelCountMode = 'explicit'
  dest.channelInterpretation = 'discrete'

  source.connect(rnnoise).connect(dest)

  return {
    stream: dest.stream,
    destroy: () => {
      source.disconnect()
      rnnoise.destroy()
    }
  }
}
