import matter from 'gray-matter'

export interface ParsedNote {
  data: Record<string, unknown>
  body: string
}

export function parseNote(content: string): ParsedNote {
  const { data, content: body } = matter(content)
  return { data, body }
}

/**
 * Merges new frontmatter fields into existing ones without clobbering anything a human (or an
 * earlier tool run) already set. Array fields (aliases, tags) are unioned and deduped rather
 * than overwritten; scalar fields prefer the existing value if already present, so this never
 * silently changes something a human edited by hand — new fields just fill in gaps.
 */
export function mergeFrontmatter(
  existing: Record<string, unknown>,
  updates: Record<string, unknown>
): Record<string, unknown> {
  const merged: Record<string, unknown> = { ...existing }
  for (const [key, value] of Object.entries(updates)) {
    const current = merged[key]
    if (Array.isArray(current) && Array.isArray(value)) {
      merged[key] = Array.from(new Set([...current, ...value]))
    } else if (current === undefined || current === null) {
      merged[key] = value
    }
    // else: existing scalar value wins, updates[key] is dropped
  }
  return merged
}

export function stringifyNote(data: Record<string, unknown>, body: string): string {
  if (Object.keys(data).length === 0) return body
  return matter.stringify(body, data)
}
