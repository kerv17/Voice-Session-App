import { RECORDING_SAMPLE_RATE, type RecordingChunk } from '@shared/types'

/**
 * Sends a copy of `stream` to main, which saves it to the session's audio file. Has its own
 * AudioContext so the browser resamples to the file's rate. `stop` resolves once the last samples
 * have been handed over; call it before stopping the stream's tracks.
 */
export async function recordToFile(stream: MediaStream): Promise<{ stop: () => Promise<void> }> {
  const ctx = new AudioContext({ sampleRate: RECORDING_SAMPLE_RATE })
  try {
    await ctx.resume()
    await ctx.audioWorklet.addModule(new URL('recorderWorklet.js', document.baseURI).href)
    const source = ctx.createMediaStreamSource(stream)
    const node = new AudioWorkletNode(ctx, 'session-recorder', { channelCount: 1, channelCountMode: 'explicit' })
    let onFlushed = (): void => {}
    const flushed = new Promise<void>((resolve) => (onFlushed = resolve))
    node.port.onmessage = (e: MessageEvent<RecordingChunk | null>) => {
      if (e.data) window.api.recordAudio(e.data)
      else onFlushed()
    }
    // Connected only so the browser keeps running it; the node outputs silence.
    source.connect(node).connect(ctx.destination)

    let stopping: Promise<void> | null = null
    return {
      stop: () =>
        (stopping ??= (async () => {
          node.port.postMessage('stop')
          // The audio thread may already be gone (device failure); don't let that block Stop.
          await Promise.race([flushed, new Promise((r) => setTimeout(r, 1000))])
          source.disconnect()
          node.disconnect()
          await ctx.close()
        })())
    }
  } catch (err) {
    void ctx.close()
    throw err
  }
}
