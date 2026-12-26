import type { LLMProvider } from './LLMProvider'

/** Used when no LLM provider could be constructed at startup (e.g. missing GEMINI_API_KEY) so a
 * missing API key degrades session/extraction features with a clear error instead of crashing
 * the whole app — mic capture + transcription (M1) has no dependency on the LLM at all. */
export class UnconfiguredLLMProvider implements LLMProvider {
  constructor(private readonly reason: string) {}

  async extract(): Promise<never> {
    throw new Error(`LLM provider not configured: ${this.reason}`)
  }

  async disambiguate(): Promise<never> {
    throw new Error(`LLM provider not configured: ${this.reason}`)
  }

  async summarizeSession(): Promise<never> {
    throw new Error(`LLM provider not configured: ${this.reason}`)
  }
}
