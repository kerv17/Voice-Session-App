import { describe, expect, it, vi } from 'vitest'

const { FakeStream, streams } = await vi.hoisted(async () => {
  const { EventEmitter } = await import('node:events')
  const streams: FakeStream[] = []
  class FakeStream extends EventEmitter {
    finish!: () => void
    constructor() {
      super()
      streams.push(this)
    }
    async start(): Promise<void> {}
    sendAudio(): void {}
    /** Like the real one: the last turn arrives only once the provider has flushed. */
    stop(): Promise<void> {
      return new Promise((resolve) => {
        this.finish = () => {
          this.emit('turn', { speaker: 0, text: 'derniers mots', start: 1, end: 2, connectionOffsetMs: 0 })
          resolve()
        }
      })
    }
  }
  return { FakeStream, streams }
})
vi.mock('../../src/main/transcription/SonioxStream', () => ({ SonioxStream: FakeStream, MAX_SONIOX_TERMS: 300 }))

import { LiveStreamController } from '../../src/main/transcription/LiveStreamController'

describe('LiveStreamController.stop', () => {
  it('makes a second caller wait for the last words too', async () => {
    const appendDiarizedTurn = vi.fn(() => ({ speaker: null, text: 'derniers mots' }))
    const controller = new LiveStreamController(
      { isRecording: () => true, elapsedMs: () => 0, buildKeyterms: async () => [], appendDiarizedTurn } as never,
      { getTranscriptionConfig: () => ({ provider: 'soniox', sonioxApiKey: 'k', deepgramLanguage: 'multi' }) } as never,
      { isDestroyed: () => false, send: vi.fn() } as never
    )
    await controller.start(48000)

    // The UI closes the stream, then the session; the session must not close before the flush.
    const first = controller.stop()
    let secondDone = false
    const second = controller.stop().then(() => (secondDone = true))
    await new Promise((r) => setTimeout(r, 10))
    expect(secondDone).toBe(false)

    streams[0].finish()
    await Promise.all([first, second])
    expect(appendDiarizedTurn).toHaveBeenCalledWith('derniers mots', 0, 1000)
  })
})
