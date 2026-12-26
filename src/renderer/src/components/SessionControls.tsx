import { useCallback, useEffect, useRef, useState } from 'react'
import { useAudioCapture, DEFAULT_SILENCE_LEVEL_THRESHOLD, METER_VISUAL_MAX } from '../hooks/useAudioCapture'
import { useSessionStore } from '../state/sessionStore'
import CampaignSelector from './CampaignSelector'
import type { TranscriptLine } from './LiveTranscriptView'
import type { TranscriptQuality } from '@shared/types'

interface SessionControlsProps {
  onTranscriptLine: (line: TranscriptLine) => void
}

/** Owns the whole session lifecycle from the UI side: starting/stopping both the backend
 * session (SessionManager, via IPC) and mic capture together, and forwarding each transcribed
 * segment to both the on-screen transcript and the backend's RollingTranscriptBuffer. */
export default function SessionControls({ onTranscriptLine }: SessionControlsProps): React.JSX.Element {
  const [language, setLanguage] = useState('french')
  const [startError, setStartError] = useState<string | null>(null)
  const nextIdRef = useRef(0)

  const selectedCampaignId = useSessionStore((s) => s.selectedCampaignId)
  const sessionNumber = useSessionStore((s) => s.sessionNumber)
  const sessionActive = useSessionStore((s) => s.sessionActive)
  const reviewing = useSessionStore((s) => s.reviewing)
  const pendingCount = useSessionStore((s) => s.proposals.length)
  const isDryRun = useSessionStore((s) => s.isDryRun)
  const workingRoot = useSessionStore((s) => s.workingRoot)
  const recordingPath = useSessionStore((s) => s.recordingPath)
  const storeSessionStarted = useSessionStore((s) => s.sessionStarted)
  const storeRecordingEnded = useSessionStore((s) => s.recordingEnded)
  const storeSessionStopped = useSessionStore((s) => s.sessionStopped)
  const getHallucinationOverride = useSessionStore((s) => s.getHallucinationOverride)

  const handleTranscribed = useCallback(
    (segment: { text: string; detectedLanguage: string | null; durationMs: number; quality: TranscriptQuality }) => {
      // 'silence' segments never reach here at all (filtered in useAudioCapture) — only
      // 'normal' and 'hallucination' get displayed, the latter greyed out.
      // A prior manual correction on this exact text (see App.tsx's toggleHallucination) wins
      // over the automatic classifier — the whole point is not having to re-correct the same
      // recurring mis-transcription every time it comes up again.
      const override = getHallucinationOverride(segment.text)
      const isHallucination = override ?? segment.quality === 'hallucination'

      onTranscriptLine({
        id: nextIdRef.current++,
        text: segment.text,
        detectedLanguage: segment.detectedLanguage,
        durationMs: segment.durationMs,
        timestamp: new Date(),
        isHallucination
      })
      // A known hallucination is shown for transparency, but never fed into extraction.
      if (!isHallucination) {
        void window.api.appendTranscript({ text: segment.text, language: segment.detectedLanguage ?? language })
      }
    },
    [onTranscriptLine, nextIdRef, language, getHallucinationOverride]
  )

  const audio = useAudioCapture({ language, onTranscribed: handleTranscribed })

  // Deepgram mode: lines arrive from main already recorded in the session (transcript note +
  // extraction), so they're only displayed here — never re-sent via appendTranscript.
  const setSpeakers = useSessionStore((s) => s.setSpeakers)
  const setInterimText = useSessionStore((s) => s.setInterimText)
  useEffect(() => {
    const offTurn = window.api.onLiveTurn((turn) => {
      setInterimText('')
      onTranscriptLine({
        id: nextIdRef.current++,
        text: turn.text,
        detectedLanguage: null,
        durationMs: 0,
        timestamp: new Date(),
        isHallucination: false,
        speakerId: turn.speaker?.id ?? null,
        offsetMs: turn.offsetMs
      })
      const known = useSessionStore.getState().speakers
      if (turn.speaker && !known.some((s) => s.id === turn.speaker!.id)) {
        void window.api.listSpeakers().then(setSpeakers)
      }
    })
    const offInterim = window.api.onLiveInterim((text) => setInterimText(text))
    return () => {
      offTurn()
      offInterim()
    }
  }, [onTranscriptLine, setSpeakers, setInterimText])

  /** 'transcribing': waiting for the last audio to become text. 'analysing': that text is going
   * through a final extraction; cards can already be reviewed meanwhile. */
  const [finishing, setFinishing] = useState<'transcribing' | 'analysing' | null>(null)

  const startSession = useCallback(async () => {
    setStartError(null)
    if (!selectedCampaignId) {
      setStartError('Select a campaign first')
      return
    }
    try {
      const { pendingCards, unanalysedTranscript } = await window.api.getUnreviewedWork()
      const discardUnreviewed = pendingCards > 0 || unanalysedTranscript
      if (discardUnreviewed) {
        const lost = [
          pendingCards > 0 ? `${pendingCards} card${pendingCards > 1 ? 's' : ''} not yet approved or rejected` : null,
          unanalysedTranscript ? 'a last part that has not been analysed' : null
        ].filter(Boolean)
        const ok = window.confirm(
          `The previous session still has ${lost.join(' and ')}. Starting a new session discards this. Start anyway?`
        )
        if (!ok) return
      }
      const settings = await window.api.getSettings()
      const info = await window.api.startSession({ campaignId: selectedCampaignId, sessionNumber, discardUnreviewed })
      storeSessionStarted(info)
      setFinishing(null) // the previous session's last analysis may still have been running
      try {
        await audio.start(settings.transcriptionProvider)
      } catch (err) {
        // Don't leave a backend session running with no audio behind it.
        await window.api.stopSession()
        storeSessionStopped()
        throw err
      }
    } catch (err) {
      setStartError((err as Error).message)
    }
  }, [selectedCampaignId, sessionNumber, storeSessionStarted, storeSessionStopped, audio])

  const stopSession = useCallback(async () => {
    setFinishing('transcribing')
    try {
      await audio.stop()
      storeRecordingEnded()
      setFinishing('analysing')
      await window.api.stopSession()
    } catch (err) {
      setStartError((err as Error).message)
    } finally {
      setFinishing(null)
    }
  }, [audio, storeRecordingEnded])

  const [extracting, setExtracting] = useState(false)
  const extractNow = useCallback(async () => {
    setExtracting(true)
    try {
      await window.api.triggerExtraction()
    } finally {
      setExtracting(false)
    }
  }, [])

  const upsertProposals = useSessionStore((s) => s.upsertProposals)
  const setSessionError = useSessionStore((s) => s.setSessionError)
  const [recapping, setRecapping] = useState(false)
  const generateRecap = useCallback(async () => {
    setRecapping(true)
    try {
      const proposal = await window.api.generateRecap()
      upsertProposals([proposal])
    } catch (err) {
      setSessionError((err as Error).message)
    } finally {
      setRecapping(false)
    }
  }, [upsertProposals, setSessionError])

  return (
    <div style={{ marginBottom: 12 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
        <button
          onClick={() => void (sessionActive ? stopSession() : startSession())}
          disabled={finishing === 'transcribing'}
          style={{ padding: '8px 16px', fontSize: 14 }}
        >
          {finishing === 'transcribing' ? 'Finishing…' : sessionActive ? 'Stop Session' : 'Start Session'}
        </button>
        <CampaignSelector disabled={sessionActive} />
        <select value={language} onChange={(e) => setLanguage(e.target.value)} disabled={sessionActive}>
          <option value="french">French</option>
          <option value="english">English</option>
        </select>
        <select
          value={audio.selectedMicId}
          onChange={(e) => audio.setSelectedMicId(e.target.value)}
          disabled={sessionActive}
          style={{ maxWidth: 220 }}
        >
          <option value="">Default microphone</option>
          {audio.mics.map((mic, i) => (
            <option key={mic.deviceId} value={mic.deviceId}>
              {mic.label || `Microphone ${i + 1}`}
            </option>
          ))}
        </select>
        <label style={{ fontSize: 13 }}>
          <input
            type="checkbox"
            checked={audio.includeSystemAudio}
            onChange={(e) => audio.setIncludeSystemAudio(e.target.checked)}
            disabled={sessionActive}
          />{' '}
          Include system audio
        </label>
        {(sessionActive || reviewing) && (
          <button onClick={() => void extractNow()} disabled={extracting || finishing !== null} style={{ padding: '4px 10px', fontSize: 12 }}>
            {extracting ? 'Extracting…' : 'Extract now'}
          </button>
        )}
        {(sessionActive || reviewing) && (
          <button
            onClick={() => void generateRecap()}
            disabled={recapping || finishing !== null}
            title="Writes the end-of-session recap from the full transcript and adds it to the review queue. Also works after stopping, until you start the next session."
            style={{ padding: '4px 10px', fontSize: 12 }}
          >
            {recapping ? 'Writing recap…' : 'Session recap'}
          </button>
        )}
        <span style={{ opacity: 0.7 }}>{audio.status}</span>
        {sessionActive && audio.queueDepth > 0 && (
          <span style={{ color: '#e5a94a' }}>
            ⏳ {audio.queueDepth} chunk{audio.queueDepth > 1 ? 's' : ''} behind
          </span>
        )}
      </div>

      {startError && <div style={{ color: '#ff6b6b', fontSize: 12, marginTop: 6 }}>{startError}</div>}

      {finishing === 'analysing' && (
        <div style={{ color: '#e5a94a', fontSize: 12, marginTop: 6 }}>Analysing the last part of the session…</div>
      )}

      {reviewing && finishing === null && (
        <div style={{ fontSize: 12, marginTop: 6 }}>
          Recording stopped.{' '}
          {pendingCount > 0
            ? `${pendingCount} card${pendingCount > 1 ? 's' : ''} left to review. They stay here until you start a new session or close the app.`
            : 'No cards left to review.'}
        </div>
      )}

      {(sessionActive || reviewing) && (
        <div style={{ fontSize: 11, opacity: 0.7, marginTop: 6 }}>
          {isDryRun ? 'Dry-run — writing to a scratch copy:' : 'LIVE — writing directly to the real vault:'}{' '}
          <code>{workingRoot}</code>
          {sessionActive && ' · extraction runs automatically every ~100s, or click "Extract now" to force a cycle immediately'}
        </div>
      )}

      {(sessionActive || reviewing) && recordingPath && !audio.fileRecordingError && (
        <div style={{ fontSize: 11, opacity: 0.7, marginTop: 6 }}>
          Audio file (stays on this computer): <code>{recordingPath}</code>
        </div>
      )}
      {audio.fileRecordingError && (
        <div style={{ color: '#ff6b6b', fontSize: 12, marginTop: 6 }}>
          The session audio is not being saved: {audio.fileRecordingError}
        </div>
      )}

      <div style={{ marginTop: 12, fontSize: 12 }}>
        <label style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <span style={{ opacity: 0.7, minWidth: 170 }}>
            Silence threshold: {audio.silenceThreshold.toFixed(3)}
          </span>
          <input
            type="range"
            min={0}
            max={METER_VISUAL_MAX}
            step={0.002}
            value={audio.silenceThreshold}
            onChange={(e) => audio.setSilenceThreshold(Number(e.target.value))}
            style={{ width: 220 }}
          />
          <span style={{ opacity: 0.5 }}>adjustable live, takes effect on the next check (~100ms)</span>
        </label>
        {audio.recording && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 4 }}>
            <span style={{ opacity: 0.6, minWidth: 170 }}>live level:</span>
            <div style={{ position: 'relative', width: 220, height: 8, background: '#333', borderRadius: 4 }}>
              <div
                style={{
                  width: `${Math.min(100, Math.round((audio.liveLevel / METER_VISUAL_MAX) * 100))}%`,
                  height: '100%',
                  borderRadius: 4,
                  background: audio.liveLevel > audio.silenceThreshold ? '#4caf50' : '#555',
                  transition: 'width 80ms linear'
                }}
              />
              <div
                title="Current silence threshold"
                style={{
                  position: 'absolute',
                  top: -2,
                  left: `${Math.min(100, (audio.silenceThreshold / METER_VISUAL_MAX) * 100)}%`,
                  width: 2,
                  height: 12,
                  background: '#e5a94a'
                }}
              />
            </div>
            <span style={{ opacity: 0.6 }}>
              {audio.liveLevel > audio.silenceThreshold ? 'above threshold (loud)' : 'below threshold (silent)'}
            </span>
          </div>
        )}
      </div>

      {audio.systemAudioStatus && (
        <div style={{ marginTop: 12, fontSize: 12, opacity: 0.8 }}>
          <div>System audio: {audio.systemAudioStatus}</div>
          {audio.recording && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 4 }}>
              <span style={{ opacity: 0.6 }}>level:</span>
              <div style={{ width: 200, height: 8, background: '#333', borderRadius: 4, overflow: 'hidden' }}>
                <div
                  style={{
                    width: `${Math.round(audio.systemAudioLevel * 100)}%`,
                    height: '100%',
                    background: audio.systemAudioLevel > DEFAULT_SILENCE_LEVEL_THRESHOLD ? '#4caf50' : '#555',
                    transition: 'width 100ms linear'
                  }}
                />
              </div>
              {audio.systemAudioLevel <= DEFAULT_SILENCE_LEVEL_THRESHOLD && (
                <span style={{ color: '#e5a94a' }}>silent</span>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  )
}
