import { beforeEach, describe, expect, it } from 'vitest'
import { useSessionStore } from '../../src/renderer/src/state/sessionStore'

const initialState = useSessionStore.getState()

beforeEach(() => {
  useSessionStore.setState(initialState, true)
})

describe('sessionStore — hallucination overrides', () => {
  it('has no overrides initially', () => {
    expect(useSessionStore.getState().getHallucinationOverride('Stellarius')).toBeUndefined()
  })

  it('remembers a correction and applies it to future lookups of the same text', () => {
    useSessionStore.getState().setHallucinationOverride('Stellarius', true)
    expect(useSessionStore.getState().getHallucinationOverride('Stellarius')).toBe(true)
  })

  it('matches lookups case/diacritic/trailing-punctuation-insensitively', () => {
    useSessionStore.getState().setHallucinationOverride('Antarès', true)
    expect(useSessionStore.getState().getHallucinationOverride('antares.')).toBe(true)
    expect(useSessionStore.getState().getHallucinationOverride('ANTARÈS')).toBe(true)
  })

  it('the inverse correction (confirming NOT a hallucination) also works and overwrites a prior one', () => {
    useSessionStore.getState().setHallucinationOverride('Stellarius', true)
    useSessionStore.getState().setHallucinationOverride('Stellarius', false)
    expect(useSessionStore.getState().getHallucinationOverride('Stellarius')).toBe(false)
  })

  it('does not affect overrides for different text', () => {
    useSessionStore.getState().setHallucinationOverride('Stellarius', true)
    expect(useSessionStore.getState().getHallucinationOverride('Antarès')).toBeUndefined()
  })

  it('sessionStarted/sessionStopped do not clear learned overrides', () => {
    useSessionStore.getState().setHallucinationOverride('Stellarius', true)
    useSessionStore.getState().sessionStarted({ isDryRun: true, workingRoot: '/tmp/x' })
    expect(useSessionStore.getState().getHallucinationOverride('Stellarius')).toBe(true)
    useSessionStore.getState().sessionStopped()
    expect(useSessionStore.getState().getHallucinationOverride('Stellarius')).toBe(true)
  })
})

describe('sessionStore — end of recording', () => {
  it('keeps the cards and speakers for review, until the next session starts', () => {
    const store = useSessionStore.getState()
    store.sessionStarted({ isDryRun: true, workingRoot: '/tmp/x' })
    store.upsertProposals([
      { id: 'p1', kind: 'npc', action: 'create', displayPath: 'a.md', summary: 'a', content: 'a' }
    ])
    store.setSpeakers([{ id: 0, label: 'MJ', named: true }])
    store.recordingEnded()
    expect(useSessionStore.getState()).toMatchObject({ sessionActive: false, reviewing: true, workingRoot: '/tmp/x' })
    expect(useSessionStore.getState().proposals).toHaveLength(1)
    expect(useSessionStore.getState().speakers).toHaveLength(1)

    store.sessionStarted({ isDryRun: true, workingRoot: '/tmp/y' })
    expect(useSessionStore.getState()).toMatchObject({ sessionActive: true, reviewing: false, proposals: [] })
  })
})
