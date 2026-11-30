import { describe, expect, it } from 'vitest'
import { cleanTitle, rankTitles } from './titles'

describe('cleanTitle', () => {
  it('drops tags, locations and trailing detail', () => {
    expect(cleanTitle('Senior Software Engineer (Remote, US)')).toBe('Senior Software Engineer')
    expect(cleanTitle('Product Designer - London')).toBe('Product Designer')
    expect(cleanTitle('Data Analyst | Growth')).toBe('Data Analyst')
  })
  it('skips junk', () => {
    expect(cleanTitle('QA')).toBeNull()
    expect(cleanTitle('x'.repeat(80))).toBeNull()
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
})
