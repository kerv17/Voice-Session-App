import { useState } from 'react'
import { DEFAULT_MECHANICS_GROUPS, enabledGroupTerms, type TermGroup } from '@shared/commonMechanicsTerms'

interface Props {
  groups: TermGroup[]
  onChange: (groups: TermGroup[]) => void
}

/** Switch whole groups of key terms on and off, edit a group's terms, or add/remove groups. */
export default function TermGroupsEditor({ groups, onChange }: Props): React.JSX.Element {
  const [openId, setOpenId] = useState<string | null>(null)
  const [draft, setDraft] = useState('')

  const update = (id: string, patch: Partial<TermGroup>): void =>
    onChange(groups.map((g) => (g.id === id ? { ...g, ...patch } : g)))

  const open = (group: TermGroup): void => {
    setOpenId(openId === group.id ? null : group.id)
    setDraft(group.terms.join('\n'))
  }

  const addGroup = (): void => {
    const id = `custom-${Date.now()}`
    onChange([...groups, { id, name: 'New group', enabled: true, terms: [] }])
    setOpenId(id)
    setDraft('')
  }

  // Default groups the DM deleted, so they can be brought back one at a time.
  const missingDefaults = DEFAULT_MECHANICS_GROUPS.filter((d) => !groups.some((g) => g.id === d.id))
  const activeCount = enabledGroupTerms(groups).length

  return (
    <div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, marginBottom: 6 }}>
        <span style={{ opacity: 0.8, flex: 1 }}>{activeCount} terms active</span>
        <button style={{ fontSize: 11 }} onClick={() => onChange(groups.map((g) => ({ ...g, enabled: true })))}>
          All on
        </button>
        <button style={{ fontSize: 11 }} onClick={() => onChange(groups.map((g) => ({ ...g, enabled: false })))}>
          All off
        </button>
      </div>

      {groups.map((group) => (
        <div key={group.id} style={{ borderBottom: '1px solid #2a2a2a', padding: '4px 0' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12 }}>
            <input type="checkbox" checked={group.enabled} onChange={(e) => update(group.id, { enabled: e.target.checked })} />
            <span style={{ flex: 1, opacity: group.enabled ? 1 : 0.5 }}>
              {group.name} <span style={{ opacity: 0.5 }}>({group.terms.length})</span>
            </span>
            <button style={{ fontSize: 11 }} onClick={() => open(group)}>
              {openId === group.id ? 'Close' : 'Edit'}
            </button>
            <button
              style={{ fontSize: 11 }}
              title="Remove this group"
              onClick={() => onChange(groups.filter((g) => g.id !== group.id))}
            >
              ✕
            </button>
          </div>
          {openId === group.id && (
            <div style={{ marginTop: 6 }}>
              <input
                defaultValue={group.name}
                onBlur={(e) => update(group.id, { name: e.target.value })}
                style={{ width: '100%', fontSize: 12, marginBottom: 4, boxSizing: 'border-box' }}
              />
              <textarea
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onBlur={() => update(group.id, { terms: draft.split('\n').map((t) => t.trim()).filter(Boolean) })}
                rows={6}
                placeholder="One term per line"
                style={{ width: '100%', fontSize: 12, fontFamily: 'monospace', boxSizing: 'border-box' }}
              />
            </div>
          )}
        </div>
      ))}

      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 6 }}>
        <button style={{ fontSize: 11 }} onClick={addGroup}>
          + Add group
        </button>
        {missingDefaults.map((d) => (
          <button key={d.id} style={{ fontSize: 11 }} onClick={() => onChange([...groups, d])}>
            + {d.name}
          </button>
        ))}
        <button style={{ fontSize: 11, marginLeft: 'auto' }} onClick={() => onChange(DEFAULT_MECHANICS_GROUPS)}>
          Reset to defaults
        </button>
      </div>
    </div>
  )
}
