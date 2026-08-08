import { describe, expect, it } from 'vitest'
import { buildExtractionUserPrompt, buildKnownContextBlock } from '../../src/main/llm/prompts/extraction.prompt'

describe('buildKnownContextBlock', () => {
  it('returns null when there is nothing to include', () => {
    expect(buildKnownContextBlock([], [])).toBeNull()
  })

  it('lists fresh entities with their facts and stale ones by name only', () => {
    const block = buildKnownContextBlock(
      [{ name: 'Brannoc', facts: ['Owns the tavern', 'Has a scar'] }],
      [{ name: 'Ossian' }]
    )
    expect(block).toContain('Recently active:')
    expect(block).toContain('- Brannoc: Owns the tavern; Has a scar')
    expect(block).toContain('Mentioned earlier (name only):')
    expect(block).toContain('- Ossian')
    expect(block).not.toContain('Ossian:')
  })
})

describe('buildExtractionUserPrompt', () => {
  it('prepends the known-context block before the transcript slice when provided', () => {
    const prompt = buildExtractionUserPrompt('someone says hello', 'english', 'KNOWN CONTEXT — stuff')
    expect(prompt.indexOf('KNOWN CONTEXT')).toBeGreaterThanOrEqual(0)
    expect(prompt.indexOf('KNOWN CONTEXT')).toBeLessThan(prompt.indexOf('Transcript slice'))
  })

  it('omits the context section when null or absent', () => {
    expect(buildExtractionUserPrompt('someone says hello', 'english', null).startsWith('Transcript slice')).toBe(true)
    expect(buildExtractionUserPrompt('someone says hello', 'english').startsWith('Transcript slice')).toBe(true)
  })
})
