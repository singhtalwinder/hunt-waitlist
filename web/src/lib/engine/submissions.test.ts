import { describe, expect, it, vi } from 'vitest'
import type { ServiceClient } from '@/lib/supabase/service'
import type { Evaluation } from './discover'
import type { CandidateInput } from './discover'
import { publicOnlyActive } from './ssrf'
import { cleanCompanyName, domainTld, normalizeSubmission, outcomeFromEvaluation, processSubmission, type SubmissionDeps } from './submissions'
import type { Recipe } from './types'

function ok(input: string) {
  const r = normalizeSubmission(input)
  if (!r.ok) throw new Error(`expected ${input} to be accepted: ${r.message}`)
  return r
}

describe('normalizeSubmission: what people paste', () => {
  it.each([
    ['https://acme.com/careers', 'https://acme.com/careers', 'acme.com'],
    ['https://www.acme.com/careers/', 'https://www.acme.com/careers/', 'acme.com'],
    ['www.acme.com/careers', 'https://www.acme.com/careers', 'acme.com'],
    ['acme.com', 'https://acme.com', 'acme.com'],
    ['  acme.com  ', 'https://acme.com', 'acme.com'],
    ['ACME.COM/Careers', 'https://acme.com/Careers', 'acme.com'],
    ['http://acme.com', 'http://acme.com', 'acme.com'],
    ['//acme.com/jobs', 'https://acme.com/jobs', 'acme.com'],
    ['https://careers.acme.co.uk/', 'https://careers.acme.co.uk', 'acme.co.uk'],
    ['jobs.acme.com.au/search?dept=eng', 'https://jobs.acme.com.au/search?dept=eng', 'acme.com.au'],
    ['https://acme.com/careers?utm_source=linkedin&utm_medium=x&team=eng#open', 'https://acme.com/careers?team=eng', 'acme.com'],
    ['https://acme.com/careers?fbclid=abc', 'https://acme.com/careers', 'acme.com'],
    ['https://bücher.de/karriere', 'https://xn--bcher-kva.de/karriere', 'xn--bcher-kva.de'],
    ['https://acme.com:443/careers', 'https://acme.com/careers', 'acme.com'],
    ['https://acme.com./careers', 'https://acme.com/careers', 'acme.com'],
  ])('accepts %s', (input, url, domain) => {
    expect(ok(input)).toEqual({ ok: true, url, domain })
  })

  it('keeps a pasted careers path so the evaluator starts from it', () => {
    expect(ok('acme.id/karir/lowongan').url).toBe('https://acme.id/karir/lowongan')
  })

  it.each([
    ['https://boards.greenhouse.io/acme', 'greenhouse', 'acme'],
    ['boards.greenhouse.io/acme/jobs/12345', 'greenhouse', 'acme'],
    ['https://job-boards.greenhouse.io/acme', 'greenhouse', 'acme'],
    ['https://jobs.lever.co/acme', 'lever', 'acme'],
    ['jobs.lever.co/acme/abc-123?lever-source=x', 'lever', 'acme'],
    ['https://jobs.ashbyhq.com/acme', 'ashby', 'acme'],
    ['https://apply.workable.com/acme/', 'workable', 'acme'],
    ['https://acme.recruitee.com/o/engineer', 'recruitee', 'acme'],
    ['https://acme.jobs.personio.de/', 'personio', 'acme'],
    ['https://boards.greenhouse.io/embed/job_board?for=acme', 'greenhouse', 'acme'],
  ])('recognises the ATS board in %s', (input, method, slug) => {
    const r = ok(input)
    expect(r.hint).toMatchObject({ method, atsSlug: slug })
    expect(r.domain).toBe(`${slug}.${method}.invalid`)
    expect(r.url.startsWith('http')).toBe(true)
  })

  it('does not take a company page that merely mentions a board for the board itself', () => {
    const r = ok('https://acme.com/redirect?to=https://boards.greenhouse.io/other')
    expect(r.hint).toBeUndefined()
    expect(r.domain).toBe('acme.com')
    expect(ok('https://boards.greenhouse.io.evil-site.com/acme').hint).toBeUndefined()
    expect(ok('https://acme.recruitee.com.evil-site.com/').domain).toBe('evil-site.com')
  })

  it('names the board for a Workday site', () => {
    const r = ok('https://acme.wd5.myworkdayjobs.com/en-US/External')
    expect(r.hint).toMatchObject({ method: 'workday' })
  })
})

