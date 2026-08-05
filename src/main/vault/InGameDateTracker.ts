import type { InGameDateInfo } from '../llm/schema/extractionResult.schema'

export interface DateSuggestion {
  suggestedDate: string | null
  reason: string
  /** True unless there's nothing to confirm (no signal, or a short rest that changes nothing). */
  needsConfirmation: boolean
}

// Matches the observed real fc-date format (e.g. "591-04-20"). Naive +1-day increment on this
// pattern does NOT account for actual month lengths on a custom fantasy calendar — that's why
// every date-changing suggestion here is flagged needsConfirmation rather than auto-applied;
// getting calendar math right would need the actual Calendarium plugin's calendar definition,
// which is out of scope here (see the plan's explicit caution about this being fragile).
const NUMERIC_DATE_PATTERN = /^(\d+)-(\d+)-(\d+)$/

/**
 * Suggests an updated in-game date from an extraction slice's date signal. Always a suggestion
 * to show the DM for confirmation, never a silent auto-write — see module comment above.
 */
export function suggestNextDate(currentDate: string | null, info: InGameDateInfo): DateSuggestion {
  switch (info.signal) {
    case 'none':
      return { suggestedDate: null, reason: 'No date signal in this slice', needsConfirmation: false }

    case 'explicit':
      return {
        suggestedDate: info.detail,
        reason: `DM stated a date: "${info.detail}"`,
        needsConfirmation: true
      }

    case 'short-rest':
      return {
        suggestedDate: currentDate,
        reason: 'Short rest does not advance the day',
        needsConfirmation: false
      }

    case 'long-rest':
    case 'time-skip': {
      const label = info.signal === 'long-rest' ? 'Long rest' : 'Time skip'
      if (!currentDate) {
        return {
          suggestedDate: null,
          reason: `${label} occurred but no current date is tracked yet for this campaign`,
          needsConfirmation: true
        }
      }
      const match = currentDate.match(NUMERIC_DATE_PATTERN)
      if (!match) {
        return {
          suggestedDate: currentDate,
          reason: `${label} occurred (${info.detail ?? 'unspecified'}) — date format not recognized for auto-increment, advance manually`,
          needsConfirmation: true
        }
      }
      const [, year, month, day] = match
      const nextDay = String(Number(day) + 1).padStart(day.length, '0')
      return {
        suggestedDate: `${year}-${month}-${nextDay}`,
        reason: `${label} — naive +1 day, does not account for actual month length on this calendar`,
        needsConfirmation: true
      }
    }
  }
}
