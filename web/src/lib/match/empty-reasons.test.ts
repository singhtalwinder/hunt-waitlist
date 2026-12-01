import { describe, expect, it } from 'vitest'
import { emptyReasons } from './empty-reasons'

const base = { workplaces: ['remote', 'hybrid', 'onsite'] as ('remote' | 'hybrid' | 'onsite')[], workCountries: [] as string[] }

describe('emptyReasons', () => {
  it('has nothing to say when nothing obvious narrows the results', () => {
    expect(emptyReasons(base)).toEqual([])
    expect(emptyReasons({ ...base, workCountries: ['US', 'GB'] })).toEqual([])
  })

  it('treats countries outside the US, UK and Europe as covered', () => {
    expect(emptyReasons({ ...base, workCountries: ['HK', 'IN'] })).toEqual([])
  })

  it('flags a country code that is not a country', () => {
    const reasons = emptyReasons({ ...base, workCountries: ['ZZ'] })
    expect(reasons).toHaveLength(1)
  })

  it('does not flag a list that includes a real country', () => {
    expect(emptyReasons({ ...base, workCountries: ['ZZ', 'GB'] })).toEqual([])
  })

  it('flags remote being off', () => {
    const reasons = emptyReasons({ ...base, workplaces: ['onsite'], workCountries: ['ZZ'] })
    expect(reasons).toHaveLength(2)
    expect(reasons[1].problem).toMatch(/remote/i)
  })
})