describe('normalizeSubmission: refused', () => {
  const rejected = (input: unknown) => {
    const r = normalizeSubmission(input)
    if (r.ok) throw new Error(`expected ${String(input)} to be rejected, got ${r.url}`)
    expect(r.message.length).toBeGreaterThan(5)
    return r
  }

  it.each([
    'https://www.linkedin.com/company/acme/',
    'linkedin.com/company/acme/jobs',
    'https://uk.linkedin.com/company/acme',
    'https://www.facebook.com/acme',
    'https://twitter.com/acme',
    'https://x.com/acme',
    'https://www.instagram.com/acme',
    'https://github.com/acme',
    'https://linktr.ee/acme',
  ])('rejects social: %s', (input) => void expect(rejected(input).reason).toMatch(/social|not_employer/))

  it.each(['https://www.google.com/search?q=acme+careers', 'bing.com/search?q=acme', 'duckduckgo.com/?q=acme', 'https://search.yahoo.com/search?p=acme'])('rejects search: %s', (input) => {
    expect(rejected(input).reason).toBe('search')
  })

  it.each([
    'https://www.indeed.com/cmp/Acme',
    'https://in.indeed.com/q-acme-jobs.html',
    'https://www.glassdoor.com/Jobs/acme-jobs.htm',
    'https://www.naukri.com/acme-jobs',
    'https://my.jobstreet.com/acme-jobs',
    'https://www.wanted.co.kr/company/123',
    'https://www.seek.com.au/acme-jobs',
    'https://www.monster.com/jobs/search?q=acme',
    'https://www.ziprecruiter.com/c/Acme/Jobs',
    'https://www.foundit.in/search/acme-jobs',
  ])('rejects job boards: %s', (input) => {
    expect(rejected(input).reason).toBe('job_board')
  })

  it.each([
    'http://127.0.0.1/careers',
    'http://127.1',
    'http://2130706433/',
    'http://0x7f000001/',
    'http://0177.0.0.1/',
    'http://localhost',
    'http://localhost:3000/careers',
    'http://[::1]/',
    'http://[::ffff:127.0.0.1]/',
    'http://[fd00::1]/',
    'http://10.0.0.5/careers',
    'http://192.168.1.1',
    'http://172.16.5.4',
    'http://169.254.169.254/latest/meta-data/',
    'http://metadata.google.internal/computeMetadata/v1/',
    'http://printer.local',
    'http://app.localhost',
    'http://8.8.8.8',
    '93.184.216.34/careers',
    'http://intranet/jobs',
  ])('rejects addresses and private hosts: %s', (input) => {
    expect(rejected(input).reason).toMatch(/address|invalid/)
  })

  it.each([
    'javascript:alert(1)',
    'JaVaScRiPt:alert(document.cookie)',
    'data:text/html,<script>alert(1)</script>',
    'file:///etc/passwd',
    'ftp://acme.com/careers',
    'mailto:jobs@acme.com',
    'jobs@acme.com',
    'gopher://acme.com',
    'view-source:https://acme.com',
    'ssh://acme.com',
  ])('rejects non-web input: %s', (input) => {
    rejected(input)
  })

  it.each([
    'https://user:pass@acme.com/careers',
    'https://acme.com@127.0.0.1/',
    'https://acme.com:8443/careers',
    'http://acme.com:8080',
    'http://acme.com:22/',
  ])('rejects credentials and ports: %s', (input) => {
    rejected(input)
  })

  it.each([
    '',
    '   ',
    'acme',
    'not a url',
    'acme .com',
    'acme.com\nevil.com',
    'acme.com\tevil.com',
    'acme.com\u0000.evil.com',
    'https://acme.com/\u200bcareers',
    'https://.com',
    'https://-acme.com',
    'https://acme..com',
    'https://acme.c',
    'https://acme.123',
    'https://exa_mple.com',
    '.',
    'http://',
    'https:///careers',
    'acme.com and also globex.com',
  ])('rejects malformed input: %j', (input) => {
    rejected(input)
  })

  it('rejects hosting platforms and link shorteners, whose domain is not the employer’s own', () => {
    for (const input of ['acme.vercel.app', 'acme.github.io', 'https://bit.ly/3abc', 'acme.netlify.app/jobs', 'acme.myshopify.com']) rejected(input)
  })

  it('rejects over-long input and non-strings', () => {
    expect(rejected(`https://acme.com/${'a'.repeat(3000)}`).reason).toBe('too_long')
    expect(rejected('a'.repeat(100_000)).reason).toBe('too_long')
    for (const input of [undefined, null, 42, {}, [], ['acme.com']]) expect(rejected(input).reason).toBe('empty')
  })

  it('treats a backslash trick as the host before it, never the one after', () => {
    const r = ok('http://acme.com\\@127.0.0.1/')
    expect(r.domain).toBe('acme.com')
    expect(ok('http://evil.com#@acme.com').domain).toBe('evil.com')
  })

  it('never returns a result that fetch could send to a private host', () => {
    for (const input of ['acme.com', 'http://127.0.0.1', 'http://localhost', 'http://[::1]', 'jobs.lever.co/x', '10.0.0.1']) {
      const r = normalizeSubmission(input)
      if (r.ok) expect(new URL(r.url).hostname).not.toMatch(/^(127\.|10\.|192\.168\.|169\.254\.|localhost|\[)/)
    }
  })
})

describe('domainTld and cleanCompanyName', () => {
  it('reports only the top-level domain', () => {
    expect(domainTld('acme.com')).toBe('com')
    expect(domainTld('acme.co.id')).toBe('id')
    expect(domainTld('acme.greenhouse.invalid')).toBe('ats')
    expect(domainTld('weird')).toBe('weird')
  })

  it('cleans a typed company name', () => {
    expect(cleanCompanyName('  Acme   Corp  ')).toBe('Acme Corp')
    expect(cleanCompanyName('<script>alert(1)</script>')).toBe('script alert(1) /script')
    expect(cleanCompanyName('A')).toBeNull()
    expect(cleanCompanyName(undefined)).toBeNull()
    expect(cleanCompanyName('x'.repeat(500))?.length).toBe(80)
  })
})

describe('outcomeFromEvaluation', () => {
  const ev = (status: Evaluation['status'], reason: string): Evaluation => ({ status, reason })

  it('turns an approval into "added" with the job count', () => {
    expect(outcomeFromEvaluation(ev('active', 'Auto-approved: x'), 14)).toMatchObject({ status: 'added', jobsFound: 14, detail: 'Now tracking 14 open roles.' })
    expect(outcomeFromEvaluation(ev('active', 'Auto-approved: x'), 1).detail).toBe('Now tracking 1 open role.')
    expect(outcomeFromEvaluation(ev('active', 'Auto-approved: x'), null)).toMatchObject({ status: 'added', jobsFound: null })
  })

  it('explains rejections and review-queue outcomes without internal wording', () => {
    expect(outcomeFromEvaluation(ev('rejected', 'Site unreachable'), null).status).toBe('failed')
    expect(outcomeFromEvaluation(ev('rejected', 'No job source found on the site'), null)).toMatchObject({ status: 'no_jobs_found', detail: 'We couldn’t find a jobs page on that site.' })
    expect(outcomeFromEvaluation(ev('rejected', 'None of the 9 roles has a usable location'), null)).toMatchObject({ status: 'rejected', jobsFound: 9 })
    expect(outcomeFromEvaluation(ev('candidate', 'Job source found but no open roles right now'), null)).toMatchObject({ status: 'no_jobs_found', jobsFound: 0 })
    expect(outcomeFromEvaluation(ev('candidate', 'Recruitment or staffing agency: listings are for other employers'), null).status).toBe('rejected')
    const guess = outcomeFromEvaluation(ev('candidate', 'Source is a guess (x); confirm it belongs to Acme'), null)
    expect(guess.status).toBe('no_jobs_found')
    expect(guess.detail).not.toMatch(/guess|confidence|recipe/i)
  })
})

// ---------------------------------------------------------------------------
// processSubmission with a fake database
// ---------------------------------------------------------------------------

type Row = Record<string, unknown>

/** An in-memory stand-in for the slice of the Supabase client the engine uses. */
function fakeDb(seed: Record<string, Row[]>) {
  const tables: Record<string, Row[]> = { employer_submissions: [], companies: [], company_sources: [], ...seed }
  const get = (row: Row, column: string): unknown => {
    if (!column.includes('->>')) return row[column]
    const [col, key] = column.split('->>')
    return (row[col] as Record<string, unknown> | null)?.[key]
  }
  const from = (table: string) => {
    const filters: ((r: Row) => boolean)[] = []
    let patch: Row | null = null
    const run = () => {
      const matched = (tables[table] ??= []).filter((r) => filters.every((f) => f(r)))
      if (patch) for (const r of matched) Object.assign(r, patch)
      return matched
    }
    const result = (single: boolean) => {
      const data = run()
      return { data: single ? (data[0] ?? null) : data, error: null }
    }
    const b: Record<string, unknown> = {
      select: () => b,
      limit: () => b,
      eq: (c: string, v: unknown) => (filters.push((r) => get(r, c) === v), b),
      in: (c: string, vs: unknown[]) => (filters.push((r) => vs.includes(get(r, c))), b),
      ilike: (c: string, p: string) => {
        const re = new RegExp(`^${p.replace(/\\(.)/g, '\u0000$1').replace(/%/g, '.*').replace(/_/g, '.').replace(/\u0000(.)/g, (_, ch) => ch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))}$`, 'i')
        filters.push((r) => re.test(String(get(r, c) ?? '')))
        return b
      },
      update: (p: Row) => ((patch = p), b),
      maybeSingle: async () => result(true),
      single: async () => result(true),
      then: (resolve: (v: unknown) => void, reject: (e: unknown) => void) => Promise.resolve(result(false)).then(resolve, reject),
    }
    return b
  }
  return { db: { from } as unknown as ServiceClient, tables }
}

const USER = '11111111-1111-4111-8111-111111111111'
const CANDIDATE = '22222222-2222-4222-8222-222222222222'

function submission(url: string, domain: string, extra: Row = {}): Row {
  return { id: 's1', user_id: USER, candidate_id: CANDIDATE, submitted_url: url, domain, company_name: null, company_id: null, status: 'pending', detail: null, jobs_found: null, checked_at: null, created_at: new Date().toISOString(), ...extra }
}

function deps(over: Partial<SubmissionDeps> = {}, tables?: { companies: Row[] }) {
  const addCandidates = vi.fn(async (_db: ServiceClient, rows: CandidateInput[]) => {
    for (const r of rows) tables?.companies.push({ id: `c-${r.domain}`, domain: r.domain, status: 'candidate', evaluated_at: null, review_reason: null, careers_url: r.careersUrl ?? null, discovery_hint: r.hint ?? null })
    return rows.length
  })
  const evaluate = vi.fn(async (): Promise<Evaluation> => ({ status: 'active', reason: 'Auto-approved: linked ATS, 12 roles with a known location' }))
  const merged: SubmissionDeps = {
    evaluate: evaluate as unknown as SubmissionDeps['evaluate'],
    assess: vi.fn(async () => ({ kind: 'transient' as const, reason: 'not stubbed' })),
    addCandidates: addCandidates as unknown as SubmissionDeps['addCandidates'],
    countJobs: vi.fn(async () => 14),
    ai: () => true,
    ...over,
  }
  return { merged, addCandidates, evaluate }
}

const row = (tables: Record<string, Row[]>) => tables.employer_submissions[0]

describe('processSubmission', () => {
  it('adds a new employer, evaluates it with every heavy option, and records the roles found', async () => {
    const { db, tables } = fakeDb({ employer_submissions: [submission('https://acme.id/karir', 'acme.id')] })
    const { merged, addCandidates, evaluate } = deps({}, tables as { companies: Row[] })
    const result = await processSubmission(db, 's1', merged)

    expect(result).toMatchObject({ status: 'added', jobsFound: 14, companyId: 'c-acme.id', candidateId: CANDIDATE, userId: USER, domain: 'acme.id' })
    expect(addCandidates).toHaveBeenCalledWith(db, [expect.objectContaining({ domain: 'acme.id', from: 'user_submission', careersUrl: 'https://acme.id/karir', hint: null, region: 'unknown' })])
    expect(evaluate).toHaveBeenCalledWith(db, 'c-acme.id', { allowBrowser: true, allowLlm: true, allowAgent: true })
    expect(row(tables)).toMatchObject({ status: 'added', jobs_found: 14, company_id: 'c-acme.id', detail: 'Now tracking 14 open roles.' })
    expect(row(tables).checked_at).toEqual(expect.any(String))
  })

  it('turns the model and agent off when no AI key is configured', async () => {
    const { db, tables } = fakeDb({ employer_submissions: [submission('https://acme.id', 'acme.id')] })
    const { merged, evaluate } = deps({ ai: () => false }, tables as { companies: Row[] })
    await processSubmission(db, 's1', merged)
    expect(evaluate).toHaveBeenCalledWith(db, 'c-acme.id', { allowBrowser: true, allowLlm: false, allowAgent: false })
  })

  it('runs the evaluation under strict network checks', async () => {
    const { db, tables } = fakeDb({ employer_submissions: [submission('https://acme.id', 'acme.id')] })
    let strict = false
    const { merged } = deps({ evaluate: (async () => ((strict = publicOnlyActive()), { status: 'candidate', reason: 'x' })) as unknown as SubmissionDeps['evaluate'] }, tables as { companies: Row[] })
    await processSubmission(db, 's1', merged)
    expect(strict).toBe(true)
  })

  it('does not set a careers URL for a bare homepage', async () => {
    const { db, tables } = fakeDb({ employer_submissions: [submission('https://acme.id/', 'acme.id')] })
    const { merged, addCandidates } = deps({}, tables as { companies: Row[] })
    await processSubmission(db, 's1', merged)
    expect(addCandidates).toHaveBeenCalledWith(db, [expect.objectContaining({ careersUrl: null })])
  })

  it('links a company we already track by domain, without evaluating it again', async () => {
    const { db, tables } = fakeDb({
      employer_submissions: [submission('https://acme.com/careers', 'acme.com')],
      companies: [{ id: 'c1', domain: 'acme.com', status: 'active', evaluated_at: null, review_reason: null, careers_url: null, discovery_hint: null }],
    })
    const { merged, evaluate, addCandidates } = deps()
    const result = await processSubmission(db, 's1', merged)
    expect(result).toMatchObject({ status: 'already_tracked', companyId: 'c1' })
    expect(evaluate).not.toHaveBeenCalled()
    expect(addCandidates).not.toHaveBeenCalled()
    expect(row(tables)).toMatchObject({ status: 'already_tracked', company_id: 'c1' })
  })

  it('links a paused company as already tracked too', async () => {
    const { db } = fakeDb({
      employer_submissions: [submission('https://acme.com', 'acme.com')],
      companies: [{ id: 'c1', domain: 'acme.com', status: 'paused', evaluated_at: null, review_reason: null, careers_url: null, discovery_hint: null }],
    })
    const { merged, evaluate } = deps()
    expect(await processSubmission(db, 's1', merged)).toMatchObject({ status: 'already_tracked' })
    expect(evaluate).not.toHaveBeenCalled()
  })

  it('recognises an ATS board we already scrape, whatever domain the company has', async () => {
    const { db, tables } = fakeDb({
      employer_submissions: [submission('https://boards.greenhouse.io/Acme', 'acme.greenhouse.invalid')],
      companies: [{ id: 'c9', domain: 'acme-corp.io', status: 'active', evaluated_at: null, review_reason: null, careers_url: null, discovery_hint: null }],
      company_sources: [
        { company_id: 'c9', method: 'greenhouse', ats_slug: 'acme', config: {} },
        { company_id: 'cx', method: 'greenhouse', ats_slug: 'acme-two', config: {} },
        { company_id: 'cy', method: 'lever', ats_slug: 'acme', config: {} },
      ],
    })
    const assess = vi.fn()
    const { merged, evaluate } = deps({ assess: assess as unknown as SubmissionDeps['assess'] })
    const result = await processSubmission(db, 's1', merged)
    expect(result).toMatchObject({ status: 'already_tracked', companyId: 'c9' })
    expect(assess).not.toHaveBeenCalled()
    expect(evaluate).not.toHaveBeenCalled()
    expect(row(tables).company_id).toBe('c9')
  })

  it('matches Workday boards by tenant host, not just slug', async () => {
    const url = 'https://acme.wd5.myworkdayjobs.com/en-US/External'
    const target = normalizeSubmission(url)
    if (!target.ok || !target.hint) throw new Error('no hint')
    const { db } = fakeDb({
      employer_submissions: [submission(url, target.domain)],
      companies: [{ id: 'c5', domain: 'acme.com', status: 'active', evaluated_at: null, review_reason: null, careers_url: null, discovery_hint: null }],
      company_sources: [
        { company_id: 'c5', method: 'workday', ats_slug: target.hint.atsSlug, config: target.hint.config },
        { company_id: 'c6', method: 'workday', ats_slug: target.hint.atsSlug, config: { ...target.hint.config, host: 'other.wd1.myworkdayjobs.com' } },
      ],
    })
    expect(await processSubmission(db, 's1', deps().merged)).toMatchObject({ status: 'already_tracked', companyId: 'c5' })
  })

  it('finds the company behind a new ATS board, adds it with the board as its hint, and evaluates it', async () => {
    const { db, tables } = fakeDb({ employer_submissions: [submission('https://jobs.lever.co/acme-id', 'acme-id.lever.invalid')] })
    const assess = vi.fn(async (recipe: Recipe) => ({ kind: 'ok' as const, name: 'Acme Indonesia', domain: 'acme.co.id', how: 'ashby', jobs: 7, q: {} as never, industry: null, recipe }))
    const { merged, addCandidates, evaluate } = deps({ assess: assess as unknown as SubmissionDeps['assess'] }, tables as { companies: Row[] })
    const result = await processSubmission(db, 's1', merged)
    expect(assess).toHaveBeenCalledWith(expect.objectContaining({ method: 'lever', atsSlug: 'acme-id' }))
    expect(addCandidates).toHaveBeenCalledWith(db, [expect.objectContaining({ domain: 'acme.co.id', name: 'Acme Indonesia', hint: expect.objectContaining({ method: 'lever', atsSlug: 'acme-id' }), from: 'user_submission', careersUrl: null })])
    expect(evaluate).toHaveBeenCalledWith(db, 'c-acme.co.id', expect.objectContaining({ allowBrowser: true }))
    expect(result).toMatchObject({ status: 'added', companyId: 'c-acme.co.id' })
  })

  it('explains a board whose company cannot be found, and one that cannot be reached', async () => {
    const cases: [string, { kind: 'rejected' | 'transient'; reason: string }, string, RegExp][] = [
      ['https://jobs.lever.co/acme', { kind: 'rejected', reason: 'Could not find the company website for this board' }, 'rejected', /company website/],
      ['https://jobs.lever.co/acme', { kind: 'rejected', reason: 'Board not found (http_4xx)' }, 'no_jobs_found', /job board/],
      ['https://jobs.lever.co/acme', { kind: 'transient', reason: 'timeout' }, 'failed', /try again/i],
    ]
    for (const [url, assessment, status, detail] of cases) {
      const { db, tables } = fakeDb({ employer_submissions: [submission(url, 'acme.lever.invalid')] })
      const { merged, evaluate } = deps({ assess: (async () => assessment) as unknown as SubmissionDeps['assess'] })
      await processSubmission(db, 's1', merged)
      expect(row(tables).status).toBe(status)
      expect(String(row(tables).detail)).toMatch(detail)
      expect(evaluate).not.toHaveBeenCalled()
    }
  })

  it('re-evaluates a rejected company a person vouches for, saving their careers URL', async () => {
    const { db, tables } = fakeDb({
      employer_submissions: [submission('https://acme.id/karir', 'acme.id')],
      companies: [{ id: 'c1', domain: 'acme.id', status: 'rejected', evaluated_at: '2020-01-01T00:00:00Z', review_reason: 'No job source found on the site', careers_url: null, discovery_hint: null }],
    })
    const { merged, evaluate, addCandidates } = deps()
    const result = await processSubmission(db, 's1', merged)
    expect(addCandidates).not.toHaveBeenCalled()
    expect(evaluate).toHaveBeenCalledOnce()
    expect(tables.companies[0]).toMatchObject({ status: 'candidate', careers_url: 'https://acme.id/karir' })
    expect(result).toMatchObject({ status: 'added', companyId: 'c1' })
  })

  it('reuses a very recent evaluation instead of repeating the heavy work', async () => {
    const { db, tables } = fakeDb({
      employer_submissions: [submission('https://acme.id', 'acme.id')],
      companies: [{ id: 'c1', domain: 'acme.id', status: 'rejected', evaluated_at: new Date().toISOString(), review_reason: 'No job source found on the site', careers_url: null, discovery_hint: null }],
    })
    const { merged, evaluate } = deps()
    await processSubmission(db, 's1', merged)
    expect(evaluate).not.toHaveBeenCalled()
    expect(row(tables)).toMatchObject({ status: 'no_jobs_found', company_id: 'c1' })
  })

  it('records "no jobs found" with a plain sentence when the site has nothing readable', async () => {
    const { db, tables } = fakeDb({ employer_submissions: [submission('https://acme.id', 'acme.id')] })
    const { merged } = deps({ evaluate: (async () => ({ status: 'rejected', reason: 'No job source found on the site' })) as unknown as SubmissionDeps['evaluate'] }, tables as { companies: Row[] })
    const result = await processSubmission(db, 's1', merged)
    expect(result).toMatchObject({ status: 'no_jobs_found', jobsFound: null })
    expect(row(tables).detail).toBe('We couldn’t find a jobs page on that site.')
  })

  it('never throws for a site problem: an evaluation that blows up ends as "failed"', async () => {
    const { db, tables } = fakeDb({ employer_submissions: [submission('https://acme.id', 'acme.id')] })
    const spy = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const { merged } = deps({ evaluate: (async () => Promise.reject(new Error('socket hang up'))) as unknown as SubmissionDeps['evaluate'] }, tables as { companies: Row[] })
    const result = await processSubmission(db, 's1', merged)
    spy.mockRestore()
    expect(result).toMatchObject({ status: 'failed' })
    expect(row(tables).status).toBe('failed')
    expect(String(row(tables).detail)).not.toMatch(/socket hang up/)
  })

  it('re-validates the stored URL and refuses a hostile row without fetching anything', async () => {
    const { db, tables } = fakeDb({ employer_submissions: [submission('http://169.254.169.254/latest/meta-data/', 'evil.com')] })
    const { merged, evaluate, addCandidates } = deps()
    const result = await processSubmission(db, 's1', merged)
    expect(result).toMatchObject({ status: 'rejected', companyId: null })
    expect(evaluate).not.toHaveBeenCalled()
    expect(addCandidates).not.toHaveBeenCalled()
    expect(row(tables).status).toBe('rejected')
  })

  it('only works on pending rows, so a repeated delivery does nothing', async () => {
    for (const status of ['checking', 'added', 'failed']) {
      const { db, tables } = fakeDb({ employer_submissions: [submission('https://acme.id', 'acme.id', { status })] })
      const { merged, evaluate } = deps()
      expect(await processSubmission(db, 's1', merged)).toMatchObject({ skipped: true })
      expect(evaluate).not.toHaveBeenCalled()
      expect(row(tables).status).toBe(status)
    }
    const { db } = fakeDb({})
    expect(await processSubmission(db, 'missing', deps().merged)).toMatchObject({ skipped: true })
  })

  it('claims the row once when delivered twice at the same time', async () => {
    const { db, tables } = fakeDb({ employer_submissions: [submission('https://acme.id', 'acme.id')] })
    const { merged, evaluate } = deps({}, tables as { companies: Row[] })
    const [a, b] = await Promise.all([processSubmission(db, 's1', merged), processSubmission(db, 's1', merged)])
    expect([a, b].filter((r) => !('skipped' in r && r.skipped))).toHaveLength(1)
    expect(evaluate).toHaveBeenCalledTimes(1)
  })
})
