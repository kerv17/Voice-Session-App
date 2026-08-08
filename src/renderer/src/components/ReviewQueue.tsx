import { useState } from 'react'
import { useSessionStore } from '../state/sessionStore'
import { diffLines } from '../lineDiff'
import type { ProposalView } from '@shared/types'

function DiffView({ previous, next }: { previous: string; next: string }): React.JSX.Element {
  const lines = diffLines(previous, next)
  return (
    <pre
      style={{
        whiteSpace: 'pre-wrap',
        background: '#141414',
        padding: 8,
        borderRadius: 4,
        marginTop: 6,
        fontSize: 12,
        maxHeight: 240,
        overflow: 'auto'
      }}
    >
      {lines.map((line, i) => {
        const prefix = line.type === 'add' ? '+ ' : line.type === 'remove' ? '- ' : '  '
        const color = line.type === 'add' ? '#4caf50' : line.type === 'remove' ? '#ff6b6b' : undefined
        const background =
          line.type === 'add' ? 'rgba(76, 175, 80, 0.12)' : line.type === 'remove' ? 'rgba(255, 107, 107, 0.12)' : undefined
        return (
          <div key={i} style={{ color, background }}>
            {prefix + line.text}
          </div>
        )
      })}
    </pre>
  )
}

function ProposalCard({ proposal }: { proposal: ProposalView }): React.JSX.Element {
  const removeProposal = useSessionStore((s) => s.removeProposal)
  const [expanded, setExpanded] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const approve = async (): Promise<void> => {
    setBusy(true)
    setError(null)
    try {
      await window.api.approveProposal({ id: proposal.id })
      removeProposal(proposal.id)
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const reject = async (): Promise<void> => {
    setBusy(true)
    setError(null)
    try {
      await window.api.rejectProposal(proposal.id)
      removeProposal(proposal.id)
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div style={{ border: '1px solid #444', borderRadius: 6, padding: 10, marginBottom: 8 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13 }}>
        <span
          style={{
            padding: '2px 6px',
            borderRadius: 4,
            background: proposal.action === 'create' ? '#2e7d32' : '#455a64',
            fontSize: 11
          }}
        >
          {proposal.action}
        </span>
        <span style={{ opacity: 0.7, fontSize: 11 }}>{proposal.kind}</span>
        <span style={{ flex: 1 }}>{proposal.summary}</span>
      </div>
      <div style={{ fontSize: 11, opacity: 0.6, marginTop: 4 }}>{proposal.displayPath}</div>
      <button onClick={() => setExpanded((e) => !e)} style={{ fontSize: 11, marginTop: 6 }}>
        {expanded ? 'Hide content' : proposal.previousContent !== undefined ? 'Show diff' : 'Show content'}
      </button>
      {expanded &&
        (proposal.previousContent !== undefined ? (
          <DiffView previous={proposal.previousContent} next={proposal.content} />
        ) : (
          <pre
            style={{
              whiteSpace: 'pre-wrap',
              background: '#141414',
              padding: 8,
              borderRadius: 4,
              marginTop: 6,
              fontSize: 12,
              maxHeight: 240,
              overflow: 'auto'
            }}
          >
            {proposal.content}
          </pre>
        ))}
      {error && <div style={{ color: '#ff6b6b', fontSize: 12, marginTop: 4 }}>{error}</div>}
      <div style={{ marginTop: 8, display: 'flex', gap: 8 }}>
        <button onClick={approve} disabled={busy} style={{ padding: '4px 10px' }}>
          Approve
        </button>
        <button onClick={reject} disabled={busy} style={{ padding: '4px 10px' }}>
          Reject
        </button>
      </div>
    </div>
  )
}

export default function ReviewQueue(): React.JSX.Element {
  const proposals = useSessionStore((s) => s.proposals)

  if (proposals.length === 0) {
    return <div style={{ opacity: 0.5, fontSize: 13 }}>No pending proposals yet.</div>
  }

  return (
    <div>
      {proposals.map((p) => (
        <ProposalCard key={p.id} proposal={p} />
      ))}
    </div>
  )
}
