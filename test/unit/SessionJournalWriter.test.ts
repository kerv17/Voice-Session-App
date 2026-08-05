import { describe, expect, it } from 'vitest'
import { proposeSessionJournalNote } from '../../src/main/vault/writers/SessionJournalWriter'
import { parseNote } from '../../src/main/vault/frontmatter'

const baseInput = {
  campaignRootAbsolute: '/vault/Campaigns/Test',
  sessionJournalFolder: 'Session Journals',
  sessionNumber: 36,
  fcDate: null
}

describe('proposeSessionJournalNote — combat backlink idempotency', () => {
  it('adds the combat backlink once when the combat log is first created', () => {
    const change = proposeSessionJournalNote({
      ...baseInput,
      bullets: ['The party arrives'],
      combatLogCreatedThisSession: true,
      existing: null
    })
    const occurrences = change.content.split('Combat : [[Combat Log - Session 36]]').length - 1
    expect(occurrences).toBe(1)
  })

  it('does not add a second backlink when regenerated against a disk baseline that already has one', () => {
    // Simulates: cycle 2 (combat) got approved and written to disk with the backlink already
    // present; cycle 3 (no new combat) regenerates the journal from that on-disk baseline.
    const alreadyOnDisk = proposeSessionJournalNote({
      ...baseInput,
      bullets: ['The party arrives', 'A fight breaks out'],
      combatLogCreatedThisSession: true,
      existing: null
    })
    const existing = parseNote(alreadyOnDisk.content)

    const nextCycle = proposeSessionJournalNote({
      ...baseInput,
      bullets: ['They loot the bodies'],
      combatLogCreatedThisSession: true,
      existing
    })

    const occurrences = nextCycle.content.split('Combat : [[Combat Log - Session 36]]').length - 1
    expect(occurrences).toBe(1)
    expect(nextCycle.content).toContain('They loot the bodies')
  })

  it('does not add a backlink at all when no combat occurred', () => {
    const change = proposeSessionJournalNote({
      ...baseInput,
      bullets: ['Just talking'],
      combatLogCreatedThisSession: false,
      existing: null
    })
    expect(change.content).not.toContain('Combat :')
  })
})
