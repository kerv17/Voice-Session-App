import { useEffect, useState } from 'react'
import SessionControls from './components/SessionControls'
import LiveTranscriptView, { type TranscriptLine } from './components/LiveTranscriptView'
import ReviewQueue from './components/ReviewQueue'
import { useSessionStore } from './state/sessionStore'

export default function App(): React.JSX.Element {
  const [lines, setLines] = useState<TranscriptLine[]>([])
  const upsertProposals = useSessionStore((s) => s.upsertProposals)
  const removeProposal = useSessionStore((s) => s.removeProposal)
  const setMechanicLinks = useSessionStore((s) => s.setMechanicLinks)
  const setDateSuggestion = useSessionStore((s) => s.setDateSuggestion)
  const setSessionError = useSessionStore((s) => s.setSessionError)
  const mechanicLinks = useSessionStore((s) => s.mechanicLinks)
  const dateSuggestion = useSessionStore((s) => s.dateSuggestion)
  const sessionError = useSessionStore((s) => s.sessionError)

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
      <h2>Voice Session App</h2>

      <SessionControls onTranscriptLine={(line) => setLines((prev) => [...prev, line])} />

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
          <LiveTranscriptView lines={lines} />
        </div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <h3 style={{ fontSize: 14, opacity: 0.7 }}>Review Queue</h3>
          <ReviewQueue />
        </div>
      </div>
    </div>
  )
}
