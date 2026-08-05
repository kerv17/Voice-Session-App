import { join } from 'node:path'
import { stringifyNote } from '../frontmatter'
import { uniqueFilePath } from '../slugify'
import type { ProposedChange } from '../NoteWriter'

export interface InteractionInput {
  title: string
  participants: string[]
  location: string | null
  kind: 'narration' | 'dialogue' | 'mixed'
  summary: string
  campaign: string
  campaignRootAbsolute: string
  /** Campaign's session-journal folder, relative to campaignRootAbsolute. */
  sessionJournalFolder: string
  /** Relative to sessionJournalFolder. */
  interactionSubfolder: string
  sessionNumber: number
  date: string
}

// Interactions are always new files, never matched/updated — each is a scoped record of one
// scene, not a persistent entity like an NPC or Location.
export function proposeInteractionNote(input: InteractionInput): ProposedChange {
  const folder = join(input.campaignRootAbsolute, input.sessionJournalFolder, input.interactionSubfolder)
  const path = uniqueFilePath(folder, `Interaction - ${input.title} (Session ${input.sessionNumber})`, '.md')

  const frontmatter = {
    type: 'interaction',
    campaign: input.campaign,
    session: input.sessionNumber,
    date: input.date,
    participants: input.participants.map((p) => `[[${p}]]`),
    ...(input.location ? { location: `[[${input.location}]]` } : {}),
    kind: input.kind,
    tags: ['Interaction'],
    'generated-by': 'dnd-session-summarizer'
  }
  const body = `# ${input.title}\n${input.summary}\n`

  return {
    kind: 'interaction',
    action: 'create',
    path,
    content: stringifyNote(frontmatter, body),
    summary: `Create interaction "${input.title}"`
  }
}
