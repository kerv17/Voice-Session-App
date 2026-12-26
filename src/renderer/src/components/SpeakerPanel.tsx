import { useEffect, useState } from 'react'
import { useSessionStore } from '../state/sessionStore'

const DM_LABEL = 'MJ'

/**
 * Deepgram tells voices apart but can't know who they are, so each new voice shows up here as
 * "Locuteur N" and the DM picks a name once (tip: have everyone say a sentence at the start).
 * Renaming relabels every line already in the transcript note too.
 */
export default function SpeakerPanel(): React.JSX.Element | null {
  const speakers = useSessionStore((s) => s.speakers)
  const setSpeakers = useSessionStore((s) => s.setSpeakers)
  const sessionActive = useSessionStore((s) => s.sessionActive || s.reviewing)
  const [party, setParty] = useState<string[]>([])
  const [custom, setCustom] = useState<Record<number, string>>({})

  useEffect(() => {
    if (sessionActive) void window.api.listParty().then(setParty)
    else setParty([])
  }, [sessionActive])

  if (!sessionActive || speakers.length === 0) return null

  const rename = async (speakerId: number, label: string): Promise<void> => {
    setSpeakers(await window.api.setSpeakerLabel({ speakerId, label }))
  }

  const options = [DM_LABEL, ...party]

  return (
    <div style={{ marginBottom: 12, fontSize: 13 }}>
      <div style={{ opacity: 0.7, marginBottom: 4 }}>
        Voices ({speakers.filter((s) => !s.named).length} unnamed) · pick who each voice is; earlier lines update too
      </div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12 }}>
        {speakers.map((s) => {
          const isCustom = s.named && !options.includes(s.label)
          return (
            <label key={s.id} style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <span style={{ opacity: 0.6 }}>Locuteur {s.id + 1}</span>
              <select
                value={s.named ? (isCustom ? '__custom' : s.label) : ''}
                onChange={(e) => {
                  const v = e.target.value
                  if (v === '__custom') setCustom((c) => ({ ...c, [s.id]: isCustom ? s.label : '' }))
                  else void rename(s.id, v)
                }}
              >
                <option value="">(unnamed)</option>
                {options.map((o) => (
                  <option key={o} value={o}>
                    {o}
                  </option>
                ))}
                <option value="__custom">Other…</option>
              </select>
              {(custom[s.id] !== undefined || isCustom) && (
                <input
                  style={{ width: 110 }}
                  placeholder="Name"
                  defaultValue={isCustom ? s.label : ''}
                  onBlur={(e) => void rename(s.id, e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') void rename(s.id, (e.target as HTMLInputElement).value)
                  }}
                />
              )}
            </label>
          )
        })}
      </div>
    </div>
  )
}
