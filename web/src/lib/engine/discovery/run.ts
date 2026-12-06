/**
 * The discovery pipeline as plain functions, shared by the Trigger tasks and the local CLI
 * (`npm run discover`). Every stage isolates failures per item: one dead site, one bad row or one
 * hung request is recorded and skipped, never allowed to stop the run or poison the queue.
 */
import { AiUnavailableError } from '@/lib/ai/telemetry'
import { chunk, selectAll } from '@/lib/db/paginate'
import type { ServiceClient } from '@/lib/supabase/service'
import { addCandidates, evaluateCandidate, knownBoardKeys, markListed, scanOutboundLinks, type CandidateInput } from '../discover'
import { loadDemand } from '../demand'
import { mapLimit } from '../http'
import { loadCursor, saveCursor } from './cursors'
import { demandBoost, demandedCountries, type MarketDemand } from './country'
import { candidatePriority, dedupeByLabel, domainLabel } from './links'
import { industryBoost, type IndustryCounts } from '../industry'
import { regionBoost, type RegionCounts } from '../location'
import { applySeedBoards } from './seed-boards'
import { nextJobPostingBatch } from './jobposting-hosts'
import { fetchA16z, fetchHnHiring, fetchIndustrySeeds, fetchRemoteInTech, fetchSec, fetchSimplify, fetchWikidata, resolveDomain, type CandidateSource, type SourceCandidate } from './sources'

export type Log = (message: string) => void
const noop: Log = () => undefined

/** A hung site must not hold a worker forever; per-request timeouts alone don't bound a whole evaluation. */
const EVALUATE_TIMEOUT_MS = 3 * 60_000
const RESCAN_AFTER_DAYS = 60

/** True once a run should stop starting new companies, so in-flight work can finish inside the task limit. */
export function pastEvaluationBudget(started: number, maxMs: number | undefined, now = Date.now()): boolean {
  return maxMs != null && now - started >= maxMs
}

/** Database errors are plain objects, which String() turns into "[object Object]". */
function describeError(err: unknown): string {
  if (err instanceof Error) return err.message
  if (err && typeof err === 'object') {
    const e = err as { message?: unknown; code?: unknown }
    if (typeof e.message === 'string') return e.code ? `${e.message} (${String(e.code)})` : e.message
    try {
      return JSON.stringify(err)
    } catch {
      return 'unknown error'
    }
  }
  return String(err)
}

const normalizeName = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '')

