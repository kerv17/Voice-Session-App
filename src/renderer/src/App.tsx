import { useCallback, useEffect, useState } from 'react'
import SessionControls from './components/SessionControls'
import LiveTranscriptView, { type TranscriptLine } from './components/LiveTranscriptView'
import ReviewQueue from './components/ReviewQueue'
import PromptContextPanel from './components/PromptContextPanel'
import Settings from './components/Settings'
import SpeakerPanel from './components/SpeakerPanel'
import { useSessionStore } from './state/sessionStore'

export default function App(): React.JSX.Element {
  const [lines, setLines] = useState<TranscriptLine[]>([])
  const [showSettings, setShowSettings] = useState(false)
  const upsertProposals = useSessionStore((s) => s.upsertProposals)
  const removeProposal = useSessionStore((s) => s.removeProposal)
  const setMechanicLinks = useSessionStore((s) => s.setMechanicLinks)
  const setDateSuggestion = useSessionStore((s) => s.setDateSuggestion)
  const setSessionError = useSessionStore((s) => s.setSessionError)
  const mechanicLinks = useSessionStore((s) => s.mechanicLinks)
  const dateSuggestion = useSessionStore((s) => s.dateSuggestion)
  const sessionError = useSessionStore((s) => s.sessionError)
  const setHallucinationOverride = useSessionStore((s) => s.setHallucinationOverride)

  const appendLine = useCallback((line: TranscriptLine) => setLines((prev) => [...prev, line]), [])

  const toggleHallucination = useCallback(
    (id: number) => {
      const line = lines.find((l) => l.id === id)
      if (!line) return
      const nextIsHallucination = !line.isHallucination

      // Remembered so future segments with this exact text are classified the same way
      // automatically, without having to re-correct the same recurring mis-transcription
      // every time it recurs — see SessionControls.tsx's handleTranscribed.
      setHallucinationOverride(line.text, nextIsHallucination)

      // Confirming a wrongly-flagged hallucination is real content: it was withheld from
      // extraction at transcribe time, so forward it now — late is still useful, the next
      // extraction cycle will pick it up. The reverse (marking previously-"normal" content AS a
      // hallucination) is display-only: it was already forwarded when transcribed, and there's
      // no way to retract it from a cycle that may have already run.
      if (line.isHallucination && !nextIsHallucination) {
        void window.api.appendTranscript({ text: line.text, language: line.detectedLanguage ?? 'french' })
      }

      setLines((prev) => prev.map((l) => (l.id === id ? { ...l, isHallucination: nextIsHallucination } : l)))
    },
    [lines, setHallucinationOverride]
  )

  useEffect(() => {
    const offCycle = window.api.onExtractionCycle((event) => {
      upsertProposals(event.proposals)
      setMechanicLinks(event.mechanicLinks)
      setDateSuggestion(event.dateSuggestion)
    })
    const offApplied = window.api.onProposalApplied((id) => removeProposal(id))
    const offRejected = window.api.onProposalRejected((id) => removeProposal(id))
    const offError = window.api.onSessionError((message) => setSessionError(message))
    return () => {
      offCycle()
      offApplied()
      offRejected()
      offError()
    }
  }, [upsertProposals, removeProposal, setMechanicLinks, setDateSuggestion, setSessionError])

  return (
    <div style={{ fontFamily: 'sans-serif', padding: 16, color: '#eee', background: '#1e1e1e', minHeight: '100vh' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <h2 style={{ margin: 0 }}>Voice Session App</h2>
        <button onClick={() => setShowSettings(true)} title="Settings" style={{ fontSize: 16 }}>
          ⚙
        </button>
      </div>

      {showSettings && <Settings onClose={() => setShowSettings(false)} />}

      <SessionControls onTranscriptLine={appendLine} />

      <SpeakerPanel />

      <PromptContextPanel />

      {sessionError && (
        <div style={{ color: '#ff6b6b', fontSize: 13, marginBottom: 12 }}>Session error: {sessionError}</div>
      )}

      {dateSuggestion?.suggestedDate && (
        <div style={{ fontSize: 12, opacity: 0.8, marginBottom: 12 }}>
          In-game date suggestion: <strong>{dateSuggestion.suggestedDate}</strong> — {dateSuggestion.reason}
          {dateSuggestion.needsConfirmation ? ' (unconfirmed)' : ''}
        </div>
      )}

      {mechanicLinks.length > 0 && (
        <div style={{ fontSize: 12, opacity: 0.7, marginBottom: 12 }}>
          Mechanics mentioned:{' '}
          {mechanicLinks
            .map((m) => (m.matched ? `${m.term} → ${m.displayName}` : `${m.term} (no match)`))
            .join(', ')}
        </div>
      )}

      <div style={{ display: 'flex', gap: 24 }}>
        <div style={{ flex: 1, minWidth: 0 }}>
          <h3 style={{ fontSize: 14, opacity: 0.7 }}>Transcript</h3>
          <LiveTranscriptView lines={lines} onToggleHallucination={toggleHallucination} />
        </div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <h3 style={{ fontSize: 14, opacity: 0.7 }}>Review Queue</h3>
          <ReviewQueue />
        </div>
      </div>
    </div>
  )
}
