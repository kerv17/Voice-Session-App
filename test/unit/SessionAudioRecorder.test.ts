import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SessionAudioRecorder, recordingPath } from '../../src/main/session/SessionAudioRecorder'

const RATE = 16000
const T0 = 1_000_000

/** `ms` of audio where every sample has the same value. */
function chunk(ms: number, value: number): ArrayBuffer {
  return new Int16Array((RATE * ms) / 1000).fill(value).buffer
}

describe('SessionAudioRecorder', () => {
  let dir: string
  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'recorder-test-'))
  })
  afterEach(() => rm(dir, { recursive: true, force: true }))

  async function read(path: string): Promise<{ seconds: number; at: (s: number) => number; file: Buffer }> {
    const file = await readFile(path)
    return { file, seconds: file.readUInt32LE(40) / 2 / RATE, at: (s) => file.readInt16LE(44 + Math.round(s * RATE) * 2) }
  }

  it('writes a mono 16 kHz WAV whose time matches the session clock', async () => {
    const rec = new SessionAudioRecorder(join(dir, 'sub', 'a.wav'), T0, vi.fn())
    rec.write(chunk(1000, 7), T0 + 4000) // the mic opened 3 s into the session
    rec.write(new Uint8Array(chunk(1000, 8)), T0 + 5050) // ordinary jitter: no gap
    await rec.close()

    const { file, seconds, at } = await read(rec.path)
    expect(file.toString('ascii', 0, 4) + file.toString('ascii', 8, 16)).toBe('RIFFWAVEfmt ')
    expect([file.readUInt16LE(20), file.readUInt16LE(22), file.readUInt32LE(24), file.readUInt16LE(34)]).toEqual([1, 1, RATE, 16])
    expect(file.readUInt32LE(4)).toBe(file.length - 8)
    expect(seconds).toBe(5)
    expect([at(2.9), at(3), at(4)]).toEqual([0, 7, 8])
  })

  it('leaves silence where audio was missing', async () => {
    const rec = new SessionAudioRecorder(join(dir, 'a.wav'), T0, vi.fn())
    rec.write(chunk(1000, 7), T0 + 1000)
    rec.write(chunk(1000, 8), T0 + 61_000)
    await rec.close()
    const { seconds, at } = await read(rec.path)
    expect(seconds).toBe(61)
    expect([at(0.5), at(30), at(60)]).toEqual([7, 0, 8])
  })

  it('is a complete file even when never closed', async () => {
    const rec = new SessionAudioRecorder(join(dir, 'a.wav'), T0, vi.fn())
    rec.write(chunk(1000, 7), T0 + 1000)
    await vi.waitFor(async () => expect((await read(rec.path)).seconds).toBe(1))
    await rec.close()
  })

  it('never overwrites an existing file, and reports the failure once', async () => {
    const path = join(dir, 'a.wav')
    await writeFile(path, 'earlier')
    const onError = vi.fn()
    const rec = new SessionAudioRecorder(path, T0, onError)
    rec.write(chunk(1000, 7), T0 + 1000)
    rec.write(chunk(1000, 7), T0 + 2000)
    await rec.close()
    expect(onError).toHaveBeenCalledTimes(1)
    expect(await readFile(path, 'utf-8')).toBe('earlier')
  })

  it('builds a file name that is safe on every system', () => {
    const path = recordingPath('/r', 'Forêt: a/b', 12, new Date(2026, 11, 26, 19, 5, 9))
    expect(path).toBe(join('/r', 'Forêt_ a_b - Session 12 - 2026-12-26 19-05-09.wav'))
  })
})
