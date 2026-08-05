// Fires on a fixed cadence per the plan (~90-120s in production; tests/scripts pass a much
// shorter interval or drive onTick() directly instead of starting the timer). A plain interval
// is enough here — SessionManager is responsible for skipping a tick if the previous one is
// still running or nothing new has been buffered.
export class ExtractionScheduler {
  private intervalId: ReturnType<typeof setInterval> | null = null

  constructor(
    private readonly intervalMs: number,
    private readonly onTick: () => void
  ) {}

  start(): void {
    if (this.intervalId) return
    this.intervalId = setInterval(this.onTick, this.intervalMs)
  }

  stop(): void {
    if (this.intervalId) clearInterval(this.intervalId)
    this.intervalId = null
  }
}
