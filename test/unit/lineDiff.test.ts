import { describe, expect, it } from 'vitest'
import { diffLines } from '../../src/renderer/src/lineDiff'

describe('diffLines', () => {
  it('reports no changes for identical text', () => {
    const diff = diffLines('a\nb\nc', 'a\nb\nc')
    expect(diff).toEqual([
      { type: 'equal', text: 'a' },
      { type: 'equal', text: 'b' },
      { type: 'equal', text: 'c' }
    ])
  })

  it('detects an appended line', () => {
    const diff = diffLines('a\nb', 'a\nb\nc')
    expect(diff).toEqual([
      { type: 'equal', text: 'a' },
      { type: 'equal', text: 'b' },
      { type: 'add', text: 'c' }
    ])
  })

  it('detects a removed line', () => {
    const diff = diffLines('a\nb\nc', 'a\nc')
    expect(diff).toEqual([
      { type: 'equal', text: 'a' },
      { type: 'remove', text: 'b' },
      { type: 'equal', text: 'c' }
    ])
  })

  it('detects a changed line as remove+add', () => {
    const diff = diffLines('a\nb\nc', 'a\nB\nc')
    expect(diff).toEqual([
      { type: 'equal', text: 'a' },
      { type: 'remove', text: 'b' },
      { type: 'add', text: 'B' },
      { type: 'equal', text: 'c' }
    ])
  })

  it('handles completely disjoint content', () => {
    const diff = diffLines('a\nb', 'x\ny')
    expect(diff).toEqual([
      { type: 'remove', text: 'a' },
      { type: 'remove', text: 'b' },
      { type: 'add', text: 'x' },
      { type: 'add', text: 'y' }
    ])
  })

  it('handles empty previous content (pure addition)', () => {
    const diff = diffLines('', 'a\nb')
    expect(diff).toEqual([
      { type: 'remove', text: '' },
      { type: 'add', text: 'a' },
      { type: 'add', text: 'b' }
    ])
  })
})
