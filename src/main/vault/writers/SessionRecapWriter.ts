import { join } from 'node:path'
import { stringifyNote, type ParsedNote } from '../frontmatter'
import type { ProposedChange } from '../NoteWriter'

export interface SessionRecapInput {
  campaignRootAbsolute: string
  sessionJournalFolder: string
  sessionNumber: number
  campaign: string
  date: string
  /** LLM-written markdown body (Résumé / Qui a fait quoi / …). */
  recapMarkdown: string
  existing: ParsedNote | null
}

export function sessionRecapPath(campaignRootAbsolute: string, sessionJournalFolder: string, sessionNumber: number): string {
  return join(campaignRootAbsolute, sessionJournalFolder, `Session ${sessionNumber} - Récapitulatif.md`)
}

/**
 * The end-of-session recap lives in its own note beside "Session N.md" rather than inside it:
 * the journal is append-only bullets built live, the recap is regenerated as a whole, and keeping
 * them apart means a regenerate never touches hand-edited journal text. Regenerating replaces the
 * recap note's body (it's entirely tool-written) but keeps any frontmatter the DM added.
 */
export function proposeSessionRecapNote(input: SessionRecapInput): ProposedChange {
  const path = sessionRecapPath(input.campaignRootAbsolute, input.sessionJournalFolder, input.sessionNumber)
  const header =
    `# Session ${input.sessionNumber} - Récapitulatif\n\n` +
    `Journal : [[Session ${input.sessionNumber}]] · Transcription : [[Session ${input.sessionNumber} - Transcription]]\n\n`
  const body = `${header}${input.recapMarkdown.trim()}\n`

  const baseFrontmatter = {
    tags: ['session-recap'],
    campaign: input.campaign,
    session: input.sessionNumber,
    date: input.date,
    'generated-by': 'dnd-session-summarizer'
  }

  if (!input.existing) {
    return {
      kind: 'sessionRecap',
      action: 'create',
      path,
      content: stringifyNote(baseFrontmatter, body),
      summary: `Create recap for session ${input.sessionNumber}`
    }
  }

  return {
    kind: 'sessionRecap',
    action: 'update',
    path,
    content: stringifyNote({ ...input.existing.data, ...baseFrontmatter }, body),
    summary: `Regenerate recap for session ${input.sessionNumber}`,
    previousContent: stringifyNote(input.existing.data, input.existing.body)
  }
}
