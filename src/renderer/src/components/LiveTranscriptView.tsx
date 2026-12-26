export interface TranscriptLine {
  id: number
  text: string
  detectedLanguage: string | null
  durationMs: number
  /** When this segment finished transcribing — not when it was spoken, since that's only known
   * approximately (segment start minus recording/transcription latency isn't tracked). */
  timestamp: Date
  /** A known Whisper silence-hallucination (e.g. "...", "Thank you.") — shown greyed out rather
   * than hidden, so it's clear something was detected and deliberately excluded, not just missing.
   * Editable: classification is a heuristic guess, not a certainty, so every line is clickable to
   * flip it in either direction, no confirmation dialog — see App.tsx's toggleHallucination. */
  isHallucination: boolean
  /** Diarized voice number (Deepgram mode). The label is looked up live from the store so a
   * rename shows up on lines already displayed. */
  speakerId?: number | null
  /** Session time this line was spoken at (Deepgram mode). */
  offsetMs?: number
}

import { useSessionStore } from '../state/sessionStore'

const SPEAKER_COLORS = ['#4a9eff', '#e5a94a', '#7bd88f', '#ff6b9d', '#b48cff', '#4ad6d6', '#ff8c5a', '#c3e88d']

function formatOffset(ms: number): string {
  const t = Math.floor(ms / 1000)
  return [Math.floor(t / 3600), Math.floor((t % 3600) / 60), t % 60].map((n) => String(n).padStart(2, '0')).join(':')
}

interface LiveTranscriptViewProps {
  lines: TranscriptLine[]
  onToggleHallucination: (id: number) => void
}

export default function LiveTranscriptView({
  lines,
  onToggleHallucination
}: LiveTranscriptViewProps): React.JSX.Element {
  const speakers = useSessionStore((s) => s.speakers)
  const interimText = useSessionStore((s) => s.interimText)
  const labelFor = (id: number): string => speakers.find((s) => s.id === id)?.label ?? `Locuteur ${id + 1}`
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      {lines.map((line) => {
        const hasSpeaker = typeof line.speakerId === 'number'
        const color = hasSpeaker ? SPEAKER_COLORS[line.speakerId! % SPEAKER_COLORS.length] : '#4a9eff'
        return (
        <div
          key={line.id}
          onClick={hasSpeaker ? undefined : () => onToggleHallucination(line.id)}
          title={
            line.isHallucination
              ? 'Click to confirm this is real speech (will be sent to extraction)'
              : 'Click to mark as a hallucination (excludes it from extraction)'
          }
          style={{
            borderLeft: `3px solid ${line.isHallucination ? '#555' : color}`,
            paddingLeft: 8,
            opacity: line.isHallucination ? 0.4 : 1,
            cursor: hasSpeaker ? 'default' : 'pointer'
          }}
        >
          {hasSpeaker || line.offsetMs !== undefined ? (
            <div style={{ fontSize: 11, opacity: 0.8 }}>
              {line.offsetMs !== undefined ? formatOffset(line.offsetMs) : line.timestamp.toLocaleTimeString()}
              {hasSpeaker && <strong style={{ color, marginLeft: 6 }}>{labelFor(line.speakerId!)}</strong>}
            </div>
          ) : (
            <div style={{ fontSize: 11, opacity: 0.6 }}>
              {line.timestamp.toLocaleTimeString()} · {line.detectedLanguage ?? 'unknown'} ·{' '}
              {Math.round(line.durationMs)}ms
              {line.isHallucination ? ' · likely hallucination, excluded' : ''}
            </div>
          )}
          <div>{line.text}</div>
        </div>
        )
      })}
      {interimText && <div style={{ opacity: 0.45, fontStyle: 'italic', paddingLeft: 11 }}>{interimText}</div>}
    </div>
  )
}
