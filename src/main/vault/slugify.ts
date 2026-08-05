import { existsSync } from 'node:fs'
import { join } from 'node:path'

const WINDOWS_INVALID_CHARS = /[<>:"/\\|?*\x00-\x1f]/g

/** Turns a display name into a filesystem-safe filename stem (no extension). */
export function slugify(name: string): string {
  const normalized = name
    .normalize('NFC') // keep accented characters (Windows/NTFS handles them fine), just strip control/invalid chars
    .replace(WINDOWS_INVALID_CHARS, '')
    .replace(/\s+/g, ' ')
    .trim()
  return normalized.length > 0 ? normalized : 'untitled'
}

/**
 * Returns a path guaranteed not to collide with an existing file, appending
 * " (2)", " (3)", etc. to the base name if needed.
 */
export function uniqueFilePath(dir: string, baseName: string, ext: string): string {
  const clean = slugify(baseName)
  let candidate = join(dir, `${clean}${ext}`)
  let suffix = 2
  while (existsSync(candidate)) {
    candidate = join(dir, `${clean} (${suffix})${ext}`)
    suffix++
  }
  return candidate
}
