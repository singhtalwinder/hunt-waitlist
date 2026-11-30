import { describe, expect, it } from 'vitest'
import { emptyReasons } from './empty-reasons'

const base = { workplaces: ['remote', 'hybrid', 'onsite'] as ('remote' | 'hybrid' | 'onsite')[], workCountries: [] as string[] }

describe('emptyReasons', () => {
  it('has nothing to say when nothing obvious narrows the results', () => {
    expect(emptyReasons(base)).toEqual([])
    expect(emptyReasons({ ...base, workCountries: ['US', 'GB'] })).toEqual([])
  })

  it('flags wanting to work only where we have no jobs', () => {
    const reasons = emptyReasons({ ...base, workCountries: ['HK'] })
    expect(reasons).toHaveLength(1)
    expect(reasons[0].problem).toContain('Hong Kong')
  })

  it('does not flag a list that includes a country we cover', () => {
    expect(emptyReasons({ ...base, workCountries: ['HK', 'GB'] })).toEqual([])
  })

  it('flags remote being off', () => {
    const reasons = emptyReasons({ ...base, workplaces: ['onsite'], workCountries: ['HK'] })
    expect(reasons).toHaveLength(2)
    expect(reasons[1].problem).toMatch(/remote/i)
  })
})
