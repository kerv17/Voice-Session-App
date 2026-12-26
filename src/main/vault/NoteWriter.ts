import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { parseNote, mergeFrontmatter, stringifyNote, type ParsedNote } from './frontmatter'
import { atomicWriteFile } from './atomicWrite'
import type { MatchResult } from './NoteMatcher'

export interface ProposedChange {
  kind: 'npc' | 'location' | 'interaction' | 'combatLog' | 'sessionJournal' | 'sessionRecap'
  action: 'create' | 'update'
  /** Absolute path to write. */
  path: string
  /** Full file content to write. */
  content: string
  /** Human-readable one-liner, e.g. for a future review UI. */
  summary: string
  /** File content as it stood on disk before this proposal, for update proposals — lets the
   * review UI diff old vs. new. Absent for 'create' (there's nothing to diff against). */
  previousContent?: string
}

export async function readExistingNote(path: string): Promise<ParsedNote | null> {
  if (!existsSync(path)) return null
  const raw = await readFile(path, 'utf-8')
  return parseNote(raw)
}

/** Tool-written additions to an existing (possibly human-authored) note are wrapped in a
 * delineated, append-only block — never mixed into or overwriting the surrounding prose, and
 * never reopened by a later cycle even within the same session (simpler and more robust
 * against the file having been hand-edited in Obsidian in between). */
export function buildDelineatedBlock(sessionLabel: string, date: string, text: string): string {
  return `<!-- dnd-summarizer:${sessionLabel} ${date} -->\n${text}\n<!-- /dnd-summarizer -->`
}

export function appendToBody(body: string, block: string): string {
  const trimmed = body.trimEnd()
  return trimmed.length > 0 ? `${trimmed}\n\n${block}\n` : `${block}\n`
}

export async function apply(change: ProposedChange): Promise<void> {
  await atomicWriteFile(change.path, change.content)
}

// --- NPC/Location share this shape almost exactly (just the tag/folder differ) — kept as one
// implementation here rather than duplicated across NpcNoteWriter.ts/LocationNoteWriter.ts,
// which stay as thin named wrappers matching the plan's per-type file layout. ---

export interface EntityNoteInput {
  kind: 'npc' | 'location'
  tag: string
  matchResult: MatchResult
  aliases: string[]
  facts: string[]
  campaign: string
  sessionNumber: number
  date: string
  existing: ParsedNote | null
}

export function proposeEntityNote(input: EntityNoteInput): ProposedChange {
  const factsText = input.facts.join(' ')
  const allAliases = Array.from(new Set([input.matchResult.displayName, ...input.aliases]))

  if (input.matchResult.action === 'create') {
    const frontmatter = {
      aliases: allAliases,
      tags: [input.tag],
      type: input.kind,
      campaign: input.campaign,
      'first-session': input.sessionNumber,
      'last-updated-session': input.sessionNumber,
      'last-updated': input.date,
      'generated-by': 'dnd-session-summarizer'
    }
    return {
      kind: input.kind,
      action: 'create',
      path: input.matchResult.targetPath,
      content: stringifyNote(frontmatter, factsText),
      summary: `Create ${input.kind} "${input.matchResult.displayName}"`
    }
  }

  const existing = input.existing ?? { data: {}, body: '' }
  const data = mergeFrontmatter(existing.data, {
    aliases: allAliases,
    tags: [input.tag],
    type: input.kind,
    campaign: input.campaign,
    'first-session': input.sessionNumber,
    'generated-by': 'dnd-session-summarizer'
  })
  data['last-updated-session'] = input.sessionNumber
  data['last-updated'] = input.date

  const body =
    factsText.length > 0
      ? appendToBody(existing.body, buildDelineatedBlock(`session-${input.sessionNumber}`, input.date, factsText))
      : existing.body

  return {
    kind: input.kind,
    action: 'update',
    path: input.matchResult.targetPath,
    content: stringifyNote(data, body),
    summary: `Update ${input.kind} "${input.matchResult.displayName}"${factsText ? ' (append session facts)' : ' (no new facts)'}`,
    previousContent: input.existing ? stringifyNote(input.existing.data, input.existing.body) : undefined
  }
}
