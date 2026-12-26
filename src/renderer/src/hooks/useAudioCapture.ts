import { useCallback, useEffect, useRef, useState } from 'react'
import { blobToMono16k } from '../audio'
import { suppressNoise } from '../noiseSuppression'
import { recordToFile } from '../sessionRecorder'
import type { TranscriptQuality, TranscriptionProviderOption } from '@shared/types'

// Segments end on a detected pause rather than a blind timer, so cuts land between sentences
// instead of through them. MIN prevents overly choppy segments on a quick breath; MAX is a
// safety cap for continuous uninterrupted speech (a monologue with no pause at all).
const SILENCE_MS = 700
const MIN_SEGMENT_MS = 3000
const MAX_SEGMENT_MS = 25000
export const DEFAULT_SILENCE_LEVEL_THRESHOLD = 0.02
// Visual scale for the level meter/threshold slider — real levels rarely exceed this, so
// capping the displayed range here (rather than the full 0-1) keeps typical noise-floor and
// speech-peak values visually spread out enough to actually compare against each other.
export const METER_VISUAL_MAX = 0.3

// TEMPORARY debug aid — not a real feature, just a quick way to listen to exactly what's being
// recorded (post-RNNoise) and sent to Whisper, while investigating suppression quality. Toggle
// from DevTools console: localStorage.setItem('debugSaveSegments', '1') — no rebuild needed.
// Saved .webm files land in the default Downloads folder. Safe to delete this whole block once
// the investigation is done; it does nothing unless the flag is set.
async function debugSaveSegmentIfEnabled(blob: Blob): Promise<void> {
  if (localStorage.getItem('debugSaveSegments') !== '1') return
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `whisper-segment-${Date.now()}.webm`
  a.click()
  URL.revokeObjectURL(url)

  // Instant loudness readout in the console — no need to open the saved file just to tell "is
  // there anything here at all" while iterating on suppression behavior.
  const samples = await blobToMono16k(blob)
  let peak = 0
  let sumSquares = 0
  for (let i = 0; i < samples.length; i++) {
    const abs = Math.abs(samples[i])
    if (abs > peak) peak = abs
    sumSquares += samples[i] * samples[i]
  }
  const rms = Math.sqrt(sumSquares / samples.length)
  console.log(`[debugSaveSegments] peak=${peak.toFixed(4)} rms=${rms.toFixed(4)}`)
}

export interface TranscribedSegment {
  text: string
  detectedLanguage: string | null
  durationMs: number
  quality: TranscriptQuality
}

interface UseAudioCaptureOptions {
  language: string
  onTranscribed: (segment: TranscribedSegment) => void
}

/** Owns mic (+ optional system audio) capture, silence-boundary segmentation, and the
 * transcribe-in-order queue — factored out of the debug-window UI (M1) so the same capture
 * pipeline can also feed a live session (M4) without duplicating it. */
