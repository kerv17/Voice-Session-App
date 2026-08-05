import { writeFile, rename, unlink, mkdir } from 'node:fs/promises'
import { dirname, basename, join } from 'node:path'

/**
 * Writes content to a temp file in the same directory, then renames it onto the target — so a
 * reader (or a crash mid-write) never sees a partial file. Verified empirically on Windows (see
 * scripts/verify-atomic-write.ts): unlike POSIX, renaming onto a target with an open handle
 * FAILS with EPERM rather than silently succeeding — an editor/viewer with the file open can
 * block the rename outright, not just slow it down. The retry loop covers the realistic case
 * (Obsidian typically reads-then-closes rather than holding a persistent handle, so a transient
 * EBUSY/EPERM should clear within a few hundred ms); a file held open for the full retry window
 * throws a clear error rather than silently failing, since there's nothing safer left to try.
 */
export async function atomicWriteFile(targetPath: string, content: string): Promise<void> {
  const dir = dirname(targetPath)
  // New note types (Interactions/, Combat Logs/) live in subfolders that won't exist in any
  // real vault yet — this isn't just a test-fixture quirk, every first write to one of these
  // needs to create the folder, so it belongs here rather than in each call site.
  await mkdir(dir, { recursive: true })

  const tempPath = join(dir, `.${basename(targetPath)}.tmp-${process.pid}-${Date.now()}`)
  await writeFile(tempPath, content, 'utf-8')

  const maxAttempts = 5
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      await rename(tempPath, targetPath)
      return
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code
      if ((code === 'EBUSY' || code === 'EPERM') && attempt < maxAttempts) {
        await new Promise((r) => setTimeout(r, 100 * attempt))
        continue
      }
      await unlink(tempPath).catch(() => {})
      throw err
    }
  }
}
