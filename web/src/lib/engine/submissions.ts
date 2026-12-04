import { runExtractor } from './extract'
import { HOSTING_DOMAINS, NOISE_DOMAINS } from './extract/html'
import { findAtsFingerprints, recipeFromFingerprint } from './ats/fingerprint'
import { blockedHostReason, withPublicOnly } from './ssrf'
import { addCandidates, evaluateCandidate, type Evaluation } from './discover'
import { assessBoard, placeholderDomain, type Assessment } from './discovery/boards'
import { boardKey } from './discovery/sources'
import { rootDomain } from './text'
import type { Recipe } from './types'
import { validateJobs } from './validate'
import { aiConfigured } from '@/lib/ai/models'
import type { SubmissionStatus } from '@/lib/candidate/employer-submissions'
import type { Update } from '@/lib/db/types'
import type { ServiceClient } from '@/lib/supabase/service'

// ---------------------------------------------------------------------------
// Normalising what a person pastes
// ---------------------------------------------------------------------------

export const MAX_SUBMISSION_INPUT = 2048
export const MAX_COMPANY_NAME = 80

export type SubmissionRejection = 'empty' | 'too_long' | 'invalid' | 'not_employer' | 'job_board' | 'social' | 'search' | 'address'

export type NormalizedSubmission =
  | {
      ok: true
      /** Always http(s), no credentials, no port, no fragment. The careers page, the homepage or the ATS board. */
      url: string
      /** The dedupe key: the site's registrable domain, or a `<slug>.<ats>.invalid` placeholder for a bare ATS board. */
      domain: string
      /** The board a pasted ATS link points at. Its company is only known once the board has been read. */
      hint?: Recipe
    }
  | { ok: false; reason: SubmissionRejection; message: string }

const fail = (reason: SubmissionRejection, message: string): NormalizedSubmission => ({ ok: false, reason, message })

/** First label of the registrable domain, any country suffix: `linkedin.com`, `linkedin.cn`, `www.linkedin.com` all count. */
const labelOf = (domain: string) => domain.split('.')[0]

/** Social networks, link hubs and chat apps: someone's profile, never an employer's careers page. */
const SOCIAL_LABELS = new Set([
  'linkedin', 'facebook', 'instagram', 'twitter', 'tiktok', 'youtube', 'youtu', 'pinterest', 'snapchat', 'reddit', 'quora', 'discord',
  'telegram', 'whatsapp', 'weibo', 'wechat', 'vk', 'medium', 'substack', 'github', 'gitlab', 'linktr', 'linktree', 'lnkd', 'tinyurl', 'threads',
])
const SOCIAL_DOMAINS = new Set(['fb.com', 'fb.me', 'x.com', 't.me', 'wa.me', 't.co', 'bit.ly', 'ow.ly', 'goo.gl', 'lnkd.in', 'linktr.ee', 'bio.link', 'beacons.ai', 'about.me', 'ok.ru'])

const SEARCH_LABELS = new Set(['google', 'bing', 'duckduckgo', 'yahoo', 'baidu', 'yandex', 'naver', 'ecosia', 'startpage', 'qwant', 'sogou', 'seznam', 'aol', 'perplexity'])
const SEARCH_DOMAINS = new Set(['ask.com', 'so.com', 'search.brave.com'])

