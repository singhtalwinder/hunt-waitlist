/**
 * Insight reports cover one country. Most of Hunt's roles are in the US, and pay, remote share and role mix are not
 * comparable across countries (pay in particular rests on very few stated salaries outside the US). Change this to
 * widen or narrow every report, card and snapshot at once; null means every country.
 */
export const REPORT_COUNTRY: string | null = 'US'

/**
 * How a headline places the scope: "on Hunt in the US". Hunt sees the employers it tracks, not the whole market, so
 * every finding says whose postings it counts.
 */
export function placePhrase(country: string | null): string {
  return country === 'US' ? 'on Hunt in the US' : country ? `on Hunt in ${country}` : 'on Hunt'
}

/** "US " in front of a noun: "US roles". */
export function adjective(country: string | null): string {
  return country ? `${country} ` : ''
}
