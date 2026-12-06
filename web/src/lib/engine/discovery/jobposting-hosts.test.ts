import { describe, expect, it } from 'vitest'
import {
  BATCH,
  collapseHosts,
  isJobBoardDomain,
  MAX_PENDING,
  MAX_POSTINGS,
  nextJobPostingBatch,
  parseStatsLine,
  rankHosts,
  statsUrl,
  toCandidate,
  type JobPostingHost,
} from './jobposting-hosts'

const host = (domain: string, entities: number, careersHost: string | null = null): JobPostingHost => ({ domain, entities, careersHost })

describe('parseStatsLine', () => {
  it('reads the host and the number of postings, ignoring the property table', () => {
    expect(parseStatsLine("e4s.co.uk\t1524\t44\t{'identifier': 1.0, 'title': 1.0}")).toEqual({ host: 'e4s.co.uk', entities: 44 })
  })

  it('skips the header, blank lines, junk hosts and empty counts', () => {
    expect(parseStatsLine('Domain\t#Quads of Subset\t#Entities of class\tProperties and Density')).toBeNull()
    expect(parseStatsLine('')).toBeNull()
    expect(parseStatsLine('not a host\t5\t5\t{}')).toBeNull()
    expect(parseStatsLine('acme.com\t0\t0\t{}')).toBeNull()
  })
})

describe('collapseHosts', () => {
  it('merges subdomains into the employer and remembers where the postings were', () => {
    const [acme] = collapseHosts([
      { host: 'acme.com', entities: 2 },
      { host: 'www.acme.com', entities: 1 },
      { host: 'careers.acme.com', entities: 40 },
      { host: 'jobs.acme.com', entities: 5 },
    ])
    expect(acme).toEqual({ domain: 'acme.com', entities: 48, careersHost: 'careers.acme.com' })
  })

  it('keeps no careers host when the postings are on the main site', () => {
    expect(collapseHosts([{ host: 'www.acme.com', entities: 9 }])).toEqual([{ domain: 'acme.com', entities: 9, careersHost: null }])
  })

  it('uses the registrable domain under country suffixes', () => {
    expect(collapseHosts([{ host: 'jobs.firm.co.uk', entities: 3 }])[0]).toMatchObject({ domain: 'firm.co.uk', careersHost: 'jobs.firm.co.uk' })
    expect(collapseHosts([{ host: 'careers.firm.com.hk', entities: 3 }])[0]).toMatchObject({ domain: 'firm.com.hk' })
  })

  it('drops hosts big enough to be aggregators, but keeps the largest real employers', () => {
    const out = collapseHosts([
      { host: 'rabota.ru', entities: 68_620 },
      { host: 'dhl.com', entities: 16_488 },
      { host: 'big.com', entities: MAX_POSTINGS + 1 },
    ])
    expect(out.map((h) => h.domain)).toEqual(['dhl.com'])
  })

  it('drops ATS vendors, job boards and staffing firms', () => {
    const out = collapseHosts(
      ['acme.teamtailor.com', 'acme.myworkdayjobs.com', 'jobs.lever.co', 'stepstone.de', 'jobsdb.com', 'vieclam24h.vn', 'randstad-recruitment.nl', 'acme.com'].map((h) => ({ host: h, entities: 10 })),
    )
    expect(out.map((h) => h.domain)).toEqual(['acme.com'])
  })
})

describe('isJobBoardDomain', () => {
  it.each(['indeed.com', 'workable.com', 'jooble.org', 'stellenanzeigen.de', 'lowongankerja.id', 'hays-recruitment.com', 'successfactors.eu', 'hrmos.co'])('%s is not an employer', (d) => {
    expect(isJobBoardDomain(d)).toBe(true)
  })

  it.each(['acme.com', 'ups.jobs', 'dhl.com', 'kerryprops.com', 'toyota.co.jp', 'mtr.com.hk'])('%s is', (d) => {
    expect(isJobBoardDomain(d)).toBe(false)
  })
})

describe('rankHosts', () => {
  it('puts employers in the countries candidates asked for first, then by postings', () => {
    const ranked = rankHosts([host('big.com', 900), host('small.hk', 3), host('mid.com.hk', 30), host('other.de', 400)], ['HK'])
    expect(ranked.map((h) => h.domain)).toEqual(['mid.com.hk', 'small.hk', 'big.com', 'other.de'])
  })

  it('caps the benefit of size, and is stable for equal scores', () => {
    const ranked = rankHosts([host('b.com', 5_000), host('a.com', 12_000), host('c.com', 2)])
    expect(ranked.map((h) => h.domain)).toEqual(['a.com', 'b.com', 'c.com'])
  })
})

describe('toCandidate', () => {
  it('hands evaluation the subdomain that carried the postings and the country of the domain', () => {
    expect(toCandidate(host('firm.com.hk', 12, 'careers.firm.com.hk'))).toMatchObject({
      name: 'Firm',
      domain: 'firm.com.hk',
      website: 'https://firm.com.hk',
      careersUrl: 'https://careers.firm.com.hk/',
      region: 'other',
      from: 'jobposting',
    })
  })

  it('has no careers URL, and an unknown region, when the site gives neither away', () => {
    const c = toCandidate(host('acme.com', 12))
    expect(c.careersUrl).toBeUndefined()
    expect(c.region).toBe('unknown')
  })
})

/** Just enough of the client for the two reads `nextJobPostingBatch` makes: the pending count, then every known domain. */
function fakeDb(pending: number, known: string[]) {
  return {
    from() {
      return {
        select(_cols: string, opts?: { head?: boolean }) {
          if (opts?.head) {
            const q = { eq: () => q, is: () => Promise.resolve({ count: pending, error: null }) }
            return q
          }
          return { order: () => ({ range: (from: number, to: number) => Promise.resolve({ data: known.slice(from, to + 1).map((domain) => ({ domain })), error: null }) }) }
        },
      }
    },
  } as never
}

describe('nextJobPostingBatch', () => {
  const hosts = [host('new.com', 50), host('tracked.com', 900), host('fresh.com.hk', 20), host('tracked.nl', 30)]

  it('adds employers we do not track, in order, and skips a name tracked under another country', async () => {
    const out = await nextJobPostingBatch(fakeDb(0, ['tracked.com']), { hosts, demanded: ['HK'] })
    expect(out.map((c) => c.domain)).toEqual(['fresh.com.hk', 'new.com'])
  })

  it('adds nothing while a backlog is waiting to be evaluated, and does not even download the list', async () => {
    const out = await nextJobPostingBatch(fakeDb(MAX_PENDING, []), { hosts: undefined as never })
    expect(out).toEqual([])
  })

  it('adds at most one batch', async () => {
    const many = Array.from({ length: BATCH + 50 }, (_, i) => host(`employer${i}x.com`, 5 + (i % 7)))
    const out = await nextJobPostingBatch(fakeDb(0, []), { hosts: many })
    expect(out).toHaveLength(BATCH)
  })
})

describe('statsUrl', () => {
  it('points at the release asked for', () => {
    expect(statsUrl('2024-12')).toContain('/structureddata/2024-12/quads/classspecific/JobPosting/JobPosting_domain_stats.csv')
  })
})
