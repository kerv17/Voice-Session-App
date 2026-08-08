import { join } from 'node:path'
import { stringifyNote } from '../frontmatter'
import { appendToBody, type ProposedChange } from '../NoteWriter'
import type { ParsedNote } from '../frontmatter'

export interface CombatLogEvent {
  participants: string[]
  location: string | null
  summary: string
}

export interface CombatLogInput {
  campaign: string
  campaignRootAbsolute: string
  sessionJournalFolder: string
  /** Relative to sessionJournalFolder. */
  combatLogSubfolder: string
  sessionNumber: number
  date: string
  events: CombatLogEvent[]
  /** Existing file for this session's combat log, if this isn't the first encounter of the
   * session — one file per session, one "## Encounter N" section per encounter within it. */
  existing: ParsedNote | null
}

export function proposeCombatLogNote(input: CombatLogInput): ProposedChange {
  const path = join(
    input.campaignRootAbsolute,
    input.sessionJournalFolder,
    input.combatLogSubfolder,
    `Combat Log - Session ${input.sessionNumber}.md`
  )

  const existingEncounterCount = input.existing ? (input.existing.body.match(/^## Encounter/gm) ?? []).length : 0
  const newSections = input.events
    .map((event, i) => {
      const n = existingEncounterCount + i + 1
      const loc = event.location ? ` — [[${event.location}]]` : ''
      const participants = event.participants.map((p) => `[[${p}]]`).join(', ')
      return `## Encounter ${n}${loc}\nParticipants: ${participants}\n${event.summary}`
    })
    .join('\n\n')

  if (!input.existing) {
    const frontmatter = {
      type: 'combat-log',
      campaign: input.campaign,
      session: input.sessionNumber,
      date: input.date,
      tags: ['Combat'],
      'generated-by': 'dnd-session-summarizer'
    }
    const body = `# Combat Log - Session ${input.sessionNumber}\n\n${newSections}\n`
    return {
      kind: 'combatLog',
      action: 'create',
      path,
      content: stringifyNote(frontmatter, body),
      summary: `Create combat log for session ${input.sessionNumber} (${input.events.length} encounter${input.events.length === 1 ? '' : 's'})`
    }
  }

  const body = appendToBody(input.existing.body, newSections)
  return {
    kind: 'combatLog',
    action: 'update',
    path,
    content: stringifyNote(input.existing.data, body),
    summary: `Append ${input.events.length} encounter${input.events.length === 1 ? '' : 's'} to session ${input.sessionNumber} combat log`,
    previousContent: stringifyNote(input.existing.data, input.existing.body)
  }
}