/** Sites that list other employers' jobs. A company's own page is what we track. */
const JOB_BOARD_LABELS = new Set([
  'indeed', 'glassdoor', 'naukri', 'naukrigulf', 'jobstreet', 'jobsdb', 'seek', 'wanted', 'wantedly', 'monster', 'ziprecruiter', 'foundit',
  'timesjobs', 'jobberman', 'myjobmag', 'totaljobs', 'cwjobs', 'stepstone', 'xing', 'kununu', 'jooble', 'adzuna', 'careerbuilder', 'simplyhired',
  'remoteok', 'weworkremotely', 'wellfound', 'angellist', 'kalibrr', 'glints', 'bdjobs', 'ejobs', 'pracuj', 'infojobs', 'computrabajo',
  'workopolis', 'careerjet', 'jobrapido', 'learn4good', 'ambitionbox', 'jobsora', 'whatjobs', 'jobisjob', 'jora', 'rikunabi', 'mynavi', 'zhaopin',
  '51job', 'lagou', 'zhipin', 'freshersworld', 'internshala', 'gaijinpot', 'jobindex', 'jobteaser', 'hellowork', 'welcometothejungle',
  'workatastartup', 'olx', 'catho', 'vagas', 'jobsite', 'jobs-ch', 'jobup', 'jobscout24', 'pole-emploi', 'francetravail', 'arbeitsagentur', 'apna',
])
const JOB_BOARD_DOMAINS = new Set([
  'talent.com', 'dice.com', 'hired.com', 'levels.fyi', 'otta.com', 'builtin.com', 'reed.co.uk', 'bayt.com', 'shine.com', 'hh.ru', 'hh.kz', 'hh.uz',
  'rozee.pk', 'jobinja.ir', 'finn.no', 'nav.no', '104.com.tw', '1111.com.tw', 'yes123.com.tw', 'cv-library.co.uk', 'irishjobs.ie', 'jobs.ie',
  'ycombinator.com', 'crunchbase.com', 'comparably.com', 'payscale.com', 'trovit.com', 'jobware.de', 'meinestadt.de', 'joblift.com', 'apec.fr',
  'regionsjob.com', 'keljob.com', 'jobbank.gc.ca', 'jobsearch.com', 'monsterindia.com', 'doda.jp', 'angel.co',
])

const inSet = (domain: string, labels: Set<string>, domains: Set<string>) => labels.has(labelOf(domain)) || domains.has(domain)

const SCHEME = /^([a-z][a-z0-9+.-]*):/i
/** URL schemes worth naming in the error; any other scheme is rejected the same way. */
const NON_WEB_SCHEMES = /^(javascript|data|file|ftp|ftps|mailto|tel|sms|vbscript|blob|about|chrome|view-source|gopher|ws|wss|ssh|sftp|smb|ldap|dict|jar|intent)$/i
const CONTROL_OR_SPACE = /[\u0000-\u0020\u007f-\u009f\u200b-\u200f\u2028\u2029\u202a-\u202e\u2060\ufeff]/

/** Query keys that only say where a click came from. */
const TRACKING = /^(utm_|fbclid$|gclid$|msclkid$|mc_|igshid$|ref$|source$)/i

/**
 * Turns whatever a person pasted (a careers URL, a homepage, `www.acme.com/careers`, a bare domain, an ATS board link) into
 * the URL we will check and the domain we dedupe on. Pure and offline. It refuses anything that is not a public employer
 * site: social networks, search engines, job boards, IP addresses, internal hosts, odd ports, credentials and non-web schemes.
 */
