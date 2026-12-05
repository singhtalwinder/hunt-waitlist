import { describe, expect, it } from 'vitest'
import { confirmBoardOwner } from './board-evidence'

const lever = { method: 'lever' as const, atsSlug: 'acme', config: {} }
const job = (url: string, description: string | null = null, applyUrl: string | null = null) => ({ url, applyUrl, description })

describe('confirmBoardOwner', () => {
  it('confirms a board whose postings link to the company site', async () => {
    const jobs = [job('https://acme.com/jobs?gh_jid=1'), job('https://acme.com/jobs?gh_jid=2'), job('https://boards.greenhouse.io/acme/jobs/3')]
    expect(await confirmBoardOwner(lever, { domain: 'acme.com' }, jobs)).toBe('job links point to acme.com')
  })

  it('confirms a board whose postings name the company site in more than one posting', async () => {
    const jobs = [job('https://jobs.lever.co/acme/1', 'Learn more at www.acme.com'), job('https://jobs.lever.co/acme/2', 'See https://acme.com/about')]
    expect(await confirmBoardOwner(lever, { domain: 'www.acme.com' }, jobs)).toBe('job descriptions name acme.com')
  })

  it('does not confirm a board that points at a different company', async () => {
    const jobs = [job('https://other.com/jobs?gh_jid=1'), job('https://other.com/jobs?gh_jid=2')]
    expect(await confirmBoardOwner(lever, { domain: 'acme.com' }, jobs)).toBeNull()
  })

  it('does not confirm on a matching name or slug alone', async () => {
    const jobs = [job('https://jobs.lever.co/acme/1', 'Acme is hiring'), job('https://jobs.lever.co/acme/2', 'Join Acme')]
    expect(await confirmBoardOwner(lever, { domain: 'acme.com' }, jobs)).toBeNull()
  })

  it('has nothing to confirm without jobs, or for a placeholder company', async () => {
    expect(await confirmBoardOwner(lever, { domain: 'acme.com' }, [])).toBeNull()
    expect(await confirmBoardOwner(lever, { domain: 'acme.lever.invalid' }, [job('https://acme.lever.invalid/jobs')])).toBeNull()
  })
})
