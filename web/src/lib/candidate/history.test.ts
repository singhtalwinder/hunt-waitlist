import { describe, expect, it } from 'vitest'
import { emptyExperienceRow, fromEducationRows, fromExperienceRows, normalizeDate, toExperienceRows } from './history'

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
    expect(fromExperienceRows([{ ...row, start: 'soon' }])).toMatchObject({ ok: false, message: expect.stringContaining('start date') })
    expect(fromExperienceRows([{ ...row, end: '' }])).toMatchObject({ ok: false, message: expect.stringContaining('end date') })
    expect(fromExperienceRows([{ ...row, start: '2023', end: '2021' }])).toMatchObject({ ok: false, message: expect.stringContaining('before') })
  })
  it('names the row that is wrong', () => {
    expect(fromExperienceRows([row, { ...row, title: '' }])).toMatchObject({ ok: false, message: expect.stringContaining('role 2') })
  })
  it('caps highlights and roles at what the profile allows', () => {
    const many = fromExperienceRows([{ ...row, highlights: 'a\nb\nc\nd\ne\nf' }])
    expect(many).toMatchObject({ ok: true, value: [{ highlights: ['a', 'b', 'c', 'd'] }] })
    const rows = Array.from({ length: 10 }, () => row)
    expect(fromExperienceRows(rows)).toMatchObject({ ok: true, value: expect.any(Array) })
    expect((fromExperienceRows(rows) as { value: unknown[] }).value).toHaveLength(8)
  })
  it('round-trips a parsed resume role', () => {
    const saved = [{ title: 'PM', company: 'Beta', start: '2018-05', end: null, highlights: ['Shipped v2'] }]
    expect(fromExperienceRows(toExperienceRows(saved))).toEqual({ ok: true, value: saved })
  })
})

describe('fromEducationRows', () => {
  it('drops blank schools and empty degrees become null', () => {
    expect(fromEducationRows([{ school: ' MIT ', degree: '' }, { school: '', degree: 'BSc' }])).toEqual([{ school: 'MIT', degree: null }])
  })
})
