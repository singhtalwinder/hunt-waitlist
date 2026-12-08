import type { ResumeProfile } from './profile'

type Experience = ResumeProfile['experience'][number]
type Education = ResumeProfile['education'][number]

export const MAX_EDUCATION = 4
/** What the editor holds while someone types: plain strings, so half-finished input never gets mangled. */
export interface ExperienceRow {
  title: string
  company: string
  start: string
  end: string
  current: boolean
  /** One achievement per line. */
  highlights: string
}
export interface EducationRow {
  school: string
  degree: string
  start: string
  end: string
  current: boolean
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']
const pad = (n: number) => String(n).padStart(2, '0')
const validYear = (y: number) => y >= 1950 && y <= new Date().getFullYear() + 1
export const MONTH_MIN = '1950-01'
export const MONTH_MAX = `${new Date().getFullYear() + 1}-12`

/**
 * Turns what a person types into the `YYYY` or `YYYY-MM` the profile stores. Accepts "2021", "2021-03",
 * "03/2021", "3/2021", "Mar 2021" and "March 2021". Returns '' for blank and null when it can't be read.
 */
export function normalizeDate(input: string): string | null {
  const text = input.trim().toLowerCase().replace(/\s+/g, ' ')
  if (!text) return ''
  let year: number
  let month: number | null = null
  let m: RegExpMatchArray | null
  if ((m = text.match(/^(\d{4})$/))) year = Number(m[1])
  else if ((m = text.match(/^(\d{4})[-/.](\d{1,2})$/))) [year, month] = [Number(m[1]), Number(m[2])]
  else if ((m = text.match(/^(\d{1,2})[-/.](\d{4})$/))) [year, month] = [Number(m[2]), Number(m[1])]
  else if ((m = text.match(/^([a-z]{3,9})\.?,? (\d{4})$/))) {
    const idx = MONTHS.indexOf(m[1].slice(0, 3))
    if (idx < 0) return null
    ;[year, month] = [Number(m[2]), idx + 1]
  } else return null
  if (!validYear(year)) return null
  if (month === null) return String(year)
  return month >= 1 && month <= 12 ? `${year}-${pad(month)}` : null
}

/** `YYYY-MM` for a month picker. Year-only values land on January so the calendar can show them. */
export function toMonthInput(input: string): string {
  const n = normalizeDate(input)
  if (!n) return ''
  return /^\d{4}$/.test(n) ? `${n}-01` : n
}

export const emptyExperienceRow = (): ExperienceRow => ({ title: '', company: '', start: '', end: '', current: false, highlights: '' })
export const emptyEducationRow = (): EducationRow => ({ school: '', degree: '', start: '', end: '', current: false })

export const toExperienceRows = (list: Experience[]): ExperienceRow[] =>
  list.map((e) => ({ title: e.title, company: e.company, start: e.start ?? '', end: e.end ?? '', current: e.end === null, highlights: e.highlights.join('\n') }))

export const toEducationRows = (list: Education[]): EducationRow[] =>
  list.map((e) => ({
    school: e.school,
    degree: e.degree ?? '',
    start: e.start ?? '',
    end: e.end ?? '',
    current: e.end === null && !!e.start,
  }))

/** Months since year zero for `YYYY` or `YYYY-MM`. A bare year counts from January, or from December when it ends a role. */
function monthIndex(value: string, asEnd: boolean): number | null {
  const m = value.match(/^(\d{4})(?:-(\d{2}))?$/)
  if (!m) return null
  return Number(m[1]) * 12 + (m[2] ? Number(m[2]) - 1 : asEnd ? 11 : 0)
}

/**
 * Years of work the history adds up to, with overlapping roles counted once. For someone with no resume, whose profile
 * never stated it. null when no role has a usable start date.
 */
export function yearsFromHistory(list: readonly Pick<Experience, 'start' | 'end'>[], now = new Date()): number | null {
  const today = now.getFullYear() * 12 + now.getMonth()
  const spans = list
    .map((e) => {
      const start = e.start ? monthIndex(e.start, false) : null
      if (start === null) return null
      const end = e.end ? monthIndex(e.end, true) : today
      return end === null ? null : ([start, Math.min(Math.max(end, start), today)] as [number, number])
    })
    .filter((x): x is [number, number] => !!x)
    .sort((a, b) => a[0] - b[0])
  if (!spans.length) return null
  let months = 0
  let [lo, hi] = spans[0]
  for (const [a, b] of spans.slice(1)) {
    if (a <= hi) hi = Math.max(hi, b)
    else {
      months += hi - lo
      ;[lo, hi] = [a, b]
    }
  }
  months += hi - lo
  return Math.round((months / 12) * 2) / 2
}

const isBlank = (row: ExperienceRow) => !row.title.trim() && !row.company.trim() && !row.start.trim() && !row.end.trim() && !row.highlights.trim()

/**
 * Checks the rows and builds what gets saved. Fully blank rows are dropped, so an "Add another" nobody filled
 * in is harmless. Returns the first problem as a sentence the person can act on.
 * `requireStart` / `requireHighlights` are for the typed onboarding flow; a parsed resume can be sparse.
 */
export function fromExperienceRows(
  rows: ExperienceRow[],
  opts?: { requireStart?: boolean; requireHighlights?: boolean },
): { ok: true; value: Experience[] } | { ok: false; message: string } {
  const value: Experience[] = []
  for (const [i, row] of rows.entries()) {
    if (isBlank(row)) continue
    const where = `Work history, role ${i + 1}`
    if (!row.title.trim()) return { ok: false, message: `${where}: add a job title.` }
    if (!row.company.trim()) return { ok: false, message: `${where}: add the company.` }
    if (opts?.requireStart && !row.start.trim()) return { ok: false, message: `${where}: pick a start month.` }
    const start = normalizeDate(row.start)
    if (start === null) return { ok: false, message: `${where}: pick a start month.` }
    let end: string | null = null
    if (!row.current) {
      const parsed = normalizeDate(row.end)
      if (parsed === null) return { ok: false, message: `${where}: pick an end month.` }
      if (!parsed) return { ok: false, message: `${where}: pick an end month, or tick "I work here now".` }
      if (start && parsed < start) return { ok: false, message: `${where}: the end date is before the start date.` }
      end = parsed
    }
    const highlights = row.highlights
      .split('\n')
      .map((h) => h.replace(/^[\s•*-]+/, '').trim())
      .filter(Boolean)
    if (opts?.requireHighlights && !highlights.length) return { ok: false, message: `${where}: add what you did there.` }
    value.push({
      title: row.title.trim(),
      company: row.company.trim(),
      start: start || null,
      end,
      highlights,
    })
  }
  return { ok: true, value }
}

const isBlankEducation = (row: EducationRow) => !row.school.trim() && !row.degree.trim() && !row.start.trim() && !row.end.trim()

/**
 * Checks the rows and builds what gets saved. Fully blank rows are dropped. Dates are optional, but if they
 * typed one it has to be a real month, and the end cannot come before the start.
 */
export function fromEducationRows(
  rows: EducationRow[],
): { ok: true; value: Education[] } | { ok: false; message: string } {
  const value: Education[] = []
  for (const [i, row] of rows.entries()) {
    if (isBlankEducation(row)) continue
    const where = `Education, row ${i + 1}`
    if (!row.school.trim()) return { ok: false, message: `${where}: add a school.` }
    const start = normalizeDate(row.start)
    if (start === null) return { ok: false, message: `${where}: pick a start month.` }
    let end: string | null = null
    if (!row.current) {
      const parsed = normalizeDate(row.end)
      if (parsed === null) return { ok: false, message: `${where}: pick an end month.` }
      if (start && parsed && parsed < start) return { ok: false, message: `${where}: the end date is before the start date.` }
      end = parsed || null
    }
    value.push({ school: row.school.trim(), degree: row.degree.trim() || null, start: start || null, end })
  }
  return { ok: true, value: value.slice(0, MAX_EDUCATION) }
}

/** One line we can match on when someone typed their history instead of uploading a resume. */
export function headlineFromExperience(experience: Experience[]): string {
  const latest = experience[0]
  return latest ? `${latest.title} at ${latest.company}` : ''
}
