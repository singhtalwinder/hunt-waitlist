import { describe, expect, it } from 'vitest'
import { emptyReasons } from './empty-reasons'

const base = { workplaces: ['remote', 'hybrid', 'onsite'] as ('remote' | 'hybrid' | 'onsite')[], homeCountry: 'GB' as string | null, relocation: null as 'no' | 'country' | 'international' | null }

describe('emptyReasons', () => {
  it('has nothing to say when nothing obvious narrows the results', () => {
    expect(emptyReasons(base)).toEqual([])
  })

  it('flags on-site only for someone outside the markets who will not move abroad', () => {
    const reasons = emptyReasons({ workplaces: ['onsite'], homeCountry: 'HK', relocation: 'country' })
    expect(reasons).toHaveLength(2)
    expect(reasons[0].problem).toContain('Hong Kong')
    expect(reasons[0].problem).toContain('United States, United Kingdom and Europe')
    expect(reasons[1].problem).toMatch(/remote/i)
  })

  it('does not blame a home country we cover', () => {
    expect(emptyReasons({ ...base, workplaces: ['onsite'], homeCountry: 'DE', relocation: 'no' })).toHaveLength(1)
  })

  it('does not flag staying put for someone who would move abroad', () => {
    expect(emptyReasons({ ...base, homeCountry: 'HK', relocation: 'international' })).toEqual([])
  })

  it('ignores an unknown or unset country', () => {
    expect(emptyReasons({ ...base, homeCountry: 'OTHER', relocation: 'no' })).toEqual([])
    expect(emptyReasons({ ...base, homeCountry: null, relocation: 'no' })).toEqual([])
  })

  it('still explains the location limit when remote is on, without suggesting remote', () => {
    const reasons = emptyReasons({ ...base, homeCountry: 'HK', relocation: 'country' })
    expect(reasons).toHaveLength(1)
    expect(reasons[0].problem).toContain('Hong Kong')
    expect(reasons[0].fix).not.toMatch(/turn on remote/i)
  })
})