export function useAudioCapture({ language, onTranscribed }: UseAudioCaptureOptions): {
  recording: boolean
  status: string
  mics: MediaDeviceInfo[]
  selectedMicId: string
  setSelectedMicId: (id: string) => void
  includeSystemAudio: boolean
  setIncludeSystemAudio: (v: boolean) => void
  systemAudioStatus: string | null
  systemAudioLevel: number
  queueDepth: number
  silenceThreshold: number
  setSilenceThreshold: (v: number) => void
  liveLevel: number
  streaming: boolean
  /** Set when the audio file couldn't be started; the session itself carries on. */
  fileRecordingError: string | null
  start: (mode?: TranscriptionProviderOption) => Promise<void>
  /** Stops recording; resolves once everything already captured has been transcribed and passed to
   * onTranscribed (or, when streaming, once the provider has returned its last words). */
  stop: () => Promise<void>
} {
  const [recording, setRecording] = useState(false)
  const [status, setStatus] = useState('Idle')
  const languageRef = useRef(language)
  languageRef.current = language

  const [mics, setMics] = useState<MediaDeviceInfo[]>([])
  const [selectedMicId, setSelectedMicId] = useState<string>('')
  const [includeSystemAudio, setIncludeSystemAudio] = useState(true)
  const [systemAudioStatus, setSystemAudioStatus] = useState<string | null>(null)
  const [systemAudioLevel, setSystemAudioLevel] = useState(0)
  const [queueDepth, setQueueDepth] = useState(0)

  const [silenceThreshold, setSilenceThreshold] = useState(DEFAULT_SILENCE_LEVEL_THRESHOLD)
  const silenceThresholdRef = useRef(silenceThreshold)
  silenceThresholdRef.current = silenceThreshold
  const [liveLevel, setLiveLevel] = useState(0)

  const onTranscribedRef = useRef(onTranscribed)
  onTranscribedRef.current = onTranscribed

  const micStreamRef = useRef<MediaStream | null>(null)
  const systemStreamRef = useRef<MediaStream | null>(null)
  const audioCtxRef = useRef<AudioContext | null>(null)
  const noiseSuppressorRef = useRef<{ stream: MediaStream; destroy: () => void } | null>(null)
  // Only intervalId is ever read back — analyser/data live in the interval's own closure.
  const levelMeterRef = useRef<{ intervalId: number } | null>(null)
  const stopRequestedRef = useRef(false)
  /** Local mode: `captured` settles when the last segment is recorded, `drained` when it's transcribed. */
  const loopRef = useRef<{ captured: Promise<void>; drained: Promise<void> } | null>(null)
  /** Deepgram mode: the Web Audio nodes pumping raw PCM to main. Null in local-Whisper mode. */
  const streamingRef = useRef<{ source: MediaStreamAudioSourceNode; processor: ScriptProcessorNode; mute: GainNode } | null>(null)
  const [streaming, setStreaming] = useState(false)
  const fileRecorderRef = useRef<{ stop: () => Promise<void> } | null>(null)
  const [fileRecordingError, setFileRecordingError] = useState<string | null>(null)

  const refreshMicList = useCallback(async () => {
    const devices = await navigator.mediaDevices.enumerateDevices()
    // Chromium/Windows lists "default" and "communications" pseudo-entries alongside the real
    // physical device (same hardware, different deviceId) — we already offer our own "Default
    // microphone" option, so drop Chromium's duplicates rather than showing the same mic 2-3x.
    const real = devices.filter(
      (d) => d.kind === 'audioinput' && d.deviceId !== 'default' && d.deviceId !== 'communications'
    )
    setMics(real)
  }, [])

  useEffect(() => {
    void refreshMicList()
    navigator.mediaDevices.addEventListener('devicechange', refreshMicList)
    return () => navigator.mediaDevices.removeEventListener('devicechange', refreshMicList)
  }, [refreshMicList])

  const recordSegment = useCallback(
    (
      stream: MediaStream,
      getLevel: () => number,
      getThreshold: () => number
    ): Promise<{ blob: Blob; hadSpeech: boolean }> => {
      return new Promise((resolve) => {
        const recorder = new MediaRecorder(stream, { audioBitsPerSecond: 128000 })
        const chunks: Blob[] = []
        recorder.ondataavailable = (e) => {
          if (e.data.size > 0) chunks.push(e.data)
        }
        recorder.onstop = () => {
          window.clearInterval(checkIntervalId)
          resolve({ blob: new Blob(chunks, { type: recorder.mimeType }), hadSpeech })
        }
        recorder.start()

        const segmentStart = performance.now()
        let lastLoudTime = segmentStart
        let hadSpeech = false

        const checkIntervalId = window.setInterval(() => {
          if (recorder.state !== 'recording') return
          const now = performance.now()
          if (getLevel() > getThreshold()) {
            lastLoudTime = now
            hadSpeech = true
          }

          const elapsed = now - segmentStart
          const silenceDuration = now - lastLoudTime
          const hitSilenceBoundary = elapsed >= MIN_SEGMENT_MS && silenceDuration >= SILENCE_MS
          const hitMaxDuration = elapsed >= MAX_SEGMENT_MS

          if (hitSilenceBoundary || hitMaxDuration || stopRequestedRef.current) {
            recorder.stop()
          }
        }, 100)
      })
    },
    []
  )

  const runLoop = useCallback(
    (recordingStream: MediaStream, monitorStream: MediaStream): { captured: Promise<void>; drained: Promise<void> } => {
      // Silence/boundary detection watches monitorStream — the pre-RNNoise signal — rather than
      // recordingStream (what actually gets recorded/sent to Whisper). RNNoise is a suppression
      // filter, not just a gate: it legitimately scales down real speech's peak amplitude too, so
      // measuring levels on its output would (and did) read genuine speech as silence. What
      // should gate "is anyone talking" is the raw mic signal; what should get transcribed is
      // still the cleaned-up one.
      const silenceCtx = new AudioContext()
      const silenceAnalyser = silenceCtx.createAnalyser()
      silenceAnalyser.fftSize = 512
      silenceCtx.createMediaStreamSource(monitorStream).connect(silenceAnalyser)
      const silenceData = new Uint8Array(silenceAnalyser.frequencyBinCount)
      const getLevel = (): number => {
        silenceAnalyser.getByteTimeDomainData(silenceData)
        let peak = 0
        for (let i = 0; i < silenceData.length; i++) peak = Math.max(peak, Math.abs(silenceData[i] - 128))
        return peak / 128
      }
      const getThreshold = (): number => silenceThresholdRef.current

      // Drives the live level meter in the UI so the threshold slider can be tuned by eye
      // against the actual signal — independent of the per-segment silence-check interval in
      // recordSegment, which only cares about the boundary decision, not display.
      const uiLevelIntervalId = window.setInterval(() => setLiveLevel(getLevel()), 100)

      const queue: { blob: Blob; hadSpeech: boolean }[] = []
      let capturing = true

      // Records back-to-back segments without ever waiting on transcription — audio must
      // never stop being captured just because a previous chunk is still being processed.
      // Finished segments go on a queue instead of being awaited inline here.
      const captureLoop = (async () => {
        try {
          while (!stopRequestedRef.current) {
            // Stop cuts the current segment short rather than discarding it: the last words of the
            // session are in there, so it's queued like any other.
            queue.push(await recordSegment(recordingStream, getLevel, getThreshold))
            setQueueDepth(queue.length)
          }
        } catch (err) {
          console.error('Recording failed', err)
          setStatus(`Error: ${(err as Error).message}`)
        } finally {
          capturing = false
        }
      })()

      // Transcribes queued blobs strictly in order, one at a time — concurrent overlapping
      // calls into the same Whisper pipeline aren't something we've verified is safe. If
      // transcription can't keep up with the recording pace, the queue backs up rather than
      // audio being dropped; queueDepth surfaces that backlog instead of hiding it. Keeps
      // draining after Stop is pressed so a chunk already captured doesn't get discarded.
      const idleStatus = (): string => (stopRequestedRef.current ? 'Transcribing the last part…' : 'Listening…')
      const processLoop = (async () => {
        while (capturing || queue.length > 0) {
          if (queue.length === 0) {
            await new Promise((r) => setTimeout(r, 100))
            continue
          }
          const { blob, hadSpeech } = queue.shift()!
          setQueueDepth(queue.length)

          // recordSegment enforces MIN_SEGMENT_MS even when nothing was ever said, so a quiet
          // room still produces a several-second silent blob every cycle. Whisper hallucinates
          // on segments with no real speech (see whisperWorker.ts) rather than returning empty,
          // so catching this here — before paying for an inference — beats relying solely on the
          // post-hoc quality classification below. hadSpeech was measured on the pre-suppression
          // signal (see runLoop) so RNNoise quieting real speech doesn't get misread as silence.
          if (!hadSpeech) {
            setStatus(idleStatus())
            continue
          }

          void debugSaveSegmentIfEnabled(blob).catch((err) => console.warn('[debugSaveSegments] failed', err))

          try {
            setStatus(queue.length > 0 ? `Transcribing… (${queue.length} queued)` : 'Transcribing…')
            const samples = await blobToMono16k(blob)
            const result = await window.api.transcribeChunk({
              samples,
              sampleRate: 16000,
              language: languageRef.current
            })
            // 'silence' (Whisper's bare "..." on a segment with no real speech) is dropped here
            // entirely — nothing to show. 'hallucination' and 'normal' both still surface to the
            // caller, which is responsible for displaying/greying them out appropriately.
            if (result.text && result.quality !== 'silence') {
              onTranscribedRef.current({
                text: result.text,
                detectedLanguage: result.detectedLanguage,
                durationMs: result.durationMs,
                quality: result.quality
              })
            }
            setStatus(idleStatus())
          } catch (err) {
            console.error('Transcription failed', err)
            setStatus(`Error: ${(err as Error).message}`)
          }
        }
      })()

      const captured = captureLoop.finally(() => {
        window.clearInterval(uiLevelIntervalId)
        setLiveLevel(0)
        void silenceCtx.close()
      })
      return { captured, drained: processLoop }
    },
    [recordSegment]
  )

  const cleanupStreams = useCallback(() => {
    void fileRecorderRef.current?.stop()
    fileRecorderRef.current = null
    if (streamingRef.current) {
      const { source, processor, mute } = streamingRef.current
      processor.onaudioprocess = null
      source.disconnect()
      processor.disconnect()
      mute.disconnect()
      streamingRef.current = null
      setStreaming(false)
      setLiveLevel(0)
      void window.api.streamStop()
    }
    micStreamRef.current?.getTracks().forEach((t) => t.stop())
    systemStreamRef.current?.getTracks().forEach((t) => t.stop())
    if (levelMeterRef.current) window.clearInterval(levelMeterRef.current.intervalId)
    noiseSuppressorRef.current?.destroy()
    void audioCtxRef.current?.close()
    micStreamRef.current = null
    systemStreamRef.current = null
    noiseSuppressorRef.current = null
    audioCtxRef.current = null
    levelMeterRef.current = null
    setSystemAudioLevel(0)
  }, [])

  /**
   * Deepgram mode: no local segmentation or queue — raw 16-bit PCM goes to main continuously and
   * Deepgram decides where sentences and speaker turns end. Sends the pre-RNNoise signal on
   * purpose: RNNoise reshapes voices, which hurts telling speakers apart, and Deepgram handles
   * table noise well on its own (the browser's own noise suppression is still on).
   */
  const startStreaming = useCallback(async (audioCtx: AudioContext, stream: MediaStream) => {
    setStatus('Connecting to the transcription service…')
    const { keyterms } = await window.api.streamStart({ sampleRate: audioCtx.sampleRate })
    if (stopRequestedRef.current) {
      // Stopped while connecting: close the connection instead of streaming into a stopped session.
      await window.api.streamStop()
      return
    }

    const source = audioCtx.createMediaStreamSource(stream)
    // ScriptProcessorNode is deprecated but still supported in Chromium, and avoids shipping a
    // separate AudioWorklet file just to copy samples out. 4096 frames @ 48kHz ≈ 85ms per send.
    const processor = audioCtx.createScriptProcessor(4096, 1, 1)
    const mute = audioCtx.createGain()
    mute.gain.value = 0 // the processor only runs when connected to the destination; keep it silent
    source.connect(processor)
    processor.connect(mute)
    mute.connect(audioCtx.destination)

    processor.onaudioprocess = (e) => {
      const input = e.inputBuffer.getChannelData(0)
      const pcm = new Int16Array(input.length)
      let peak = 0
      for (let i = 0; i < input.length; i++) {
        const s = Math.max(-1, Math.min(1, input[i]))
        pcm[i] = s < 0 ? s * 0x8000 : s * 0x7fff
        const abs = Math.abs(s)
        if (abs > peak) peak = abs
      }
      window.api.streamAudio(pcm.buffer)
      setLiveLevel(peak)
    }

    streamingRef.current = { source, processor, mute }
    setStreaming(true)
    setRecording(true)
    setStatus(`Live · ${keyterms.length} key terms from the vault`)
  }, [])

  const start = useCallback(async (mode: TranscriptionProviderOption = 'local') => {
    // Set before any async work so a Stop click during permission negotiation below is
    // observable once those promises resolve — otherwise start() has no way to notice the
    // session was cancelled out from under it and would barrel ahead into a leaked stream.
    stopRequestedRef.current = false
    setStatus('Requesting microphone…')
    const micStream = await navigator.mediaDevices.getUserMedia({
      audio: {
        deviceId: selectedMicId ? { exact: selectedMicId } : undefined,
        channelCount: 1,
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true
      }
    })
    micStreamRef.current = micStream
    void refreshMicList() // labels are only populated once permission has been granted

    // Shared by both the optional mic+system-audio mix below and the RNNoise suppression stage
    // after it — created once, up front, rather than only when system audio is in play. Forced
    // to 48000Hz because RnnoiseWorkletNode assumes that rate (see noiseSuppression.ts); any
    // MediaStreamSource connected into this context gets resampled to match automatically,
    // regardless of the mic/display device's native rate.
    const audioCtx = new AudioContext({ sampleRate: 48000 })
    audioCtxRef.current = audioCtx
    await audioCtx.resume() // AudioContext can start suspended; silently drops all audio until resumed

    let preSuppressionStream: MediaStream = micStream
    setSystemAudioStatus(null)
    setSystemAudioLevel(0)

    if (includeSystemAudio) {
      try {
        setStatus('Requesting system audio…')
        // video:true is required by Electron's loopback-audio path even though we never use
        // it — the video track is stopped immediately below and never rendered anywhere.
        const displayStream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true })
        displayStream.getVideoTracks().forEach((t) => t.stop())
        const systemAudioTracks = displayStream.getAudioTracks()

        if (systemAudioTracks.length > 0) {
          systemStreamRef.current = displayStream
          const dest = audioCtx.createMediaStreamDestination()
          // MediaStreamAudioDestinationNode defaults to 2 (stereo) channels — pin to mono so the
          // mixed mic+system stream feeding into RNNoise (see noiseSuppression.ts, which also
          // pins every node it touches) never ends up with an unwritten, silent second channel.
          dest.channelCount = 1
          dest.channelCountMode = 'explicit'
          dest.channelInterpretation = 'discrete'
          audioCtx.createMediaStreamSource(micStream).connect(dest)
          const systemSource = audioCtx.createMediaStreamSource(new MediaStream(systemAudioTracks))
          systemSource.connect(dest)

          // A track object existing doesn't mean it's carrying real audio (Windows loopback can
          // silently return a "connected but silent" track, e.g. if the wrong endpoint got
          // captured) — a live level meter is the only way to actually see signal is flowing,
          // as opposed to just confirming a track reference was returned.
          const analyser = audioCtx.createAnalyser()
          analyser.fftSize = 512
          systemSource.connect(analyser)
          const data = new Uint8Array(analyser.frequencyBinCount)
          const intervalId = window.setInterval(() => {
            analyser.getByteTimeDomainData(data)
            let peak = 0
            for (let i = 0; i < data.length; i++) peak = Math.max(peak, Math.abs(data[i] - 128))
            setSystemAudioLevel(peak / 128)
          }, 200)
          levelMeterRef.current = { intervalId }

          preSuppressionStream = dest.stream
          setSystemAudioStatus(
            `captured (${systemAudioTracks.length} track${systemAudioTracks.length > 1 ? 's' : ''}) — watch the level meter to confirm it's not silent`
          )
        } else {
          setSystemAudioStatus('unavailable — getDisplayMedia returned no audio track; continuing with mic only')
          console.warn('getDisplayMedia returned no audio track; continuing with mic only.')
        }
      } catch (err) {
        setSystemAudioStatus(`failed — ${(err as Error).message} — continuing with mic only`)
        console.warn('System audio capture failed, continuing with mic only.', err)
      }
    }

    // Stop may have been clicked while we were still negotiating mic/system-audio permissions
    // above — if so, tear down whatever was just acquired instead of starting a session nobody
    // asked for anymore (stop() already ran once against an empty state and won't run again).
    if (stopRequestedRef.current) {
      cleanupStreams()
      return
    }

    // Started before transcription so the file also covers the time spent connecting. Takes the
    // signal before RNNoise: a later pass can still clean it up, but can't undo the cleaning.
    setFileRecordingError(null)
    try {
      fileRecorderRef.current = await recordToFile(preSuppressionStream)
    } catch (err) {
      console.error('Could not record the session audio', err)
      setFileRecordingError((err as Error).message)
    }
    if (stopRequestedRef.current) {
      cleanupStreams()
      return
    }

    if (mode !== 'local') {
      try {
        await startStreaming(audioCtx, preSuppressionStream)
      } catch (err) {
        cleanupStreams()
        setStatus('Idle')
        throw err
      }
      return
    }

    let recordingStream = preSuppressionStream
    setStatus('Loading noise suppression…')
    try {
      const suppressor = await suppressNoise(audioCtx, preSuppressionStream)
      noiseSuppressorRef.current = suppressor
      recordingStream = suppressor.stream
    } catch (err) {
      // RNNoise is a quality improvement, not a requirement — recording unprocessed audio beats
      // failing the whole session over it (e.g. a browser without AudioWorklet support).
      console.warn('Noise suppression unavailable, recording unprocessed audio.', err)
    }

    if (stopRequestedRef.current) {
      cleanupStreams()
      return
    }

    setRecording(true)
    setStatus('Listening…')
    setQueueDepth(0)
    loopRef.current = runLoop(recordingStream, preSuppressionStream)
  }, [runLoop, startStreaming, refreshMicList, selectedMicId, includeSystemAudio, cleanupStreams])

  const stop = useCallback(async () => {
    stopRequestedRef.current = true
    const loop = loopRef.current
    loopRef.current = null
    const wasStreaming = streamingRef.current !== null
    if (loop) {
      setStatus('Transcribing the last part…')
      await loop.captured // the mic must stay open until the last segment is closed
    }
    await fileRecorderRef.current?.stop() // hands over the last samples while the mic is still open
    cleanupStreams()
    setRecording(false)
    if (loop) await loop.drained
    if (wasStreaming) {
      setStatus('Waiting for the last words…')
      await window.api.streamStop() // joins the stop that cleanupStreams already started
    }
    setStatus('Idle')
  }, [cleanupStreams])

  useEffect(() => {
    return () => {
      stopRequestedRef.current = true
      cleanupStreams()
    }
  }, [cleanupStreams])

  return {
    recording,
    status,
    mics,
    selectedMicId,
    setSelectedMicId,
    includeSystemAudio,
    setIncludeSystemAudio,
    systemAudioStatus,
    systemAudioLevel,
    queueDepth,
    silenceThreshold,
    setSilenceThreshold,
    liveLevel,
    streaming,
    fileRecordingError,
    start,
    stop
  }
}
