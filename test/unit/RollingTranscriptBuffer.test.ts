import { describe, expect, it } from 'vitest'
import { RollingTranscriptBuffer } from '../../src/main/session/RollingTranscriptBuffer'

describe('RollingTranscriptBuffer', () => {
  it('has nothing unprocessed before anything is appended', () => {
    const buffer = new RollingTranscriptBuffer()
    expect(buffer.hasUnprocessed()).toBe(false)
  })

  it('returns only the unprocessed tail, and marks it processed', () => {
    const buffer = new RollingTranscriptBuffer()
    buffer.append('first segment')
    buffer.append('second segment')
    expect(buffer.hasUnprocessed()).toBe(true)

    const slice = buffer.takeUnprocessedSlice()
    expect(slice).toBe('first segment\nsecond segment')
    expect(buffer.hasUnprocessed()).toBe(false)

    buffer.append('third segment')
    expect(buffer.takeUnprocessedSlice()).toBe('third segment')
  })

  it('ignores blank/whitespace-only segments', () => {
    const buffer = new RollingTranscriptBuffer()
    buffer.append('   ')
    buffer.append('')
    expect(buffer.hasUnprocessed()).toBe(false)
  })

  it('fullTranscript returns everything ever appended, regardless of processed state', () => {
    const buffer = new RollingTranscriptBuffer()
    buffer.append('one')
    buffer.takeUnprocessedSlice()
    buffer.append('two')
    expect(buffer.fullTranscript()).toBe('one\ntwo')
  })
})
