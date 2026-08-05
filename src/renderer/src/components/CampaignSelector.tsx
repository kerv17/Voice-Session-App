import { useEffect } from 'react'
import { useSessionStore } from '../state/sessionStore'

export default function CampaignSelector({ disabled }: { disabled: boolean }): React.JSX.Element {
  const campaigns = useSessionStore((s) => s.campaigns)
  const setCampaigns = useSessionStore((s) => s.setCampaigns)
  const selectedCampaignId = useSessionStore((s) => s.selectedCampaignId)
  const setSelectedCampaignId = useSessionStore((s) => s.setSelectedCampaignId)
  const sessionNumber = useSessionStore((s) => s.sessionNumber)
  const setSessionNumber = useSessionStore((s) => s.setSessionNumber)

  useEffect(() => {
    void window.api.listCampaigns().then((list) => {
      setCampaigns(list)
      const firstRecognized = list.find((c) => c.recognized)
      if (firstRecognized && !selectedCampaignId) setSelectedCampaignId(firstRecognized.id)
    })
    // Only on mount — the campaign list doesn't change while the app is running.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
      <select
        value={selectedCampaignId}
        onChange={(e) => setSelectedCampaignId(e.target.value)}
        disabled={disabled}
        style={{ maxWidth: 260 }}
      >
        <option value="">Select campaign…</option>
        {campaigns.map((c) => (
          <option key={c.id} value={c.id} disabled={!c.recognized}>
            {c.displayName}
          </option>
        ))}
      </select>
      <label style={{ fontSize: 13, display: 'flex', alignItems: 'center', gap: 4 }}>
        Session #
        <input
          type="number"
          min={1}
          value={sessionNumber}
          onChange={(e) => setSessionNumber(Math.max(1, Number(e.target.value) || 1))}
          disabled={disabled}
          style={{ width: 60 }}
        />
      </label>
    </div>
  )
}
