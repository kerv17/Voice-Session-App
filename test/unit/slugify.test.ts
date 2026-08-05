import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { slugify, uniqueFilePath } from '../../src/main/vault/slugify'

describe('slugify', () => {
  it('keeps accented characters (NTFS handles them fine)', () => {
    expect(slugify('Brannöc')).toBe('Brannöc')
  })

  it('strips Windows-invalid filename characters', () => {
    expect(slugify('Who: "The Watcher"? <2>')).toBe('Who The Watcher 2')
  })

  it('collapses repeated whitespace and trims', () => {
    expect(slugify('  Old   Man   Tobias  ')).toBe('Old Man Tobias')
  })

  it('falls back to "untitled" for a name that strips to nothing', () => {
    expect(slugify('???')).toBe('untitled')
  })
})

describe('uniqueFilePath', () => {
  let dir: string

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'unique-file-path-test-'))
  })

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true })
  })

  it('returns the plain path when nothing collides', () => {
    expect(uniqueFilePath(dir, 'Rholan', '.md')).toBe(join(dir, 'Rholan.md'))
  })

  it('appends a disambiguating suffix on collision', async () => {
    await writeFile(join(dir, 'Rholan.md'), '')
    expect(uniqueFilePath(dir, 'Rholan', '.md')).toBe(join(dir, 'Rholan (2).md'))
  })

  it('keeps incrementing past multiple collisions', async () => {
    await writeFile(join(dir, 'Rholan.md'), '')
    await writeFile(join(dir, 'Rholan (2).md'), '')
    expect(uniqueFilePath(dir, 'Rholan', '.md')).toBe(join(dir, 'Rholan (3).md'))
  })
})
