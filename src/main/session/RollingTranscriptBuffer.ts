/** Accumulates transcribed segments as they arrive and hands out only the unprocessed tail to
 * each extraction cycle, so a 4-hour session doesn't re-send its whole history to the LLM every
 * ~2 minutes. */
export class RollingTranscriptBuffer {
  private segments: string[] = []
  private lastProcessedIndex = 0
  private previousProcessedIndex = 0

  append(text: string): void {
    const trimmed = text.trim()
    if (trimmed.length > 0) this.segments.push(trimmed)
  }

  hasUnprocessed(): boolean {
    return this.lastProcessedIndex < this.segments.length
  }

  /** Marks everything currently buffered as processed and returns it, joined into one slice. */
  takeUnprocessedSlice(): string {
    const slice = this.segments.slice(this.lastProcessedIndex).join('\n')
    this.previousProcessedIndex = this.lastProcessedIndex
    this.lastProcessedIndex = this.segments.length
    return slice
  }

  /** Puts the most recently taken slice back, so the next takeUnprocessedSlice() returns it again
   * (plus anything appended since). */
  restoreLastSlice(): void {
    this.lastProcessedIndex = this.previousProcessedIndex
  }

  fullTranscript(): string {
    return this.segments.join('\n')
  }
}
