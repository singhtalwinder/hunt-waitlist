import { describe, expect, it } from 'vitest'
import { conversion, emptyProductStats, eventCount, isProductEvent } from './events'

const empty = { ...emptyProductStats(), events: { apply_cta_clicked: { n: 4, users: 2 } } }

describe('product tracking helpers', () => {
  it('accepts only funnel event names', () => {
    expect(isProductEvent('apply_cta_clicked')).toBe(true)
    expect(isProductEvent('$pageview')).toBe(false)
  })

  it('formats funnel conversion', () => {
    expect(conversion(3, 10)).toBe('30%')
    expect(conversion(0, 0)).toBe('—')
  })

  it('reads event counts with a zero default', () => {
    expect(eventCount(empty, 'apply_cta_clicked')).toEqual({ n: 4, users: 2 })
    expect(eventCount(empty, 'session_started')).toEqual({ n: 0, users: 0 })
  })
})
