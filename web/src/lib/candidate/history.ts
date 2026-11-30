import type { ResumeProfile } from './profile'

type Experience = ResumeProfile['experience'][number]
type Education = ResumeProfile['education'][number]

export const MAX_EXPERIENCE = 8
export const MAX_EDUCATION = 4
export const MAX_HIGHLIGHTS = 4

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
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']
const pad = (n: number) => String(n).padStart(2, '0')
const validYear = (y: number) => y >= 1950 && y <= new Date().getFullYear() + 1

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

export const emptyExperienceRow = (): ExperienceRow => ({ title: '', company: '', start: '', end: '', current: false, highlights: '' })
export const emptyEducationRow = (): EducationRow => ({ school: '', degree: '' })

export const toExperienceRows = (list: Experience[]): ExperienceRow[] =>
  list.map((e) => ({ title: e.title, company: e.company, start: e.start ?? '', end: e.end ?? '', current: e.end === null, highlights: e.highlights.join('\n') }))

export const toEducationRows = (list: Education[]): EducationRow[] => list.map((e) => ({ school: e.school, degree: e.degree ?? '' }))

const isBlank = (row: ExperienceRow) => !row.title.trim() && !row.company.trim() && !row.start.trim() && !row.end.trim() && !row.highlights.trim()

/**
 * Checks the rows and builds what gets saved. Fully blank rows are dropped, so an "Add another" nobody filled
 * in is harmless. Returns the first problem as a sentence the person can act on.
 */
export function fromExperienceRows(rows: ExperienceRow[]): { ok: true; value: Experience[] } | { ok: false; message: string } {
  const value: Experience[] = []
  for (const [i, row] of rows.entries()) {
    if (isBlank(row)) continue
    const where = `Work history, role ${i + 1}`
    if (!row.title.trim()) return { ok: false, message: `${where}: add a job title.` }
    if (!row.company.trim()) return { ok: false, message: `${where}: add the company.` }
    const start = normalizeDate(row.start)
    if (start === null) return { ok: false, message: `${where}: read the start date as something like "2021" or "Mar 2021".` }
    let end: string | null = null
    if (!row.current) {
      const parsed = normalizeDate(row.end)
      if (parsed === null) return { ok: false, message: `${where}: read the end date as something like "2023" or "Jun 2023".` }
      if (!parsed) return { ok: false, message: `${where}: add an end date, or tick "I work here now".` }
      if (start && parsed < start) return { ok: false, message: `${where}: the end date is before the start date.` }
      end = parsed
    }
    value.push({
      title: row.title.trim(),
      company: row.company.trim(),
      start: start || null,
      end,
      highlights: row.highlights
        .split('\n')
        .map((h) => h.replace(/^[\s•*-]+/, '').trim())
        .filter(Boolean)
        .slice(0, MAX_HIGHLIGHTS),
    })
  }
  return { ok: true, value: value.slice(0, MAX_EXPERIENCE) }
}

export const fromEducationRows = (rows: EducationRow[]): Education[] =>
  rows
    .filter((r) => r.school.trim())
    .map((r) => ({ school: r.school.trim(), degree: r.degree.trim() || null }))
    .slice(0, MAX_EDUCATION)
