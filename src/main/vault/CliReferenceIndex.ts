import { readFile } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { parseNote } from './frontmatter'
import { walkMarkdownFiles } from './walkMarkdownFiles'
import { topHeuristicMatches } from './matchHeuristics'
import type { MechanicCategory } from '../llm/schema/extractionResult.schema'

export interface CliEntry {
  /** Filename stem — the slug used in [[slug|Display Name]] links. */
  slug: string
  displayName: string
  aliases: string[]
  category: Exclude<MechanicCategory, 'other'>
}

// Below this score, treat it as "no confident match" rather than link to something wrong.
// Real reference data is messier than invented test fixtures — e.g. there is no generic
// "Goblin" entry, only "Goblin Warrior"/"Goblin Boss"/etc, and "Fire Bolt" (with a space) not
// "Firebolt" — so this threshold has to tolerate that gap without being so loose it mismatches.
const MATCH_THRESHOLD = 0.55

// Only categories likely to actually come up in spoken narration are indexed — the CLI folder
// has ~19 categories total (races, classes, deities, ...) and indexing all of them for every
// session would be wasted cost for entity types that essentially never get mentioned live.
const CATEGORY_FOLDERS: Record<Exclude<MechanicCategory, 'other'>, string> = {
  spell: 'spells',
  monster: 'bestiary',
  item: 'items',
  feat: 'feats'
}

export class CliReferenceIndex {
  private entriesByCategory: Map<string, CliEntry[]> | null = null

  constructor(private readonly cliRootPath: string) {}

  private async ensureLoaded(): Promise<Map<string, CliEntry[]>> {
    if (this.entriesByCategory) return this.entriesByCategory

    const byCategory = new Map<string, CliEntry[]>()
    for (const [category, folder] of Object.entries(CATEGORY_FOLDERS) as [
      Exclude<MechanicCategory, 'other'>,
      string
    ][]) {
      const files = await walkMarkdownFiles(join(this.cliRootPath, folder))
      const entries: CliEntry[] = []
      for (const file of files) {
        const content = await readFile(file, 'utf-8')
        const { data } = parseNote(content)
        const aliasesRaw = data.aliases
        const aliases = Array.isArray(aliasesRaw) ? aliasesRaw.map(String) : []
        if (aliases.length === 0) continue // no usable display name to match against
        entries.push({ slug: basename(file, '.md'), displayName: aliases[0], aliases, category })
      }
      byCategory.set(category, entries)
    }
    this.entriesByCategory = byCategory
    return byCategory
  }

  /** Every display name and alias in the given categories — vocabulary for the transcript cleanup
   * pass. Returns [] if the CLI folder is missing. */
  async allNames(categories: Exclude<MechanicCategory, 'other'>[]): Promise<string[]> {
    const byCategory = await this.ensureLoaded()
    const names: string[] = []
    for (const category of categories) {
      for (const entry of byCategory.get(category) ?? []) names.push(...entry.aliases)
    }
    return names
  }

  /** Best match for `term` within `category`, or null if nothing clears the confidence bar. */
  async match(term: string, category: MechanicCategory): Promise<CliEntry | null> {
    if (category === 'other') return null
    const byCategory = await this.ensureLoaded()
    const pool = byCategory.get(category) ?? []
    // topHeuristicMatches wants { name, aliases }; CliEntry uses displayName, so wrap rather
    // than rename the field (displayName is the more accurate name for what it holds here).
    const candidates = pool.map((entry) => ({ name: entry.displayName, aliases: entry.aliases, entry }))
    const [top] = topHeuristicMatches(term, candidates, 1)
    return top && top.score >= MATCH_THRESHOLD ? top.candidate.entry : null
  }
}