async function withTimeout<T>(promise: Promise<T>, ms: number, what: string): Promise<T> {
  let timer: NodeJS.Timeout | undefined
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${what} exceeded ${Math.round(ms / 1000)}s`)), ms)
  })
  try {
    return await Promise.race([promise, timeout])
  } finally {
    clearTimeout(timer)
  }
}

async function knownDomains(db: ServiceClient): Promise<string[]> {
  const rows = await selectAll<{ domain: string }>((from, to) => db.from('companies').select('domain').order('id').range(from, to))
  return rows.map((r) => r.domain)
}

async function knownCompanyNames(db: ServiceClient): Promise<Set<string>> {
  const rows = await selectAll<{ name: string }>((from, to) => db.from('companies').select('name').order('id').range(from, to))
  return new Set(rows.map((r) => normalizeName(r.name)))
}

// ---------------------------------------------------------------------------
// Stage 1a: companies from external sources
// ---------------------------------------------------------------------------

/**
 * Fills in domains for candidates that only arrived with an ATS board (Simplify, some HN posts).
 * Companies we already track by name are skipped, and the rest are shuffled so a capped run
 * doesn't keep re-checking the same names while the rest never get a turn.
 */
async function withDomains(candidates: SourceCandidate[], knownNames: ReadonlySet<string>, budget: number): Promise<CandidateInput[]> {
  const needing = candidates
    .filter((c) => !c.domain && !knownNames.has(normalizeName(c.name)))
    .map((c) => ({ c, sort: Math.random() }))
    .sort((a, b) => a.sort - b.sort)
    .slice(0, budget)
    .map((x) => x.c)
  const resolved = new Map<SourceCandidate, string | null>()
  await mapLimit(needing, 8, async (c) => {
    let domain: string | null = null
    for (const name of [c.name, ...(c.aliases ?? [])]) {
      domain = await resolveDomain(name)
      if (domain) break
    }
    resolved.set(c, domain)
  })
  const out: CandidateInput[] = []
  for (const c of candidates) {
    const domain = c.domain ?? resolved.get(c) ?? null
    if (!domain) continue
    out.push({ domain, name: c.name, website: c.website, careersUrl: c.careersUrl, hint: c.hint, region: c.region, industry: c.industry, country: c.country, listed: c.listed, from: c.from })
  }
  return out
}

/** Companies of the SEC's list looked up per run. */
const SEC_WINDOW = 1500

/**
 * The next slice of the SEC's list, which is ordered by market value, so the first runs reach the largest employers
 * and the walk then carries on down the list and starts over at the end. Names no website can be found for would
 * otherwise sit at the top and use up every run's lookups.
 */
async function nextSecWindow(db: ServiceClient): Promise<SourceCandidate[]> {
  const all = await fetchSec()
  const { offset } = await loadCursor<{ offset: number }>(db, 'sec')
  const start = typeof offset === 'number' && offset >= 0 && offset < all.length ? offset : 0
  await saveCursor(db, 'sec', { offset: start + SEC_WINDOW >= all.length ? 0 : start + SEC_WINDOW })
  return all.slice(start, start + SEC_WINDOW)
}

export type SourceReport = Record<string, { found: number; withDomain: number; added: number } | { error: string }>

/**
 * a16z's portfolio, Hacker News, Simplify, Remote In Tech, the curated non-software employers and
 * Wikidata, and the SEC's list of listed US companies. One source failing never loses the others. The last two exist so discovery isn't led
 * by tech-only lists.
 */
export async function runSourceDiscovery(
  db: ServiceClient,
  options: { only?: CandidateSource[]; resolveBudget?: number; log?: Log } = {},
): Promise<SourceReport> {
  const log = options.log ?? noop
  const want = (s: CandidateSource) => !options.only || options.only.includes(s)
  const names = await knownCompanyNames(db)
  const report: SourceReport = {}

  const run = async (name: CandidateSource, load: () => Promise<SourceCandidate[]>, resolveBudget?: number) => {
    if (!want(name)) return
    try {
      const found = await load()
      const rows = await withDomains(found, names, options.resolveBudget ?? resolveBudget ?? 400)
      const added = await addCandidates(db, rows)
      const listed = await markListed(db, rows.filter((r) => r.listed).map((r) => r.domain))
      report[name] = { found: found.length, withDomain: rows.length, added }
      log(`${name}: ${found.length} found, ${rows.length} with a domain, ${added} new candidates${listed ? `, ${listed} marked as listed` : ''}`)
    } catch (err) {
      report[name] = { error: describeError(err).slice(0, 200) }
      log(`${name}: FAILED ${describeError(err).slice(0, 200)}`)
    }
  }

  await run('a16z', () => fetchA16z())
  await run('sec', () => nextSecWindow(db), SEC_WINDOW)
  await run('industry_seeds', async () => fetchIndustrySeeds())
  // Employers that publish schema.org JobPosting data (Web Data Commons): the long tail no company list names.
  // The countries candidates asked for go first; failing to read demand only loses that ordering.
  await run('jobposting', async () => nextJobPostingBatch(db, { demanded: demandedCountries(await loadMarketDemand(db).catch(() => new Map())), log }))
  if (want('industry_seeds')) {
    // Seeded employers whose board is known but who were already tracked, or rejected, before it was.
    try {
      const queued = await applySeedBoards(db)
      if (queued) log(`industry_seeds: ${queued} employers given their known job board and queued for another look`)
    } catch (err) {
      log(`industry_seeds boards: FAILED ${describeError(err).slice(0, 200)}`)
    }
  }
  // Leaves the rest of a 90-minute task for the other sources; what the budget skips is read first on a later day.
  await run('wikidata', () => fetchWikidata(log, { maxMs: 40 * 60_000 }))
  await run('simplify', async () => fetchSimplify(await knownBoardKeys(db)))
  await run('hn_hiring', () => fetchHnHiring())
  await run('remote_in_tech', () => fetchRemoteInTech())
  return report
}

// ---------------------------------------------------------------------------
// Stage 1b: companies from the links of companies we already track
// ---------------------------------------------------------------------------

export async function runLinkScan(db: ServiceClient, options: { limit?: number; concurrency?: number; log?: Log } = {}) {
  const log = options.log ?? noop
  const staleBefore = new Date(Date.now() - RESCAN_AFTER_DAYS * 86_400_000).toISOString()
  const limit = options.limit ?? 120
  const { data: due, error } = await db
    .from('companies')
    .select('id, domain, website, industry')
    .eq('status', 'active')
    // A company known only by its job board has no homepage to read links from.
    .not('domain', 'like', '%.invalid')
    .or(`links_scanned_at.is.null,links_scanned_at.lt.${staleBefore}`)
    .order('links_scanned_at', { ascending: true, nullsFirst: true })
    .limit(limit * 3)
  if (error) throw error
  // A software company's links lead to more software companies; a hospital's lead to hospitals, suppliers
  // and partners. Reserve most of each run for the rest so the mix doesn't drift further towards software.
  const software = (due ?? []).filter((c) => c.industry === 'software_internet')
  const other = (due ?? []).filter((c) => c.industry !== 'software_internet')
  const toScan = [...other.slice(0, Math.ceil(limit * 0.7)), ...software.slice(0, limit)].slice(0, limit)
  if (toScan.length < limit) toScan.push(...other.slice(Math.ceil(limit * 0.7)).slice(0, limit - toScan.length))

  const found = new Map<string, string>()
  let failed = 0
  let done = 0
  await mapLimit(toScan ?? [], options.concurrency ?? 6, async (company) => {
    try {
      for (const domain of await scanOutboundLinks(db, company)) if (!found.has(domain)) found.set(domain, company.id)
    } catch (err) {
      failed += 1
      log(`scan ${company.domain} failed: ${describeError(err).slice(0, 120)}`)
    }
    if (++done % 25 === 0) log(`  scanned ${done}/${toScan?.length ?? 0} · ${found.size} unknown domains so far`)
  })

  // Country variants (randstad.nl, randstad.ca) and names we already track add cost, not companies.
  const labels = new Set((await knownDomains(db)).map(domainLabel))
  const fresh = dedupeByLabel([...found.keys()], labels)
  const added = await addCandidates(db, fresh.map((domain) => ({ domain, via: found.get(domain), from: 'outbound_link' as const })))
  const result = { scanned: toScan?.length ?? 0, failed, newDomains: found.size, afterDedupe: fresh.length, added }
  log(`link scan: ${JSON.stringify(result)}`)
  return result
}

// ---------------------------------------------------------------------------
// Stage 2: evaluate candidates (find the careers pages and job source, decide)
// ---------------------------------------------------------------------------

/** Distinct tracked companies linking to each domain: the more that point at it, the likelier it's a real company in our world. */
async function inboundLinkCounts(db: ServiceClient, domains: string[]): Promise<Map<string, number>> {
  const sets = new Map<string, Set<string>>()
  for (const part of chunk(domains, 200)) {
    const { data, error } = await db.from('company_links').select('to_domain, from_company_id').in('to_domain', part)
    if (error) throw error
    for (const row of data ?? []) {
      if (!sets.has(row.to_domain)) sets.set(row.to_domain, new Set())
      sets.get(row.to_domain)!.add(row.from_company_id)
    }
  }
  return new Map([...sets].map(([domain, from]) => [domain, from.size]))
}

export interface EvaluateReport {
  active: number
  candidate: number
  rejected: number
  failed: number
  /** Queued but not started because the time budget ran out. The next run takes them. */
  unstarted: number
  /** True when `maxMs` stopped us before the queue was empty. */
  stoppedEarly: boolean
  /** Companies this run approved: ready to scrape. */
  activated: string[]
  /** The model could not be used (no credit or over quota). The run stopped and left the rest unevaluated. */
  aiUnavailable?: boolean
}

/** How many active companies each industry has: what discovery steers against. */
export async function activeIndustryCounts(db: ServiceClient): Promise<IndustryCounts> {
  return (await activeCoverage(db)).industry
}

async function activeCoverage(db: ServiceClient): Promise<{ industry: IndustryCounts; region: RegionCounts }> {
  const rows = await selectAll<{ industry: string | null; region: string | null }>((from, to) =>
    db.from('companies').select('industry, region').eq('status', 'active').order('id').range(from, to),
  )
  const industry: IndustryCounts = {}
  const region: RegionCounts = {}
  for (const r of rows) {
    const i = r.industry ?? 'unclassified'
    industry[i] = (industry[i] ?? 0) + 1
    const g = r.region ?? 'unknown'
    region[g] = (region[g] ?? 0) + 1
  }
  return { industry, region }
}

export interface EvaluationFlags {
  allowBrowser?: boolean
  allowLlm?: boolean
  allowAgent?: boolean
}

/**
 * Companies in these regions get the heavier evaluation (browser, model, AI-guided agent). The plain HTTP pass
 * reads the Greenhouse/Lever-style career sites of US and UK companies; many careers sites elsewhere are rendered
 * in the browser, hosted on a regional vendor, or listed without a location, and the plain pass rejects them with
 * "no job source found". Escalating by region keeps the cost where the plain pass is known to miss.
 */
export interface EvaluationEscalation extends EvaluationFlags {
  regions: readonly string[]
  /**
   * Regions in `regions` that only get the heavier evaluation when the company's country is one candidates picked.
   * "unknown" is mostly bulk imports from Wikidata, where most companies are in countries nobody asked for and the
   * agent's cost buys nothing.
   */
  demandOnly?: readonly string[]
}

/** How to evaluate one company: the base flags, or the heavier ones when its region is escalated. */
export function evaluationFlags(
  region: string | null | undefined,
  base: EvaluationFlags,
  escalate?: EvaluationEscalation,
  context: { country?: string | null; demanded?: ReadonlySet<string>; listed?: boolean } = {},
): EvaluationFlags {
  // A company listed on a stock exchange is a large employer, and large employers are the ones with custom careers sites
  // and bot walls that the plain pass can't read. They get the heavier read whatever their region or country.
  if (escalate && context.listed) {
    return {
      allowBrowser: base.allowBrowser || escalate.allowBrowser,
      allowLlm: base.allowLlm || escalate.allowLlm,
      allowAgent: base.allowAgent || escalate.allowAgent,
    }
  }
  if (!escalate || !region || !escalate.regions.includes(region)) return base
  if (escalate.demandOnly?.includes(region) && !(context.country && context.demanded?.has(context.country.toUpperCase()))) return base
  return {
    allowBrowser: base.allowBrowser || escalate.allowBrowser,
    allowLlm: base.allowLlm || escalate.allowLlm,
    allowAgent: base.allowAgent || escalate.allowAgent,
  }
}

/**
 * Who wants each country and how many active employers are based there. Not from `market_health`, which counts every
 * live job and sometimes timed out, and then the job-facts batch read "no demand" and sent nothing. Failing to read
 * it costs only the boost, never the run.
 */
export async function loadMarketDemand(db: ServiceClient): Promise<Map<string, MarketDemand>> {
  const out = new Map<string, MarketDemand>()
  const demand = await loadDemand(db)
  if (!demand) return out
  await mapLimit([...demand], 6, async ([country, wanted]) => {
    const { count, error } = await db.from('companies').select('id', { count: 'exact', head: true }).eq('status', 'active').eq('country', country)
    if (!error) out.set(country, { demand: wanted, companies: count ?? 0 })
  })
  return out
}

/** Larger than any ranking score, so a company an admin pushed is always claimed first. */
const PUSHED_PRIORITY = 1_000_000
/** More than the other ranking signals add up to (a source, links, industry, region, demand), less than an admin's push. */
export const LISTED_PRIORITY = 100

/**
 * Evaluates the best-supported unevaluated candidates first: sources that say "hiring", then
 * most-linked-to, an extra push for industries we have few companies in, and another for Europe
 * and the rest of the world so a US-first insert order doesn't keep those regions at the back of the queue.
 * Companies in a country candidates picked, where we have few employers, go first of all.
 */
export async function evaluateQueue(
  db: ServiceClient,
  options: {
    limit?: number
    pool?: number
    concurrency?: number
    allowBrowser?: boolean
    allowLlm?: boolean
    allowAgent?: boolean
    /** Heavier evaluation for the regions the plain pass misses. See `EvaluationEscalation`. */
    escalate?: EvaluationEscalation
    from?: string
    /**
     * An ad-hoc re-read of a slice of requeued candidates: those whose last verdict (`review_reason`, a SQL LIKE
     * pattern) matches and, optionally, whose region is listed. Like `from`, it sees the whole slice, not the mixed queue.
     */
    only?: { reason?: string; regions?: readonly string[] }
    /** Stop starting new companies after this long, so a run finishes inside its task limit. */
    maxMs?: number
    log?: Log
  } = {},
): Promise<EvaluateReport> {
  const log = options.log ?? noop
  const limit = options.limit ?? 150
  const staleClaim = new Date(Date.now() - 90 * 60_000).toISOString()
  const adHoc = !!(options.from || options.only)
  const base = () => {
    let q = db
      .from('companies')
      .select('id, domain, discovered_from, industry, region, country, listed')
      .eq('status', 'candidate')
      .is('evaluated_at', null)
      .or(`evaluation_claimed_at.is.null,evaluation_claimed_at.lt.${staleClaim}`)
    if (options.from) q = q.eq('discovered_from', options.from)
    if (options.only?.reason) q = q.like('review_reason', options.only.reason)
    if (options.only?.regions?.length) q = q.in('region', [...options.only.regions])
    return q
  }

  let pool: { id: string; domain: string; discovered_from: string; industry: string | null; region: string | null; country?: string | null; listed?: boolean }[]
  const markets = await loadMarketDemand(db)
  const demanded = new Set(markets.keys())
  if (adHoc) {
    // An ad-hoc run of one source should see the whole batch, not the mixed-industry slice used for the scheduled queue.
    const { data, error } = await base().limit(Math.max(limit, options.pool ?? limit))
    if (error) throw error
    pool = data ?? []
  } else {
    // One query can only see so many rows, and a pool taken in insertion order would never reach a late
    // batch of hospital, bank, or non-US candidates. Pull those separately so they always get a look.
    const slice = Math.floor((options.pool ?? 800) / 3)
    const wanted = demandedCountries(markets).slice(0, 40)
    const [geo, targeted, rest, demanded, listed] = await Promise.all([
      base().in('region', ['eu', 'other']).limit(slice),
      base().not('industry', 'is', null).neq('industry', 'software_internet').limit(slice),
      base().or('industry.is.null,industry.eq.software_internet').limit(slice),
      // Countries people picked where we have few employers always get a look, whatever the region or industry.
      wanted.length ? base().in('country', wanted).limit(slice) : Promise.resolve({ data: [], error: null }),
      // Listed companies are the large employers; they always get a look too.
      base().eq('listed', true).limit(slice),
    ])
    if (listed.error) throw listed.error
    if (geo.error) throw geo.error
    if (targeted.error) throw targeted.error
    if (rest.error) throw rest.error
    if (demanded.error) throw demanded.error
    const seen = new Set<string>()
    pool = [...(listed.data ?? []), ...(demanded.data ?? []), ...(geo.data ?? []), ...(targeted.data ?? []), ...(rest.data ?? [])].filter((c) => {
      if (seen.has(c.id)) return false
      seen.add(c.id)
      return true
    })
  }
  // Companies an admin pushed to the front are read before anything the ranking prefers.
  const { data: pushedRows, error: pushedError } = await base().eq('evaluate_first', true).limit(200)
  if (pushedError) throw pushedError
  const pushed = new Set((pushedRows ?? []).map((c) => c.id))
  if (pushed.size) {
    const have = new Set(pool.map((c) => c.id))
    pool = [...(pushedRows ?? []).filter((c) => !have.has(c.id)), ...pool]
  }
  const inbound = await inboundLinkCounts(db, pool.map((c) => c.domain))
  const coverage = await activeCoverage(db)
  const queue = pool
    .map((c) => ({
      ...c,
      priority:
        (pushed.has(c.id) ? PUSHED_PRIORITY : 0) +
        (c.listed ? LISTED_PRIORITY : 0) +
        candidatePriority({ discovered_from: c.discovered_from, inboundLinks: inbound.get(c.domain) ?? 0 }) +
        industryBoost(c.industry, coverage.industry) +
        regionBoost(c.region, coverage.region) +
        demandBoost(c.country, markets),
    }))
    .sort((a, b) => b.priority - a.priority)

  const report: EvaluateReport = { active: 0, candidate: 0, rejected: 0, failed: 0, unstarted: 0, stoppedEarly: false, activated: [] }
  if (!queue.length) {
    log('evaluation: nothing unevaluated')
    return report
  }

  // Take a disjoint slice of the ranked list so parallel workers don't evaluate the same companies.
  const { data: claimed, error: claimError } = await db.rpc('claim_evaluation_candidates', {
    p_ids: queue.map((c) => c.id),
    p_limit: limit,
  })
  if (claimError) throw claimError
  const byId = new Map(queue.map((c) => [c.id, c]))
  const taken = (claimed ?? []).map((row) => byId.get(row.company_id) ?? { id: row.company_id, domain: row.domain, discovered_from: row.discovered_from, industry: row.industry, region: row.region, country: null as string | null, listed: false })
  log(`evaluation: claimed ${taken.length} of ${queue.length} ranked`)
  const pushedTaken = taken.filter((c) => pushed.has(c.id)).map((c) => c.id)
  if (pushedTaken.length) await db.from('companies').update({ evaluate_first: false }).in('id', pushedTaken)

  const started = Date.now()
  const unstartedIds: string[] = []
  let done = 0
  await mapLimit(taken, options.concurrency ?? 6, async (c) => {
    // Once the model is known to be down, every further company would fail the same way. Hand them back untouched.
    if (report.aiUnavailable) {
      unstartedIds.push(c.id)
      report.unstarted += 1
      return
    }
    if (pastEvaluationBudget(started, options.maxMs)) {
      unstartedIds.push(c.id)
      report.unstarted += 1
      report.stoppedEarly = true
      return
    }
    try {
      const flags = evaluationFlags(c.region, { allowBrowser: options.allowBrowser, allowLlm: options.allowLlm, allowAgent: options.allowAgent }, options.escalate, { country: c.country, demanded, listed: c.listed })
      const result = await withTimeout(
        evaluateCandidate(db, c.id, flags),
        flags.allowBrowser ? EVALUATE_TIMEOUT_MS * 2 : EVALUATE_TIMEOUT_MS,
        `evaluating ${c.domain}`,
      )
      report[result.status] += 1
      if (result.status === 'active') report.activated.push(c.id)
    } catch (err) {
      if (err instanceof AiUnavailableError) {
        report.aiUnavailable = true
        unstartedIds.push(c.id)
        report.unstarted += 1
        log(`evaluate ${c.domain}: ${err.message}; stopping this run`)
        return
      }
      // Park the row for review instead of leaving it unevaluated, or one poison candidate is retried (and fails) on every run.
      report.failed += 1
      const reason = `Evaluation error: ${String((err as Error).message ?? err).slice(0, 300)}`
      log(`evaluate ${c.domain} failed: ${reason}`)
      await db.from('companies').update({ evaluated_at: new Date().toISOString(), review_reason: reason }).eq('id', c.id)
    }
    if (++done % 20 === 0) log(`  evaluated ${done}/${taken.length} · active ${report.active} · review ${report.candidate} · rejected ${report.rejected} · failed ${report.failed}`)
  })
  if (unstartedIds.length) {
    await db.from('companies').update({ evaluation_claimed_at: null }).in('id', unstartedIds)
  }
  // A full batch means more unevaluated rows are likely waiting, even if we finished inside the time budget.
  if (taken.length >= limit && !report.aiUnavailable) report.stoppedEarly = true
  log(`evaluation: active ${report.active}, review ${report.candidate}, rejected ${report.rejected}, failed ${report.failed}${report.stoppedEarly ? `, unstarted ${report.unstarted}` : ''}`)
  return report
}
