import { describe, expect, it } from 'vitest'
import { mergeFrontmatter, parseNote, stringifyNote } from '../../src/main/vault/frontmatter'

describe('parseNote', () => {
  it('parses frontmatter and body separately', () => {
    const { data, body } = parseNote('---\naliases: [Fireball]\n---\nA fiery explosion.\n')
    expect(data.aliases).toEqual(['Fireball'])
    expect(body.trim()).toBe('A fiery explosion.')
  })

  it('round-trips a real terse note with no frontmatter at all, untouched', () => {
    const raw = 'Rholan tient la taverne du port. Il connaît tous les marins de passage.\n'
    const { data, body } = parseNote(raw)
    expect(data).toEqual({})
    expect(body).toBe(raw)
  })
})

describe('mergeFrontmatter', () => {
  it('unions and dedupes array fields rather than overwriting', () => {
    const merged = mergeFrontmatter({ aliases: ['Rholan'] }, { aliases: ['Rholan', 'le tenancier'] })
    expect(merged.aliases).toEqual(['Rholan', 'le tenancier'])
  })

  it('keeps an existing scalar value rather than clobbering a human edit', () => {
    const merged = mergeFrontmatter({ campaign: 'Hand-Edited Name' }, { campaign: 'Tool Guess' })
    expect(merged.campaign).toBe('Hand-Edited Name')
  })

  it('fills in a field that was missing', () => {
    const merged = mergeFrontmatter({}, { type: 'npc' })
    expect(merged.type).toBe('npc')
  })
})

describe('stringifyNote', () => {
  it('returns the body unchanged when there is no frontmatter to write', () => {
    expect(stringifyNote({}, 'Just prose.\n')).toBe('Just prose.\n')
  })

  it('round-trips through parseNote', () => {
    const content = stringifyNote({ aliases: ['Fireball'], type: 'spell' }, 'A fiery explosion.\n')
    const { data, body } = parseNote(content)
    expect(data).toEqual({ aliases: ['Fireball'], type: 'spell' })
    expect(body.trim()).toBe('A fiery explosion.')
  })
})
