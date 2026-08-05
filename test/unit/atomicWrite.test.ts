import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { atomicWriteFile } from '../../src/main/vault/atomicWrite'

// Real OS-level "target file held open" behavior is verified empirically in
// scripts/verify-atomic-write.ts (Windows rename onto an open handle fails with EPERM, unlike
// POSIX) — that's slow and platform-specific enough to keep out of the fast unit suite.

let dir: string

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'atomic-write-test-'))
})

afterEach(async () => {
  await rm(dir, { recursive: true, force: true })
})

describe('atomicWriteFile', () => {
  it('creates a new file with the given content', async () => {
    const target = join(dir, 'note.md')
    await atomicWriteFile(target, 'hello')
    expect(await readFile(target, 'utf-8')).toBe('hello')
  })

  it('overwrites an existing file', async () => {
    const target = join(dir, 'note.md')
    await atomicWriteFile(target, 'first')
    await atomicWriteFile(target, 'second')
    expect(await readFile(target, 'utf-8')).toBe('second')
  })

  it('leaves no leftover temp files after a successful write', async () => {
    const target = join(dir, 'note.md')
    await atomicWriteFile(target, 'hello')
    const entries = await readdir(dir)
    expect(entries).toEqual(['note.md'])
  })

  it('creates missing parent directories (e.g. a first write to Interactions/)', async () => {
    const target = join(dir, 'Journal de la Compagnie', 'Interactions', 'note.md')
    await atomicWriteFile(target, 'hello')
    expect(await readFile(target, 'utf-8')).toBe('hello')
  })
})
