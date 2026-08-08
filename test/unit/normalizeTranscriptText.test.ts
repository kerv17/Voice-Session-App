import { describe, expect, it } from 'vitest'
import { normalizeTranscriptText } from '../../src/renderer/src/state/normalizeTranscriptText'

describe('normalizeTranscriptText', () => {
  it('lowercases and trims', () => {
    expect(normalizeTranscriptText('  Stellarius  ')).toBe('stellarius')
  })

  it('strips diacritics', () => {
    expect(normalizeTranscriptText('Antarès')).toBe('antares')
  })

  it('strips trailing punctuation', () => {
    expect(normalizeTranscriptText('Stellarius.')).toBe('stellarius')
    expect(normalizeTranscriptText('Stellarius!')).toBe('stellarius')
    expect(normalizeTranscriptText('Stellarius…')).toBe('stellarius')
  })

  it('collapses internal whitespace', () => {
    expect(normalizeTranscriptText('Old  Man   Tobias')).toBe('old man tobias')
  })

  it('treats equivalent variants as identical', () => {
    const variants = ['Antarès.', 'antares', '  ANTARÈS  ', 'Antarès!']
    const normalized = new Set(variants.map(normalizeTranscriptText))
    expect(normalized.size).toBe(1)
  })

  it('only strips trailing punctuation, not punctuation mid-sentence', () => {
    expect(normalizeTranscriptText('Vous rencontrez Antarès, le roi.')).toBe('vous rencontrez antares, le roi')
  })
})
