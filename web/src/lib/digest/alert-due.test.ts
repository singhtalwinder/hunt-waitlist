import { describe, expect, it } from 'vitest'
import { dueForAlert } from './alert-due'

const us = { id: 'us', preferences: { homeCountry: 'US' } }
const uk = { id: 'uk', preferences: { homeCountry: 'GB' } }
const nowhere = { id: 'none', preferences: {} }

describe('dueForAlert', () => {
  it('picks only the people whose local time is 9am or 6pm', () => {
    // 14:05 UTC in December: 9:05 in New York, 14:05 in London.
    const r = dueForAlert([us, uk, nowhere], new Date('2026-12-01T14:05:00Z'))
    expect(r.due).toEqual([{ candidateId: 'us', slot: '2026-12-01T09' }])
    expect(r.unplaced).toBe(1)
  })
  it('catches London at 6pm, and New York at 6pm five hours later', () => {
    expect(dueForAlert([us, uk], new Date('2026-12-01T18:05:00Z')).due).toEqual([{ candidateId: 'uk', slot: '2026-12-01T18' }])
    expect(dueForAlert([us, uk], new Date('2026-12-01T23:05:00Z')).due).toEqual([{ candidateId: 'us', slot: '2026-12-01T18' }])
  })
  it('sends nothing at other hours', () => {
    expect(dueForAlert([us, uk], new Date('2026-12-01T03:05:00Z')).due).toEqual([])
  })
  it('tolerates missing or odd preferences', () => {
    expect(dueForAlert([{ id: 'x', preferences: null }], new Date()).unplaced).toBe(1)
  })
})
