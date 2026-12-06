/**
 * Reporting periods, all in UTC so a report means the same thing wherever it is built.
 *   daily     2026-12-05      one calendar day
 *   weekly    2026-W49        ISO week, Monday to Sunday
 *   monthly   2026-12
 *   quarterly 2026-Q4
 *   yearly    2026
 * `from` is inclusive and `to` is exclusive.
 */
export const INSIGHT_KINDS = ['daily', 'weekly', 'monthly', 'quarterly', 'yearly'] as const
export type InsightKind = (typeof INSIGHT_KINDS)[number]

export interface Period {
  kind: InsightKind
  key: string
  label: string
  from: Date
  to: Date
}

const DAY = 864e5
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

const utc = (y: number, m: number, d: number) => new Date(Date.UTC(y, m, d))
const startOfDay = (t: Date) => utc(t.getUTCFullYear(), t.getUTCMonth(), t.getUTCDate())
const pad = (n: number) => String(n).padStart(2, '0')

export function isInsightKind(value: string): value is InsightKind {
  return (INSIGHT_KINDS as readonly string[]).includes(value)
}

/** ISO 8601 week of a date: the week belongs to the year that holds its Thursday. */
export function isoWeek(date: Date): { year: number; week: number } {
  const d = startOfDay(date)
  const dow = (d.getUTCDay() + 6) % 7 // Monday = 0
  const thursday = new Date(d.getTime() + (3 - dow) * DAY)
  const year = thursday.getUTCFullYear()
  const week = Math.floor((thursday.getTime() - utc(year, 0, 1).getTime()) / DAY / 7) + 1
  return { year, week }
}

/** Monday of an ISO week. */
export function isoWeekStart(year: number, week: number): Date {
  const jan4 = utc(year, 0, 4)
  const mondayOfWeek1 = new Date(jan4.getTime() - ((jan4.getUTCDay() + 6) % 7) * DAY)
  return new Date(mondayOfWeek1.getTime() + (week - 1) * 7 * DAY)
}

function dayLabel(d: Date): string {
  return `${d.getUTCDate()} ${SHORT[d.getUTCMonth()]}`
}

function build(kind: InsightKind, from: Date, to: Date): Period {
  const last = new Date(to.getTime() - DAY)
  switch (kind) {
    case 'daily':
      return {
        kind,
        key: `${from.getUTCFullYear()}-${pad(from.getUTCMonth() + 1)}-${pad(from.getUTCDate())}`,
        label: `${dayLabel(from)} ${from.getUTCFullYear()}`,
        from,
        to,
      }
    case 'weekly': {
      const { year, week } = isoWeek(from)
      return { kind, key: `${year}-W${pad(week)}`, label: `Week ${week}, ${year} (${dayLabel(from)} to ${dayLabel(last)})`, from, to }
    }
    case 'monthly':
      return {
        kind,
        key: `${from.getUTCFullYear()}-${pad(from.getUTCMonth() + 1)}`,
        label: `${MONTHS[from.getUTCMonth()]} ${from.getUTCFullYear()}`,
        from,
        to,
      }
    case 'quarterly': {
      const q = Math.floor(from.getUTCMonth() / 3) + 1
      return { kind, key: `${from.getUTCFullYear()}-Q${q}`, label: `Q${q} ${from.getUTCFullYear()}`, from, to }
    }
    case 'yearly':
      return { kind, key: String(from.getUTCFullYear()), label: String(from.getUTCFullYear()), from, to }
  }
}

/** The period of `kind` that contains `instant`. */
export function periodOf(kind: InsightKind, instant: Date): Period {
  const y = instant.getUTCFullYear()
  const m = instant.getUTCMonth()
  switch (kind) {
    case 'daily': {
      const from = startOfDay(instant)
      return build(kind, from, new Date(from.getTime() + DAY))
    }
    case 'weekly': {
      const d = startOfDay(instant)
      const from = new Date(d.getTime() - ((d.getUTCDay() + 6) % 7) * DAY)
      return build(kind, from, new Date(from.getTime() + 7 * DAY))
    }
    case 'monthly':
      return build(kind, utc(y, m, 1), utc(y, m + 1, 1))
    case 'quarterly': {
      const qm = Math.floor(m / 3) * 3
      return build(kind, utc(y, qm, 1), utc(y, qm + 3, 1))
    }
    case 'yearly':
      return build(kind, utc(y, 0, 1), utc(y + 1, 0, 1))
  }
}

