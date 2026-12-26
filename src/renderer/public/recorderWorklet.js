// Turns the input into 16-bit PCM and posts it about once a second. Runs on the audio thread, so a
// busy UI delays chunks but never drops them. Lives in public/ because the page's CSP only allows
// scripts from real files, and Vite would inline a module this small as a data: URL.
class RecorderProcessor extends AudioWorkletProcessor {
  constructor() {
    super()
    this.chunk = new Int16Array(sampleRate)
    this.length = 0
    this.stopped = false
    this.port.onmessage = () => {
      this.stopped = true
      this.post()
      this.port.postMessage(null) // everything has been sent
    }
  }

  post() {
    if (this.length === 0) return
    const pcm = this.chunk.slice(0, this.length).buffer
    this.length = 0
    this.port.postMessage({ pcm, endedAtMs: Date.now() }, [pcm])
  }

  process(inputs) {
    if (this.stopped) return false
    const input = inputs[0][0]
    if (!input) return true
    for (let i = 0; i < input.length; i++) {
      const s = Math.max(-1, Math.min(1, input[i]))
      this.chunk[this.length++] = s < 0 ? s * 0x8000 : s * 0x7fff
      if (this.length === this.chunk.length) this.post()
    }
    return true
  }
}

registerProcessor('session-recorder', RecorderProcessor)