export function normalizeSubmission(input: unknown): NormalizedSubmission {
  if (typeof input !== 'string') return fail('empty', 'Paste the link to the company’s careers page.')
  const raw = input.trim()
  if (!raw) return fail('empty', 'Paste the link to the company’s careers page.')
  if (raw.length > MAX_SUBMISSION_INPUT) return fail('too_long', 'That link is too long. Paste just the address of the careers page.')
  if (CONTROL_OR_SPACE.test(raw)) return fail('invalid', 'Paste one link, with no spaces. For example acme.com/careers')
  if (/^[^/@:?#]+@[^/@:?#]+$/.test(raw)) return fail('invalid', 'That looks like an email address. Paste the company’s website instead.')

  let candidate = raw
  if (candidate.startsWith('//')) candidate = `https:${candidate}`
  const scheme = SCHEME.exec(candidate)?.[1]
  if (candidate.includes('://') || (scheme && NON_WEB_SCHEMES.test(scheme))) {
    if (!/^https?:\/\//i.test(candidate)) return fail('invalid', 'Only web links (http or https) work here.')
  } else {
    candidate = `https://${candidate}`
  }

  let u: URL
  try {
    u = new URL(candidate)
  } catch {
    return fail('invalid', 'That doesn’t look like a web address. Try something like acme.com/careers')
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return fail('invalid', 'Only web links (http or https) work here.')
  if (u.username || u.password) return fail('invalid', 'Remove the username or password from that link.')
  if (u.port) return fail('invalid', 'Use the company’s public address, without a port number.')

  const host = u.hostname.toLowerCase().replace(/\.$/, '')
  const blocked = blockedHostReason(host)
  if (blocked) {
    const isAddress = /^[\d.]+$/.test(host) || host.includes(':') || blocked.includes('address')
    return fail('address', isAddress ? 'Paste the company’s website name, not a numeric address.' : 'That address isn’t a public website we can read.')
  }
  const labels = host.split('.')
  const tld = labels[labels.length - 1]
  if (host.length > 253 || labels.some((l) => !l || l.length > 63 || !/^[a-z0-9-]+$/.test(l) || l.startsWith('-') || l.endsWith('-')) || !/^([a-z]{2,}|xn--[a-z0-9-]+)$/.test(tld)) {
    return fail('invalid', 'That doesn’t look like a web address. Try something like acme.com/careers')
  }

  for (const key of [...u.searchParams.keys()]) if (TRACKING.test(key)) u.searchParams.delete(key)
  u.hash = ''
  const cleanPath = u.pathname === '/' ? '' : u.pathname
  const search = u.search

  // An ATS board link names the board, not the company's own site: the board is what we scrape.
  // Only the part before the query counts (a company page that merely links to a board is not a board), except the
  // embed form where the board is named in the query.
  const atsTarget = `${u.protocol}//${host}${u.pathname}${u.pathname.startsWith('/embed') ? search : ''}`
  // The board URL has to be the start of the address and end at a path or query boundary: `x.recruitee.com.evil.com` is not a board.
  const [fp] = findAtsFingerprints(atsTarget).filter((f) => {
    const target = atsTarget.toLowerCase()
    const board = f.url.toLowerCase()
    return target.startsWith(board) && (target.length === board.length || '/?'.includes(target[board.length]))
  })
  if (fp) {
    const hint = recipeFromFingerprint(fp)
    return { ok: true, url: fp.url.startsWith('http') ? fp.url : `https://${fp.url}`, domain: placeholderDomain(hint), hint }
  }

  const domain = rootDomain(host)
  if (!domain || !domain.includes('.')) return fail('invalid', 'That doesn’t look like a web address. Try something like acme.com/careers')
  if (inSet(domain, SOCIAL_LABELS, SOCIAL_DOMAINS)) return fail('social', 'That’s a social media page. Paste the company’s own website or careers page.')
  if (inSet(domain, SEARCH_LABELS, SEARCH_DOMAINS) || SEARCH_DOMAINS.has(host)) return fail('search', 'That’s a search page. Paste the company’s own website or careers page.')
  if (inSet(domain, JOB_BOARD_LABELS, JOB_BOARD_DOMAINS)) return fail('job_board', 'That’s a job site that lists many employers. Paste the company’s own careers page instead.')
  if (NOISE_DOMAINS.test(domain) || HOSTING_DOMAINS.test(domain)) {
    return fail('not_employer', 'We can’t track that kind of site directly. Paste the company’s own careers page instead.')
  }

  return { ok: true, url: `${u.protocol}//${host}${cleanPath}${search}`, domain }
}

/** The part of a domain after the last dot, for analytics. Board placeholders report `ats`. Never the full domain. */
export function domainTld(domain: string): string {
  if (domain.endsWith('.invalid')) return 'ats'
  const tld = domain.split('.').pop() ?? ''
  return /^[a-z0-9-]{2,24}$/i.test(tld) ? tld.toLowerCase() : 'other'
}

/** A short label a person typed, safe to store and show back to them. */
export function cleanCompanyName(input: unknown): string | null {
  if (typeof input !== 'string') return null
    const name = input.replace(/[\u0000-\u001f\u007f-\u009f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, MAX_COMPANY_NAME)
  return name.length >= 2 ? name : null
}

// ---------------------------------------------------------------------------
// Checking a submission
// ---------------------------------------------------------------------------

export interface SubmissionOutcome {
  status: SubmissionStatus
  /** Plain language, shown to the person who submitted it. */
  detail: string
  companyId: string | null
  jobsFound: number | null
}

export type SubmissionResult =
  | (SubmissionOutcome & { skipped?: undefined; candidateId: string | null; userId: string; domain: string })
  | { skipped: true; reason: string }

/** Work that touches the network or other engine modules; swappable so tests don't. */
export interface SubmissionDeps {
  evaluate: typeof evaluateCandidate
  assess: (recipe: Recipe) => Promise<Assessment>
  addCandidates: typeof addCandidates
  /** Open roles at a company that has just been activated, or null when it can't be told cheaply. */
  countJobs: (db: ServiceClient, companyId: string, evaluation: Evaluation) => Promise<number | null>
  ai: () => boolean
}

const RECENT_EVALUATION_MS = 6 * 3600_000
const COUNT_TIMEOUT_MS = 90_000

/** Open roles from the company's stored recipe, falling back to the number in the approval note. Null when neither works. */
async function countOpenRoles(db: ServiceClient, companyId: string, evaluation: Evaluation): Promise<number | null> {
  try {
    const { data } = await db.from('company_sources').select('method, ats_slug, url, config').eq('company_id', companyId).maybeSingle()
    if (data) {
      const recipe: Recipe = { method: data.method as Recipe['method'], atsSlug: data.ats_slug, url: data.url, config: (data.config ?? {}) as Record<string, unknown> }
      let timer: NodeJS.Timeout | undefined
      const timeout = new Promise<null>((resolve) => {
        timer = setTimeout(() => resolve(null), COUNT_TIMEOUT_MS)
      })
      try {
        const result = await Promise.race([runExtractor(recipe), timeout])
        if (result) return validateJobs(result.jobs).valid.length
      } finally {
        if (timer) clearTimeout(timer)
      }
    }
  } catch {
    // Fall through to the approval note.
  }
  const noted = /(\d+) roles with a known location/.exec(evaluation.reason)
  return noted ? Number(noted[1]) : null
}

const defaultDeps = (): SubmissionDeps => ({ evaluate: evaluateCandidate, assess: assessBoard, addCandidates, countJobs: countOpenRoles, ai: aiConfigured })

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`

/**
 * What an evaluation means for the person who submitted the company. Plain language, no internal jargon.
 * `jobs` is the number of open roles when known.
 */
export function outcomeFromEvaluation(evaluation: Evaluation, jobs: number | null): Pick<SubmissionOutcome, 'status' | 'detail' | 'jobsFound'> {
  const reason = evaluation.reason
  if (evaluation.status === 'active') {
    return { status: 'added', jobsFound: jobs, detail: jobs ? `Now tracking ${plural(jobs, 'open role')}.` : 'Now tracking this company.' }
  }
  if (evaluation.status === 'rejected') {
    if (/^Site unreachable/i.test(reason)) return { status: 'failed', jobsFound: null, detail: 'We couldn’t open that website. Check the address and try again.' }
    const located = /^None of the (\d+) roles/i.exec(reason)
    if (located) return { status: 'rejected', jobsFound: Number(located[1]), detail: `We found ${plural(Number(located[1]), 'role')}, but they don’t say where the job is, so we can’t match them yet.` }
    if (/recruitment|staffing/i.test(reason)) return { status: 'rejected', jobsFound: null, detail: 'That looks like a recruitment agency. We only track employers’ own openings.' }
    return { status: 'no_jobs_found', jobsFound: null, detail: 'We couldn’t find a jobs page on that site.' }
  }
  // Left as a candidate: something worth a human look, or simply no openings today.
  if (/no open roles/i.test(reason)) return { status: 'no_jobs_found', jobsFound: 0, detail: 'We found their jobs page, but there are no open roles right now. We’ll keep it in mind.' }
  if (/recruitment|staffing/i.test(reason)) return { status: 'rejected', jobsFound: null, detail: 'That looks like a recruitment agency. We only track employers’ own openings.' }
  return { status: 'no_jobs_found', jobsFound: null, detail: 'We found their careers page but couldn’t read the jobs on it yet. Our team will take a look.' }
}

/** Plain-language outcome for a board that couldn't be assessed. */
function outcomeFromAssessment(a: Exclude<Assessment, { kind: 'ok' }>): Pick<SubmissionOutcome, 'status' | 'detail' | 'jobsFound'> {
  if (a.kind === 'transient') return { status: 'failed', jobsFound: null, detail: 'We couldn’t reach that job board right now. Try again in a while.' }
  if (/could not find the company website/i.test(a.reason)) {
    return { status: 'rejected', jobsFound: null, detail: 'We found the job board but couldn’t tell which company website it belongs to. Paste the company’s own careers page instead.' }
  }
  if (/usable location/i.test(a.reason)) return { status: 'rejected', jobsFound: null, detail: 'We found roles on that board, but they don’t say where the job is, so we can’t match them yet.' }
  if (/recruitment|staffing/i.test(a.reason)) return { status: 'rejected', jobsFound: null, detail: 'That looks like a recruitment agency. We only track employers’ own openings.' }
  return { status: 'no_jobs_found', jobsFound: null, detail: 'We couldn’t find a job board at that address.' }
}

type CompanyRow = { id: string; status: string; domain: string; evaluated_at: string | null; review_reason: string | null; careers_url: string | null; discovery_hint: unknown }
const COMPANY_COLUMNS = 'id, status, domain, evaluated_at, review_reason, careers_url, discovery_hint'

const escapeLike = (s: string) => s.replace(/[\\%_]/g, (c) => `\\${c}`)

/** The company that already has a source for this ATS board, if any. Compared with `boardKey`, as discovery does. */
async function companyForBoard(db: ServiceClient, hint: Recipe): Promise<CompanyRow | null> {
  const wanted = boardKey(hint)
  const isTenantBoard = hint.method === 'workday' || hint.method === 'oracle'
  let q = db.from('company_sources').select('company_id, method, ats_slug, config').eq('method', hint.method)
  const host = (hint.config as { host?: unknown } | undefined)?.host
  q = isTenantBoard && typeof host === 'string' ? q.eq('config->>host', host) : q.ilike('ats_slug', escapeLike(hint.atsSlug ?? ''))
  const { data: sources, error } = await q.limit(50)
  if (error) throw error
  const matches = (sources ?? []).filter((s) => {
    try {
      return boardKey({ method: s.method as Recipe['method'], atsSlug: s.ats_slug, config: (s.config ?? {}) as Record<string, unknown> }) === wanted
    } catch {
      return false
    }
  })
  if (!matches.length) return null
  const { data: companies, error: companyError } = await db.from('companies').select(COMPANY_COLUMNS).in('id', matches.map((m) => m.company_id))
  if (companyError) throw companyError
  // If a board is somehow attached to more than one company, the one already live wins.
  return (companies ?? []).sort((a, b) => Number(b.status === 'active') - Number(a.status === 'active'))[0] ?? null
}

async function companyForDomain(db: ServiceClient, domain: string): Promise<CompanyRow | null> {
  const { data, error } = await db.from('companies').select(COMPANY_COLUMNS).eq('domain', domain).maybeSingle()
  if (error) throw error
  return data
}

const finishedAt = () => new Date().toISOString()

/**
 * Checks one submitted employer and records the outcome on its row. Companies we already track are linked; new ones
 * are added as candidates and evaluated straight away with the heavy options (browser, model, AI-guided agent), because
 * a person told us this one matters. Everything runs under strict network checks (`withPublicOnly`).
 *
 * Never throws: a bad site ends as a plain-language status, and an unexpected error ends as `failed`.
 * Only claims rows that are `pending`, so a repeated delivery of the same task does nothing.
 */
export async function processSubmission(db: ServiceClient, submissionId: string, overrides: Partial<SubmissionDeps> = {}): Promise<SubmissionResult> {
  const deps = { ...defaultDeps(), ...overrides }
  const { data: row, error } = await db.from('employer_submissions').select('*').eq('id', submissionId).maybeSingle()
  if (error) return { skipped: true, reason: `could not read submission: ${error.message}` }
  if (!row) return { skipped: true, reason: 'submission not found' }
  if (row.status !== 'pending') return { skipped: true, reason: `already ${row.status}` }
  const { data: claimed } = await db.from('employer_submissions').update({ status: 'checking' }).eq('id', submissionId).eq('status', 'pending').select('id').maybeSingle()
  if (!claimed) return { skipped: true, reason: 'claimed by another worker' }

  const finish = async (outcome: SubmissionOutcome): Promise<SubmissionResult> => {
    const { error: updateError } = await db
      .from('employer_submissions')
      .update({ status: outcome.status, detail: outcome.detail.slice(0, 500), jobs_found: outcome.jobsFound, company_id: outcome.companyId, checked_at: finishedAt() })
      .eq('id', submissionId)
    if (updateError) console.error('employer submission: could not record outcome', { submissionId, error: updateError.message })
    return { ...outcome, candidateId: row.candidate_id, userId: row.user_id, domain: row.domain }
  }

  try {
    return await withPublicOnly(async () => {
      // The row is re-validated: what is stored may not have come through the form.
      const target = normalizeSubmission(row.submitted_url)
      if (!target.ok) return finish({ status: 'rejected', detail: target.message, companyId: null, jobsFound: null })

      // Already tracked by board? Compared with the same key discovery uses, so an ATS link never duplicates a company.
      let company = target.hint ? await companyForBoard(db, target.hint) : null
      let domain = target.domain
      let name: string | undefined

      if (!company && target.hint) {
        const assessment = await deps.assess(target.hint)
        if (assessment.kind !== 'ok') return finish({ ...outcomeFromAssessment(assessment), companyId: null })
        domain = assessment.domain
        name = assessment.name
      }
      company ??= await companyForDomain(db, domain)

      if (company && (company.status === 'active' || company.status === 'paused')) {
        return finish({ status: 'already_tracked', detail: 'We already track this company.', companyId: company.id, jobsFound: null })
      }

      const pathIsCareersPage = new URL(target.url).pathname.replace(/\/+$/, '') !== '' && !target.hint
      if (company) {
        // A company we found earlier and couldn't read (or turned down). A person vouching for it earns a fresh look,
        // unless someone looked in the last few hours (many people can submit the same site).
        const evaluatedAt = company.evaluated_at ? Date.parse(company.evaluated_at) : NaN
        if (Number.isFinite(evaluatedAt) && Date.now() - evaluatedAt < RECENT_EVALUATION_MS && company.review_reason) {
          const recent: Evaluation = { status: company.status === 'rejected' ? 'rejected' : 'candidate', reason: company.review_reason }
          return finish({ ...outcomeFromEvaluation(recent, null), companyId: company.id })
        }
        const patch: Update<'companies'> = {}
        if (pathIsCareersPage && !company.careers_url) patch.careers_url = target.url
        if (target.hint && !company.discovery_hint) patch.discovery_hint = target.hint as never
        if (company.status === 'rejected') patch.status = 'candidate'
        if (Object.keys(patch).length) await db.from('companies').update(patch).eq('id', company.id)
      } else {
        await deps.addCandidates(db, [
          { domain, name, website: `https://${domain}`, careersUrl: pathIsCareersPage ? target.url : null, hint: target.hint ?? null, region: 'unknown', from: 'user_submission' },
        ])
        company = await companyForDomain(db, domain)
        if (!company) return finish({ status: 'failed', detail: 'We couldn’t save that company. Try again in a while.', companyId: null, jobsFound: null })
      }

      const companyId = company.id
      await db.from('employer_submissions').update({ company_id: companyId }).eq('id', submissionId)
      // The background evaluation queue must not pick this one up while we work on it (best effort: the column is new).
      await db.from('companies').update({ evaluation_claimed_at: finishedAt() }).eq('id', companyId)

      const ai = deps.ai()
      const evaluation = await deps.evaluate(db, companyId, { allowBrowser: true, allowLlm: ai, allowAgent: ai })
      const jobs = evaluation.status === 'active' ? await deps.countJobs(db, companyId, evaluation) : null
      return finish({ ...outcomeFromEvaluation(evaluation, jobs), companyId })
    })
  } catch (err) {
    console.error('employer submission failed', { submissionId, error: err instanceof Error ? err.message : String(err) })
    return finish({ status: 'failed', detail: 'Something went wrong on our side. Try again in a while.', companyId: null, jobsFound: null })
  }
}

