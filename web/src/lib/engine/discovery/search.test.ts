import { afterEach, describe, expect, it, vi } from 'vitest'
import { parseFinding, resolveSearchUrl } from './search'

afterEach(() => vi.unstubAllGlobals())

describe('parseFinding', () => {
  it('reads the JSON object out of a reply that wraps it in prose or a code fence', () => {
    const text = 'Here you go:\n```json\n{"website":"acme.de","careers_url":"https://acme.de/karriere","ats_url":null}\n```'
    expect(parseFinding(text)).toEqual({ website: 'acme.de', careers_url: 'https://acme.de/karriere', ats_url: null })
  })

  it('returns nothing for a reply with no JSON or broken JSON', () => {
    expect(parseFinding('I could not find it.')).toEqual({ website: null, careers_url: null, ats_url: null })
    expect(parseFinding('{"website": acme}')).toEqual({ website: null, careers_url: null, ats_url: null })
  })
})

describe('resolveSearchUrl', () => {
  it('keeps a real page as it is, adding https when the scheme is missing', async () => {
    expect(await resolveSearchUrl('https://acme.de/jobs')).toBe('https://acme.de/jobs')
    expect(await resolveSearchUrl('acme.de/jobs')).toBe('https://acme.de/jobs')
  })

  it('has nothing for empty or unusable values', async () => {
    expect(await resolveSearchUrl(null)).toBeNull()
    expect(await resolveSearchUrl('')).toBeNull()
    expect(await resolveSearchUrl('http://')).toBeNull()
  })

  it("follows Google's grounding redirect to the page it points at", async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ url: 'https://jobs.acme.de/open' })))
    expect(await resolveSearchUrl('https://vertexaisearch.cloud.google.com/grounding-api-redirect/abc')).toBe('https://jobs.acme.de/open')
  })

  it('drops a redirect that cannot be followed', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('network') }))
    expect(await resolveSearchUrl('https://vertexaisearch.cloud.google.com/grounding-api-redirect/abc')).toBeNull()
  })
})
