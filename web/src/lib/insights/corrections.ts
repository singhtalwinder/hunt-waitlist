/**
 * Published numbers are frozen. When one turns out to be wrong, the report is corrected in place and the change is
 * listed here, newest first, so a reader (or a journalist who quoted it) can see what changed and why.
 */
export interface Correction {
  /** ISO date of the correction. */
  date: string
  /** The report it applies to, as `weekly/2026-W49`. */
  report: string
  note: string
}

export const CORRECTIONS: Correction[] = []
