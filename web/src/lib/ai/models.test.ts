import { describe, expect, it } from 'vitest'
import { embeddingCostUsd, tokenCostUsd } from './models'

describe('tokenCostUsd', () => {
  const tokens = { input: 1_000_000, output: 1_000_000 }

  it('prices the default model per million tokens', () => {
    expect(tokenCostUsd('gemini-3.5-flash-lite', tokens)).toBeCloseTo(2.8)
  })

  it('prices gemini-3.8-flash at the introductory rate, then at double from 1 January 2027', () => {
    expect(tokenCostUsd('gemini-3.8-flash', tokens, new Date('2026-12-31T23:59:59Z'))).toBeCloseTo(4.5)
    expect(tokenCostUsd('gemini-3.8-flash', tokens, new Date('2027-01-01T00:00:00Z'))).toBeCloseTo(9)
  })

  it('prices an unknown model like the default', () => {
    expect(tokenCostUsd('gemini-9', tokens)).toBeCloseTo(2.8)
  })
})

describe('embeddingCostUsd', () => {
  it('is $0.20 per million tokens', () => {
    expect(embeddingCostUsd(1_000_000)).toBeCloseTo(0.2)
  })
})
