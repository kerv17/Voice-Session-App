import { join } from 'node:path'
import { stringifyNote } from '../frontmatter'
import type { ProposedChange } from '../NoteWriter'
import type { ParsedNote } from '../frontmatter'

export interface SessionJournalInput {
  campaignRootAbsolute: string
  sessionJournalFolder: string
  sessionNumber: number
  bullets: string[]
  /** Suggested in-game date from InGameDateTracker — every campaign gets fc-date going
   * forward, not just the ones that already used it. Editable by the DM before writing. */
  fcDate: string | null
  /** Set when this slice also produced a combat log for this session, so the journal entry
   * links to it (`Combat: [[Combat Log - Session N]]`) rather than the two staying disconnected. */
  combatLogCreatedThisSession: boolean
  existing: ParsedNote | null
}

export function proposeSessionJournalNote(input: SessionJournalInput): ProposedChange {
  const path = join(input.campaignRootAbsolute, input.sessionJournalFolder, `Session ${input.sessionNumber}.md`)

  const combatBacklink = `[[Combat Log - Session ${input.sessionNumber}]]`
  const bulletLines = input.bullets.map((b) => `- ${b}`)
  // Idempotent: this proposal may be regenerated from an on-disk body that already has the
  // backlink (e.g. the combat log was approved on an earlier cycle, the journal wasn't) — only
  // add it once, ever, rather than trusting the caller to know it was already written.
  const alreadyLinked = input.existing?.body.includes(combatBacklink) ?? false
  if (input.combatLogCreatedThisSession && !alreadyLinked) {
    bulletLines.push(`- Combat : ${combatBacklink}`)
  }
  const bulletsText = bulletLines.join('\n')

  if (!input.existing) {
    const frontmatter: Record<string, unknown> = {}
    if (input.fcDate) frontmatter['fc-date'] = input.fcDate
    return {
      kind: 'sessionJournal',
      action: 'create',
      path,
      content: stringifyNote(frontmatter, bulletsText),
      summary: `Create session journal for session ${input.sessionNumber}`
    }
  }

  const data = { ...input.existing.data }
  if (input.fcDate && !data['fc-date']) data['fc-date'] = input.fcDate
  const body = bulletLines.length > 0 ? `${input.existing.body.trimEnd()}\n${bulletsText}\n` : input.existing.body

  return {
    kind: 'sessionJournal',
    action: 'update',
    path,
    content: stringifyNote(data, body),
    summary: `Append ${input.bullets.length} bullet(s) to session ${input.sessionNumber} journal`,
    previousContent: stringifyNote(input.existing.data, input.existing.body)
  }
}
