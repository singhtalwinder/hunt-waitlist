import { describe, expect, it } from 'vitest'
import robots from './robots'

describe('robots', () => {
  it('lets mail clients fetch the blurred match-email logos under /api/', () => {
    const star = robots().rules[0] as { allow?: string | string[]; disallow?: string | string[] }
    const allow = [star.allow].flat()
    const disallow = [star.disallow].flat()
    expect(disallow).toContain('/api/')
    expect(allow).toContain('/api/email/wash/')
  })
})
