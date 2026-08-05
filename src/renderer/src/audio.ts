/** Decodes a recorded Blob and resamples/downmixes it to mono 16kHz PCM, as required by Whisper. */
export async function blobToMono16k(blob: Blob): Promise<Float32Array> {
  const arrayBuffer = await blob.arrayBuffer()
  const decodeCtx = new AudioContext()
  const decoded = await decodeCtx.decodeAudioData(arrayBuffer)
  await decodeCtx.close()

  const targetSampleRate = 16000
  const targetLength = Math.ceil(decoded.duration * targetSampleRate)
  const offlineCtx = new OfflineAudioContext(1, targetLength, targetSampleRate)
  const source = offlineCtx.createBufferSource()
  source.buffer = decoded
  source.connect(offlineCtx.destination)
  source.start(0)
  const rendered = await offlineCtx.startRendering()
  return rendered.getChannelData(0)
}
