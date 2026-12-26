import { describe, expect, it } from 'vitest'
import { join } from 'node:path'
import { proposeSessionRecapNote } from '../../src/main/vault/writers/SessionRecapWriter'
import { parseNote } from '../../src/main/vault/frontmatter'

const base = {
  campaignRootAbsolute: '/vault/Campaigns/Chronique',
  sessionJournalFolder: 'Journal de la Compagnie',
  sessionNumber: 7,
  campaign: 'Chronique des mondes magiques',
  date: '2026-12-08',
  recapMarkdown: '## Résumé\nLe groupe arrive à [[Port Ashgate]].\n'
}

describe('proposeSessionRecapNote', () => {
  it('creates a recap note next to the journal, linking the journal and transcript', () => {
    const change = proposeSessionRecapNote({ ...base, existing: null })
    expect(change.kind).toBe('sessionRecap')
    expect(change.action).toBe('create')
    expect(change.path).toBe(join(base.campaignRootAbsolute, base.sessionJournalFolder, 'Session 7 - Récapitulatif.md'))

    const parsed = parseNote(change.content)
    expect(parsed.data.session).toBe(7)
    expect(parsed.data.tags).toEqual(['session-recap'])
    expect(parsed.body).toContain('[[Session 7]]')
    expect(parsed.body).toContain('[[Session 7 - Transcription]]')
    expect(parsed.body).toContain('[[Port Ashgate]]')
  })

  it('replaces the body on regenerate but keeps frontmatter the DM added', () => {
    const change = proposeSessionRecapNote({
      ...base,
      recapMarkdown: '## Résumé\nNouveau texte.',
      existing: { data: { rating: 5 }, body: 'Ancien texte.' }
    })
    expect(change.action).toBe('update')
    const parsed = parseNote(change.content)
    expect(parsed.data.rating).toBe(5)
    expect(parsed.body).toContain('Nouveau texte.')
    expect(parsed.body).not.toContain('Ancien texte.')
    expect(change.previousContent).toContain('Ancien texte.')
  })
})
