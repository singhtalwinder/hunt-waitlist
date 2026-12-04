import { describe, expect, it } from 'vitest'
import { cleanTitle, filterTitles, rankTitles } from './titles'

describe('cleanTitle', () => {
  it('drops tags, locations and trailing detail', () => {
    expect(cleanTitle('Senior Software Engineer (Remote, US)')).toBe('Senior Software Engineer')
    expect(cleanTitle('Product Designer - London')).toBe('Product Designer')
    expect(cleanTitle('Data Analyst | Growth')).toBe('Data Analyst')
  })

  it('keeps the role, not the shift, when they are dashed together', () => {
    expect(cleanTitle('Weekend Night Shift - Casting Melter')).toBe('Casting Melter')
    expect(cleanTitle('CNC Operator - Lathe - 2nd shift')).toBe('CNC Operator')
    expect(cleanTitle('Line Assist - E Shift')).toBe('Line Assist')
    expect(cleanTitle('Maintenance Technician - 2nd Shift')).toBe('Maintenance Technician')
    expect(cleanTitle('Industrial Maintenance Technician, 2nd Shift')).toBe('Industrial Maintenance Technician')
    expect(cleanTitle('2nd shift Supervisor, Machining')).toBe('Supervisor, Machining')
  })

  it('keeps a real title when a team or specialty is dashed on', () => {
    expect(cleanTitle('Member of Technical Staff - Forward Deployed Engineer')).toBe('Member of Technical Staff')
    expect(cleanTitle('Software Engineer - NYC')).toBe('Software Engineer')
  })

  it('skips junk', () => {
    expect(cleanTitle('QA')).toBeNull()
    expect(cleanTitle('x'.repeat(80))).toBeNull()
    expect(cleanTitle('2nd shift')).toBeNull()
    expect(cleanTitle('Weekend Night Shift')).toBeNull()
    expect(cleanTitle('JULIAN EUELL FUTURE FACULTY FELLOWSHIP - SOCIOLOGY')).toBeNull()
    expect(cleanTitle('Estágio em Logistica')).toBeNull()
    expect(cleanTitle('Internship')).toBeNull()
    expect(cleanTitle('Growth')).toBeNull()
    expect(cleanTitle('HISTORY')).toBeNull()
  })

  it('title-cases shouting titles that are still jobs', () => {
    expect(cleanTitle('ENVIRONMENTAL SAFETY SPECIALIST')).toBe('Environmental Safety Specialist')
  })
})

describe('rankTitles', () => {
  const raw = ['Software Engineer', 'software engineer (Remote)', 'Software Engineer - NYC', 'Senior Software Engineer', 'Staff Engineer', 'Product Manager']
  it('merges case and decoration, most common first', () => {
    expect(rankTitles(raw, '', 10)).toEqual(['Software Engineer', 'Product Manager', 'Senior Software Engineer', 'Staff Engineer'])
  })
  it('filters by the query and puts prefix matches first', () => {
    expect(rankTitles(raw, 'engineer', 10)).toEqual(['Software Engineer', 'Senior Software Engineer', 'Staff Engineer'])
    expect(rankTitles(raw, 'staff', 10)).toEqual(['Staff Engineer'])
    expect(rankTitles([...raw, 'Engineering Manager'], 'eng', 10)[0]).toBe('Engineering Manager')
  })
  it('does not let shift postings or named fellowships into the list', () => {
    const noisy = [
      ...raw,
      ...Array.from({ length: 20 }, () => 'Weekend Night Shift - Casting Melter'),
      ...Array.from({ length: 15 }, () => 'JULIAN EUELL FUTURE FACULTY FELLOWSHIP - HISTORY'),
    ]
    const out = rankTitles(noisy, '', 8)
    expect(out).toContain('Software Engineer')
    expect(out).toContain('Casting Melter')
    expect(out.join(' ')).not.toMatch(/shift|fellowship/i)
  })
})

describe('filterTitles', () => {
  const titles = ['Software Engineer', 'Senior Software Engineer', 'Staff Engineer', 'Product Manager', 'Engineering Manager']
  it('returns the most common first when the query is empty', () => {
    expect(filterTitles(titles, '', 3)).toEqual(['Software Engineer', 'Senior Software Engineer', 'Staff Engineer'])
  })
  it('puts prefix matches first without another database trip', () => {
    expect(filterTitles(titles, 'eng', 10)[0]).toBe('Engineering Manager')
    expect(filterTitles(titles, 'staff', 10)).toEqual(['Staff Engineer'])
  })
})
