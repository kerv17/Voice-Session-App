import { describe, expect, it } from 'vitest'
import { buildDeepgramUrl, groupWordsBySpeaker, prepareKeyterms } from '../../src/main/transcription/DeepgramStream'
import { extractWikilinkLabels } from '../../src/main/vault/wikilinks'

describe('groupWordsBySpeaker', () => {
  it('splits a final result into consecutive same-speaker turns', () => {
    const turns = groupWordsBySpeaker([
      { word: 'je', punctuated_word: 'Je', start: 0, end: 0.2, speaker: 0 },
      { word: 'lance', punctuated_word: 'lance', start: 0.2, end: 0.5, speaker: 0 },
      { word: 'eldritch', punctuated_word: 'Eldritch', start: 0.5, end: 0.9, speaker: 0 },
      { word: 'blast', punctuated_word: 'Blast.', start: 0.9, end: 1.2, speaker: 0 },
      { word: 'touché', punctuated_word: 'Touché.', start: 1.5, end: 1.9, speaker: 1 }
    ])
    expect(turns).toEqual([
      { speaker: 0, text: 'Je lance Eldritch Blast.', start: 0, end: 1.2 },
      { speaker: 1, text: 'Touché.', start: 1.5, end: 1.9 }
    ])
  })

  it('uses null when diarization gave no speaker', () => {
    expect(groupWordsBySpeaker([{ word: 'bonjour', start: 0, end: 1 }])[0].speaker).toBeNull()
  })
})

describe('prepareKeyterms', () => {
  it('dedupes case-insensitively, drops blanks and caps the count', () => {
    expect(prepareKeyterms(['Kenji', ' kenji ', '', 'Eldritch Blast', 'Aomori'], 2)).toEqual(['Kenji', 'Eldritch Blast'])
  })
})

describe('buildDeepgramUrl', () => {
  it('requests diarized multilingual Nova-3 with one keyterm param per term', () => {
    const url = new URL(
      buildDeepgramUrl({ apiKey: 'SECRETKEY', language: 'multi', sampleRate: 48000, keyterms: ['Eldritch Blast', 'Antares'] })
    )
    expect(url.searchParams.get('model')).toBe('nova-3')
    expect(url.searchParams.get('language')).toBe('multi')
    expect(url.searchParams.get('diarize')).toBe('true')
    expect(url.searchParams.get('sample_rate')).toBe('48000')
    expect(url.searchParams.get('endpointing')).toBe('100')
    expect(url.searchParams.getAll('keyterm')).toEqual(['Eldritch Blast', 'Antares'])
    expect(url.toString()).not.toContain('SECRETKEY') // the key goes in the subprotocol, never the URL
  })
})

describe('extractWikilinkLabels', () => {
  it('returns display text for aliased and plain links, skipping embeds and paths', () => {
    const note = 'Sorts: [[eldritch-blast-xphb|Eldritch Blast]], [[Hex]], ![[portrait.png]], [[Mechanics/CLI/x|]] [[Antares#Bio]]'
    expect(extractWikilinkLabels(note)).toEqual(['Eldritch Blast', 'Hex', 'Antares'])
  })
})