/** The period right before this one. */
export function previousPeriod(p: Period): Period {
  return periodOf(p.kind, new Date(p.from.getTime() - 1))
}

/** The most recent period that has fully ended by `now`. */
export function latestComplete(kind: InsightKind, now: Date): Period {
  return previousPeriod(periodOf(kind, now))
}

/** Parses '2026-W49', '2026-12', '2026-Q4', '2026' or '2026-12-05' for the given kind; null when it is not a valid key. */
export function parsePeriodKey(kind: InsightKind, key: string): Period | null {
  let m: RegExpMatchArray | null
  let p: Period | null = null
  if (kind === 'daily' && (m = key.match(/^(\d{4})-(\d{2})-(\d{2})$/))) {
    const d = utc(+m[1], +m[2] - 1, +m[3])
    p = d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3] ? periodOf(kind, d) : null
  } else if (kind === 'weekly' && (m = key.match(/^(\d{4})-W(\d{2})$/))) {
    const week = +m[2]
    p = week >= 1 && week <= 53 ? periodOf(kind, isoWeekStart(+m[1], week)) : null
  } else if (kind === 'monthly' && (m = key.match(/^(\d{4})-(\d{2})$/))) {
    p = +m[2] >= 1 && +m[2] <= 12 ? periodOf(kind, utc(+m[1], +m[2] - 1, 1)) : null
  } else if (kind === 'quarterly' && (m = key.match(/^(\d{4})-Q([1-4])$/))) {
    p = periodOf(kind, utc(+m[1], (+m[2] - 1) * 3, 1))
  } else if (kind === 'yearly' && (m = key.match(/^(\d{4})$/))) {
    p = periodOf(kind, utc(+m[1], 0, 1))
  }
  // A key must round-trip: week 53 of a 52-week year, for example, lands in the next year and is rejected.
  return p && p.key === key ? p : null
}

/** The same span, shifted back by `n` whole periods (the baseline a count is compared with). */
export function shiftPeriod(p: Period, n: number): Period {
  let out = p
  for (let i = 0; i < n; i++) out = previousPeriod(out)
  return out
}

export const KIND_NOUN: Record<InsightKind, string> = {
  daily: 'day',
  weekly: 'week',
  monthly: 'month',
  quarterly: 'quarter',
  yearly: 'year',
}

/** "last week", "the previous month": how a report refers to the period it compares against. */
export const KIND_PREVIOUS: Record<InsightKind, string> = {
  daily: 'the day before',
  weekly: 'the week before',
  monthly: 'the month before',
  quarterly: 'the quarter before',
  yearly: 'the year before',
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

/**
 * What a period is compared with. A day is compared with the same weekday a week earlier, because posting
 * volume swings by weekday; every other kind uses the period right before.
 */
export function baselineOf(p: Period): Period {
  return p.kind === 'daily' ? shiftPeriod(p, 7) : previousPeriod(p)
}

export function vsPhrase(kind: InsightKind): string {
  return kind === 'daily' ? 'the same day a week earlier' : KIND_PREVIOUS[kind]
}

/** "on Sat 5 Dec", "in week 49", "in November 2026", "in Q4 2026", "in 2026"; with a place: "in the US in week 49". */
export function whenPhrase(p: Period, place = ''): string {
  const when = (() => {
    switch (p.kind) {
      case 'daily':
        return `on ${WEEKDAYS[p.from.getUTCDay()]} ${dayLabel(p.from)}`
      case 'weekly':
        return `in week ${isoWeek(p.from).week}`
      default:
        return `in ${p.label}`
    }
  })()
  return place ? `${place} ${when}` : when
}

/** Minimum sample sizes are written for a week; a day has roughly a seventh as many roles. */
export function sampleScale(kind: InsightKind): number {
  return kind === 'daily' ? 0.3 : 1
}
