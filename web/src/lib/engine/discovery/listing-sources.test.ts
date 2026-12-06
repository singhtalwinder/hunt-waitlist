import { describe, expect, it } from 'vitest'
import { parseWaybackLines, waybackQueries, waybackQuery, WAYBACK_METHODS } from './archive'
import { parseBraveResults, searchQuery, SEARCH_SITES, SEARCH_TERMS } from './web-search'
import { parseWorkableSearch, sameCompanyName, workableSlugGuesses } from './workable-search'

describe('the Wayback Machine walk', () => {
  it('turns a path pattern into a prefix query and a subdomain pattern into a domain query', () => {
    expect(waybackQuery('lever', 'jobs.lever.co/*')).toEqual({ method: 'lever', url: 'jobs.lever.co/', matchType: 'prefix' })
    expect(waybackQuery('teamtailor', '*.teamtailor.com/*')).toEqual({ method: 'teamtailor', url: 'teamtailor.com', matchType: 'domain' })
    expect(waybackQuery('bamboohr', '*.bamboohr.com/careers*')).toEqual({ method: 'bamboohr', url: 'bamboohr.com', matchType: 'domain' })
  })

  it('reads Lever first and leaves Oracle to Common Crawl', () => {
    const queries = waybackQueries()
    expect(queries[0].method).toBe('lever')
    expect(WAYBACK_METHODS).not.toContain('oracle')
    expect(queries.some((q) => q.method === 'workday')).toBe(true)
  })

  it('keeps only the URL lines of a page', () => {
    expect(parseWaybackLines('https://jobs.lever.co/acme/1\n\nhttps://jobs.lever.co/beta\n<html>')).toEqual(['https://jobs.lever.co/acme/1', 'https://jobs.lever.co/beta'])
  })
})

describe("Workable's job search", () => {
  const job = (id: string, title: string, website: string | null, countryName = 'United States') => ({
    title: 'Role',
    location: { city: 'Austin', subregion: 'Texas', countryName },
    company: { id, title, website },
  })

  it('makes one entry per company with its domain and where its jobs are', () => {
    const { companies, next } = parseWorkableSearch({
      jobs: [job('a', 'Pact Coffee', 'http://www.pactcoffee.com', 'United Kingdom'), job('a', 'Pact Coffee', 'http://www.pactcoffee.com'), job('b', 'No Site', null), { company: { id: 'c' } }],
      nextPageToken: 'tok',
    })
    expect(next).toBe('tok')
    expect(companies).toEqual([
      { id: 'a', name: 'Pact Coffee', domain: 'pactcoffee.com', locations: ['Austin, Texas, United Kingdom', 'Austin, Texas, United States'] },
      { id: 'b', name: 'No Site', domain: null, locations: ['Austin, Texas, United States'] },
    ])
  })

  it('ends the walk when there is no next page, and never takes a social profile for a website', () => {
    const { companies, next } = parseWorkableSearch({ jobs: [job('a', 'Acme', 'https://www.linkedin.com/company/acme')] })
    expect(next).toBeNull()
    expect(companies[0].domain).toBeNull()
  })

  it('guesses board slugs from the name, then the domain', () => {
    expect(workableSlugGuesses('Pact Coffee', 'pactcoffee.com')).toEqual(['pactcoffee', 'pact-coffee'])
    expect(workableSlugGuesses('Mast-Jägermeister US', 'mastjagermeisterus.com')).toEqual(['mastjagermeisterus', 'mast-jagermeister-us'])
    expect(workableSlugGuesses('City Wide Facility Solutions', 'gocitywide.com')).toEqual(['citywidefacilitysolutions', 'city-wide-facility-solutions', 'gocitywide'])
  })

  it('accepts a board only under the same name', () => {
    expect(sameCompanyName('Greenberg-Larraby, Inc. (GLI)', 'greenberg larraby inc gli')).toBe(true)
    expect(sameCompanyName('Acme', 'Acme Labs')).toBe(false)
    expect(sameCompanyName('!', '?')).toBe(false)
  })
})

describe('search engine results', () => {
  it('walks every term for one vendor before the next, quoting phrases', () => {
    expect(searchQuery(0)).toBe(`site:${SEARCH_SITES[0]} ${SEARCH_TERMS[0]}`)
    expect(searchQuery(SEARCH_TERMS.length)).toBe(`site:${SEARCH_SITES[1]} ${SEARCH_TERMS[0]}`)
    expect(searchQuery(SEARCH_TERMS.indexOf('product manager'))).toBe(`site:${SEARCH_SITES[0]} "product manager"`)
  })

  it("reads the result URLs and whether there's another page", () => {
    expect(parseBraveResults({ web: { results: [{ url: 'https://jobs.lever.co/acme' }, { title: 'x' }] }, query: { more_results_available: true } })).toEqual({
      urls: ['https://jobs.lever.co/acme'],
      more: true,
    })
    expect(parseBraveResults({})).toEqual({ urls: [], more: false })
  })
})
