import { describe, expect, it } from 'vitest'
import { emptyEducationRow, emptyExperienceRow, fromEducationRows, fromExperienceRows, headlineFromExperience, normalizeDate, toExperienceRows, toMonthInput, yearsFromHistory } from './history'

describe('normalizeDate', () => {
  it('reads the formats people actually type', () => {
    expect(normalizeDate('2021')).toBe('2021')
    expect(normalizeDate('2021-03')).toBe('2021-03')
    expect(normalizeDate('03/2021')).toBe('2021-03')
    expect(normalizeDate('3/2021')).toBe('2021-03')
    expect(normalizeDate('Mar 2021')).toBe('2021-03')
    expect(normalizeDate('  September  2019 ')).toBe('2019-09')
    expect(normalizeDate('Sept. 2019')).toBe('2019-09')
  })
  it('treats blank as blank and rubbish as unreadable', () => {
    expect(normalizeDate('')).toBe('')
    expect(normalizeDate('   ')).toBe('')
    expect(normalizeDate('last year')).toBeNull()
    expect(normalizeDate('13/2021')).toBeNull()
    expect(normalizeDate('Foo 2021')).toBeNull()
    expect(normalizeDate('1802')).toBeNull()
  })
})

describe('toMonthInput', () => {
  it('turns stored dates into YYYY-MM for a month picker', () => {
    expect(toMonthInput('')).toBe('')
    expect(toMonthInput('soon')).toBe('')
    expect(toMonthInput('2021')).toBe('2021-01')
    expect(toMonthInput('Mar 2021')).toBe('2021-03')
    expect(toMonthInput('2021-03')).toBe('2021-03')
  })
})

describe('fromExperienceRows', () => {
  const row = { ...emptyExperienceRow(), title: ' Backend engineer ', company: 'Acme', start: 'Jan 2020', end: '2022', highlights: '• Cut p99 latency by 40%\n\n- Led the billing migration' }

  it('builds a saved role and cleans the highlights', () => {
    expect(fromExperienceRows([row])).toEqual({
      ok: true,
      value: [{ title: 'Backend engineer', company: 'Acme', start: '2020-01', end: '2022', highlights: ['Cut p99 latency by 40%', 'Led the billing migration'] }],
    })
  })
  it('stores a current role with no end date', () => {
    const r = fromExperienceRows([{ ...row, end: '', current: true }])
    expect(r).toMatchObject({ ok: true, value: [{ end: null }] })
  })
  it('ignores a typed end date when the role is current', () => {
    expect(fromExperienceRows([{ ...row, end: 'gibberish', current: true }])).toMatchObject({ ok: true, value: [{ end: null }] })
  })
  it('skips rows nobody filled in', () => {
    expect(fromExperienceRows([emptyExperienceRow(), row, emptyExperienceRow()])).toMatchObject({ ok: true, value: [{ company: 'Acme' }] })
  })
  it('explains what is wrong', () => {
    expect(fromExperienceRows([{ ...row, title: '' }])).toMatchObject({ ok: false, message: expect.stringContaining('job title') })
    expect(fromExperienceRows([{ ...row, company: '' }])).toMatchObject({ ok: false, message: expect.stringContaining('company') })
    expect(fromExperienceRows([{ ...row, start: 'soon' }])).toMatchObject({ ok: false, message: expect.stringContaining('start month') })
    expect(fromExperienceRows([{ ...row, end: '' }])).toMatchObject({ ok: false, message: expect.stringContaining('end month') })
    expect(fromExperienceRows([{ ...row, start: '2023', end: '2021' }])).toMatchObject({ ok: false, message: expect.stringContaining('before') })
  })
  it('names the row that is wrong', () => {
    expect(fromExperienceRows([row, { ...row, title: '' }])).toMatchObject({ ok: false, message: expect.stringContaining('role 2') })
  })
  it('keeps every highlight and every role', () => {
    const many = fromExperienceRows([{ ...row, highlights: 'a\nb\nc\nd\ne\nf' }])
    expect(many).toMatchObject({ ok: true, value: [{ highlights: ['a', 'b', 'c', 'd', 'e', 'f'] }] })
    const rows = Array.from({ length: 10 }, () => row)
    expect(fromExperienceRows(rows)).toMatchObject({ ok: true, value: expect.any(Array) })
    expect((fromExperienceRows(rows) as { value: unknown[] }).value).toHaveLength(10)
  })
  it('round-trips a parsed resume role', () => {
    const saved = [{ title: 'PM', company: 'Beta', start: '2018-05', end: null, highlights: ['Shipped v2'] }]
    expect(fromExperienceRows(toExperienceRows(saved))).toEqual({ ok: true, value: saved })
  })
  it('can require a start date and what they did', () => {
    expect(fromExperienceRows([{ ...row, start: '' }], { requireStart: true })).toMatchObject({ ok: false, message: expect.stringContaining('start month') })
    expect(fromExperienceRows([{ ...row, highlights: '' }], { requireHighlights: true })).toMatchObject({ ok: false, message: expect.stringContaining('what you did') })
    expect(fromExperienceRows([row], { requireStart: true, requireHighlights: true })).toMatchObject({ ok: true })
  })
})

describe('fromEducationRows', () => {
  it('drops fully blank rows and empty degrees become null', () => {
    expect(fromEducationRows([{ ...emptyEducationRow(), school: ' MIT ' }, emptyEducationRow()])).toEqual({
      ok: true,
      value: [{ school: 'MIT', degree: null, start: null, end: null }],
    })
  })
  it('needs a school if they filled anything else', () => {
    expect(fromEducationRows([{ ...emptyEducationRow(), degree: 'BSc' }])).toMatchObject({ ok: false, message: expect.stringContaining('school') })
  })
  it('keeps months when they are in order', () => {
    expect(fromEducationRows([{ ...emptyEducationRow(), school: 'MIT', start: '2016-09', end: '2020-06' }])).toEqual({
      ok: true,
      value: [{ school: 'MIT', degree: null, start: '2016-09', end: '2020-06' }],
    })
  })
  it('rejects an end before the start', () => {
    expect(fromEducationRows([{ ...emptyEducationRow(), school: 'MIT', start: '2020-01', end: '2016-01' }])).toMatchObject({
      ok: false,
      message: expect.stringContaining('before'),
    })
  })
})

describe('headlineFromExperience', () => {
  it('uses the most recent role', () => {
    expect(headlineFromExperience([{ title: 'PM', company: 'Beta', start: null, end: null, highlights: [] }])).toBe('PM at Beta')
    expect(headlineFromExperience([])).toBe('')
  })
})

describe('yearsFromHistory', () => {
  const now = new Date('2026-06-15')
  it('adds up the roles and counts overlap once', () => {
    expect(yearsFromHistory([{ start: '2020-01', end: '2022-01' }, { start: '2022-01', end: null }], now)).toBe(6.5)
    expect(yearsFromHistory([{ start: '2020', end: '2024' }, { start: '2022', end: '2023' }], now)).toBe(5)
  })
  it('leaves gaps out and says nothing when no role has a start date', () => {
    expect(yearsFromHistory([{ start: '2018-01', end: '2019-01' }, { start: '2022-01', end: '2023-01' }], now)).toBe(2)
    expect(yearsFromHistory([{ start: null, end: '2023' }], now)).toBeNull()
    expect(yearsFromHistory([], now)).toBeNull()
  })
})
