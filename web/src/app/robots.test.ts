import { describe, expect, it } from 'vitest'
import robots from './robots'

describe('robots', () => {
  it('lets mail clients fetch the blurred match-email logos under /api/', () => {
    const { rules } = robots()
    const list = Array.isArray(rules) ? rules : [rules]
    expect(
      list.some((rule) => {
        const allow = [rule.allow].flat()
        const disallow = [rule.disallow].flat()
        return disallow.includes('/api/') && allow.includes('/api/email/wash/')
      }),
    ).toBe(true)
  })
})
