export interface TranscriptLine {
  id: number
  text: string
  detectedLanguage: string | null
  durationMs: number
  /** When this segment finished transcribing — not when it was spoken, since that's only known
   * approximately (segment start minus recording/transcription latency isn't tracked). */
  timestamp: Date
  /** A known Whisper silence-hallucination (e.g. "...", "Thank you.") — shown greyed out rather
   * than hidden, so it's clear something was detected and deliberately excluded, not just missing. */
  isHallucination: boolean
}

export default function LiveTranscriptView({ lines }: { lines: TranscriptLine[] }): React.JSX.Element {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      {lines.map((line) => (
        <div
          key={line.id}
          style={{
            borderLeft: `3px solid ${line.isHallucination ? '#555' : '#4a9eff'}`,
            paddingLeft: 8,
            opacity: line.isHallucination ? 0.4 : 1
          }}
        >
          <div style={{ fontSize: 11, opacity: 0.6 }}>
            {line.timestamp.toLocaleTimeString()} · {line.detectedLanguage ?? 'unknown'} ·{' '}
            {Math.round(line.durationMs)}ms
            {line.isHallucination ? ' · likely hallucination, excluded' : ''}
          </div>
          <div>{line.text}</div>
        </div>
      ))}
    </div>
  )
}
