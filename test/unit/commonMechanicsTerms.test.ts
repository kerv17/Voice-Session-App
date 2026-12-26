import { describe, expect, it } from 'vitest'
import { DEFAULT_MECHANICS_GROUPS, enabledGroupTerms } from '../../src/shared/commonMechanicsTerms'

describe('enabledGroupTerms', () => {
  it('returns only terms from enabled groups, deduplicated and trimmed', () => {
    const terms = enabledGroupTerms([
      { id: 'a', name: 'A', enabled: true, terms: ['Advantage', ' Prone ', ''] },
      { id: 'b', name: 'B', enabled: false, terms: ['Stunned'] },
      { id: 'c', name: 'C', enabled: true, terms: ['prone', 'Short Rest'] }
    ])
    expect(terms).toEqual(['Advantage', 'Prone', 'Short Rest'])
  })

  it('ships default groups with unique ids and no monsters', () => {
    const ids = DEFAULT_MECHANICS_GROUPS.map((g) => g.id)
    expect(new Set(ids).size).toBe(ids.length)
    expect(enabledGroupTerms(DEFAULT_MECHANICS_GROUPS)).not.toContain('Goblin')
    expect(DEFAULT_MECHANICS_GROUPS.find((g) => g.id === 'conditions')?.terms).toContain('Prone')
  })
})
