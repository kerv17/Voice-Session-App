import { describe, expect, it } from 'vitest'
import { SonioxTurnAssembler, buildSonioxConfig, sonioxSpeakerId } from '../../src/main/transcription/SonioxStream'

const tok = (text: string, speaker: string, start: number) => ({ text, speaker, start_ms: start, end_ms: start + 100, is_final: true })

describe('sonioxSpeakerId', () => {
  it('maps "1"-based speaker strings to 0-based ids', () => {
    expect(sonioxSpeakerId('1')).toBe(0)
    expect(sonioxSpeakerId('3')).toBe(2)
    expect(sonioxSpeakerId(undefined)).toBeNull()
  })
})

describe('SonioxTurnAssembler', () => {
  it('closes a turn on <end> and keeps mid-sentence English terms intact', () => {
    const a = new SonioxTurnAssembler()
    expect(a.push([tok('Je', '2', 0), tok(' lance', '2', 100), tok(' Eldritch', '2', 200)])).toEqual([])
    expect(a.pendingText()).toBe('Je lance Eldritch')
    const turns = a.push([tok(' Blast', '2', 300), tok(' sur', '2', 400), tok(' le', '2', 500), tok(' gobelin.', '2', 600), { text: '<end>', is_final: true }])
    expect(turns).toEqual([{ speaker: 1, text: 'Je lance Eldritch Blast sur le gobelin.', start: 0, end: 0.7 }])
    expect(a.pendingText()).toBe('')
  })

  it('splits when the speaker changes without an <end>', () => {
    const a = new SonioxTurnAssembler()
    const turns = a.push([tok('Vas-y.', '1', 0), tok('Je', '2', 500), tok(' fonce.', '2', 600)])
    expect(turns).toEqual([{ speaker: 0, text: 'Vas-y.', start: 0, end: 0.1 }])
    expect(a.flush()).toEqual({ speaker: 1, text: 'Je fonce.', start: 0.5, end: 0.7 })
  })
})

describe('buildSonioxConfig', () => {
  it('hints French and English with diarization and vault terms', () => {
    const config = buildSonioxConfig({ apiKey: 'SECRET', language: 'multi', sampleRate: 48000, terms: ['Antares', 'Hex'] })
    expect(config.language_hints).toEqual(['fr', 'en'])
    expect(config.enable_speaker_diarization).toBe(true)
    expect(config.sample_rate).toBe(48000)
    expect((config.context as { terms: string[] }).terms).toEqual(['Antares', 'Hex'])
    expect(JSON.stringify(config)).not.toContain('SECRET') // key goes in the subprotocol only
  })
})
