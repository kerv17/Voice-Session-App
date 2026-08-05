import { describe, expect, it } from 'vitest'
import { SessionState } from '../../src/main/session/SessionState'
import type { MatchResult } from '../../src/main/vault/NoteMatcher'
import type { ProposedChange } from '../../src/main/vault/NoteWriter'

function makeChange(overrides: Partial<ProposedChange> = {}): ProposedChange {
  return {
    kind: 'npc',
    action: 'create',
    path: '/vault/NPCs/Brannoc.md',
    content: '---\ntype: npc\n---\nfacts',
    summary: 'Create npc "Brannoc"',
    ...overrides
  }
}

const resolution: MatchResult = {
  action: 'create',
  targetPath: '/vault/NPCs/Brannoc.md',
  displayName: 'Brannoc',
  confidence: 'new',
  reason: 'First mention this session'
}

describe('SessionState', () => {
  it('remembers a resolution by normalized name, diacritic/case-insensitively', () => {
    const session = new SessionState('campaign-1', 36, null)
    session.rememberResolution('Brannoc', resolution)
    expect(session.resolutionFor('brannoc')).toEqual(resolution)
    expect(session.resolutionFor('BRANNOC')).toEqual(resolution)
    expect(session.resolutionFor('Unrelated Name')).toBeUndefined()
  })

  it('tracks a new pending proposal and reuses the same id when updated', () => {
    const session = new SessionState('campaign-1', 36, null)
    const first = session.trackNew('/vault/NPCs/Brannoc.md', makeChange(), ['fact one'])
    expect(session.pendingAt('/vault/NPCs/Brannoc.md')).toBe(first)

    const second = session.updatePending(
      '/vault/NPCs/Brannoc.md',
      makeChange({ action: 'update', summary: 'Update npc "Brannoc"' }),
      ['fact one', 'fact two']
    )
    expect(second.id).toBe(first.id)
    expect(second.factsSoFar).toEqual(['fact one', 'fact two'])
    expect(session.allPending()).toHaveLength(1)
  })

  it('resolves and looks up a proposal by id, and by the path it lives at', () => {
    const session = new SessionState('campaign-1', 36, null)
    const tracked = session.trackNew('/vault/NPCs/Brannoc.md', makeChange(), [])
    expect(session.resolveProposal(tracked.id)).toBe(tracked)
    expect(session.pathForProposalId(tracked.id)).toBe('/vault/NPCs/Brannoc.md')
    expect(session.resolveProposal('does-not-exist')).toBeUndefined()
  })

  it('clearPending removes a proposal so a later mention starts fresh', () => {
    const session = new SessionState('campaign-1', 36, null)
    const tracked = session.trackNew('/vault/NPCs/Brannoc.md', makeChange(), [])
    session.clearPending('/vault/NPCs/Brannoc.md')
    expect(session.pendingAt('/vault/NPCs/Brannoc.md')).toBeUndefined()
    expect(session.resolveProposal(tracked.id)).toBeUndefined()
  })

  it('filters out facts that were previously rejected for that path, case/diacritic-insensitively', () => {
    const session = new SessionState('campaign-1', 36, null)
    session.markFactsRejected('/vault/NPCs/Brannoc.md', ['Works at the tavern'])
    const filtered = session.filterRejectedFacts('/vault/NPCs/Brannoc.md', [
      'WORKS AT THE TAVERN',
      'Has a scar on his cheek'
    ])
    expect(filtered).toEqual(['Has a scar on his cheek'])
  })

  it('rejected facts are scoped per path, not global', () => {
    const session = new SessionState('campaign-1', 36, null)
    session.markFactsRejected('/vault/NPCs/Brannoc.md', ['Owns a dog'])
    const filtered = session.filterRejectedFacts('/vault/NPCs/Ossian.md', ['Owns a dog'])
    expect(filtered).toEqual(['Owns a dog'])
  })

  it('accumulates session bullets and combat events across calls, and clears on demand', () => {
    const session = new SessionState('campaign-1', 36, null)
    expect(session.addSessionBullets(['bullet one'])).toEqual(['bullet one'])
    expect(session.addSessionBullets(['bullet two'])).toEqual(['bullet one', 'bullet two'])
    session.clearSessionBulletsBuffer()
    expect(session.addSessionBullets(['bullet three'])).toEqual(['bullet three'])

    const event = { participants: ['Brannoc'], location: null, summary: 'A skirmish' }
    expect(session.addCombatEvents([event])).toEqual([event])
    session.clearCombatEventsBuffer()
    expect(session.addCombatEvents([])).toEqual([])
  })

  it('carries a seeded in-game date and allows it to be advanced', () => {
    const session = new SessionState('campaign-1', 36, '591-04-20')
    expect(session.currentInGameDate).toBe('591-04-20')
    session.currentInGameDate = '591-04-21'
    expect(session.currentInGameDate).toBe('591-04-21')
  })
})
