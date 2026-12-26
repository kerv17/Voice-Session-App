import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  SessionTranscriptLog,
  formatOffset,
  formatTranscriptLine,
  transcriptNotePath
} from '../../src/main/session/SessionTranscriptLog'

let dir: string

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'transcript-log-test-'))
})

afterEach(async () => {
  await rm(dir, { recursive: true, force: true })
})

describe('formatOffset', () => {
  it('formats as hh:mm:ss', () => {
    expect(formatOffset(0)).toBe('00:00:00')
    expect(formatOffset(3_723_000)).toBe('01:02:03')
  })
})

describe('formatTranscriptLine', () => {
  it('includes the speaker when known', () => {
    expect(formatTranscriptLine({ text: ' Je fouille le coffre. ', speaker: 'Aiko (Kenji)', offsetMs: 5000 })).toBe(
      '[00:00:05] **Aiko (Kenji) :** Je fouille le coffre.'
    )
  })

  it('omits the speaker when unknown', () => {
    expect(formatTranscriptLine({ text: 'Bonjour', speaker: null, offsetMs: 0 })).toBe('[00:00:00] Bonjour')
  })
})

describe('SessionTranscriptLog', () => {
  it('creates the note with frontmatter, then appends lines in order', async () => {
    const path = transcriptNotePath(dir, 'Journal de la Compagnie', 4)
    const log = new SessionTranscriptLog(path, 4, new Date('2026-12-08T20:00:00Z'))
    void log.append({ text: 'Premier', speaker: 'MJ', offsetMs: 1000 })
    void log.append({ text: '   ', speaker: null, offsetMs: 1500 })
    void log.append({ text: 'Deuxième', speaker: null, offsetMs: 2000 })
    await log.flush()

    const content = await readFile(path, 'utf-8')
    expect(content.startsWith('---\nsession: 4\ndate: 2026-12-08\n')).toBe(true)
    expect(content).toContain('# Session 4 - Transcription')
    expect(content.indexOf('**MJ :** Premier')).toBeLessThan(content.indexOf('Deuxième'))
    expect(log.entries).toHaveLength(2)
  })

  it('appends a resume marker instead of overwriting an existing transcript', async () => {
    const path = transcriptNotePath(dir, 'Journal', 1)
    const first = new SessionTranscriptLog(path, 1)
    await first.append({ text: 'Avant', speaker: null, offsetMs: 0 })
    const second = new SessionTranscriptLog(path, 1)
    await second.append({ text: 'Après', speaker: null, offsetMs: 0 })

    const content = await readFile(path, 'utf-8')
    expect(content).toContain('Avant')
    expect(content).toContain('Reprise')
    expect(content).toContain('Après')
    expect(content.match(/# Session 1/g)).toHaveLength(1)
  })
})

describe('SessionTranscriptLog.relabel', () => {
  it('renames a diarized speaker on every line already written', async () => {
    const path = transcriptNotePath(dir, 'Journal', 2)
    const log = new SessionTranscriptLog(path, 2)
    void log.append({ text: 'Je lance Eldritch Blast.', speaker: 'Locuteur 2', speakerId: 1, offsetMs: 0 })
    void log.append({ text: 'Touché.', speaker: 'Locuteur 1', speakerId: 0, offsetMs: 1000 })
    await log.relabel(1, 'Kenji')

    const content = await readFile(path, 'utf-8')
    expect(content).toContain('**Kenji :** Je lance Eldritch Blast.')
    expect(content).toContain('**Locuteur 1 :** Touché.')
    expect(content).not.toContain('Locuteur 2')
    expect(content.match(/# Session 2/g)).toHaveLength(1)
  })
})
