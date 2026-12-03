/**
 * The discovery pipeline as plain functions, shared by the Trigger tasks and the local CLI
 * (`npm run discover`). Every stage isolates failures per item: one dead site, one bad row or one
 * hung request is recorded and skipped, never allowed to stop the run or poison the queue.
 */
import { chunk, selectAll } from '@/lib/db/paginate'
import type { ServiceClient } from '@/lib/supabase/service'
import { addCandidates, evaluateCandidate, knownBoardKeys, scanOutboundLinks, type CandidateInput } from '../discover'
import { mapLimit } from '../http'
import { candidatePriority, dedupeByLabel, domainLabel } from './links'
import { industryBoost, type IndustryCounts } from '../industry'
import { regionBoost, type RegionCounts } from '../location'
import { fetchA16z, fetchHnHiring, fetchIndustrySeeds, fetchRemoteInTech, fetchSimplify, fetchWikidata, resolveDomain, type CandidateSource, type SourceCandidate } from './sources'

export type Log = (message: string) => void
const noop: Log = () => undefined

/** A hung site must not hold a worker forever; per-request timeouts alone don't bound a whole evaluation. */
const EVALUATE_TIMEOUT_MS = 3 * 60_000
const RESCAN_AFTER_DAYS = 60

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
    resolved.set(c, await resolveDomain(c.name))
  })
  const out: CandidateInput[] = []
  for (const c of candidates) {
    const domain = c.domain ?? resolved.get(c) ?? null
    if (!domain) continue
    out.push({ domain, name: c.name, website: c.website, careersUrl: c.careersUrl, hint: c.hint, region: c.region, industry: c.industry, from: c.from })
  }
  return out
}

export type SourceReport = Record<string, { found: number; withDomain: number; added: number } | { error: string }>

/**
 * a16z's portfolio, Hacker News, Simplify, Remote In Tech, the curated non-software employers and
 * Wikidata. One source failing never loses the others. The last two exist so discovery isn't led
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

  const run = async (name: CandidateSource, load: () => Promise<SourceCandidate[]>) => {
    if (!want(name)) return
    try {
      const found = await load()
      const rows = await withDomains(found, names, options.resolveBudget ?? 400)
      const added = await addCandidates(db, rows)
      report[name] = { found: found.length, withDomain: rows.length, added }
      log(`${name}: ${found.length} found, ${rows.length} with a domain, ${added} new candidates`)
    } catch (err) {
      report[name] = { error: describeError(err).slice(0, 200) }
      log(`${name}: FAILED ${describeError(err).slice(0, 200)}`)
    }
  }

  await run('a16z', () => fetchA16z())
  await run('industry_seeds', async () => fetchIndustrySeeds())
  await run('wikidata', () => fetchWikidata(log))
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
  /** Companies this run approved: ready to scrape. */
  activated: string[]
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

/**
 * Evaluates the best-supported unevaluated candidates first: sources that say "hiring", then
 * most-linked-to, an extra push for industries we have few companies in, and another for Europe
 * and the rest of the world so a US-first insert order doesn't keep those regions at the back of the queue.
 */
export async function evaluateQueue(
  db: ServiceClient,
  options: { limit?: number; pool?: number; concurrency?: number; allowBrowser?: boolean; allowLlm?: boolean; from?: string; log?: Log } = {},
): Promise<EvaluateReport> {
  const log = options.log ?? noop
  const limit = options.limit ?? 150
  const base = () => {
    const q = db.from('companies').select('id, domain, discovered_from, industry, region').eq('status', 'candidate').is('evaluated_at', null)
    return options.from ? q.eq('discovered_from', options.from) : q
  }

  let pool: { id: string; domain: string; discovered_from: string; industry: string | null; region: string | null }[]
  if (options.from) {
    // An ad-hoc run of one source should see the whole batch, not the mixed-industry slice used for the scheduled queue.
    const { data, error } = await base().limit(Math.max(limit, options.pool ?? limit))
    if (error) throw error
    pool = data ?? []
  } else {
    // One query can only see so many rows, and a pool taken in insertion order would never reach a late
    // batch of hospital, bank, or non-US candidates. Pull those separately so they always get a look.
    const slice = Math.floor((options.pool ?? 800) / 3)
    const [geo, targeted, rest] = await Promise.all([
      base().in('region', ['eu', 'other']).limit(slice),
      base().not('industry', 'is', null).neq('industry', 'software_internet').limit(slice),
      base().or('industry.is.null,industry.eq.software_internet').limit(slice),
    ])
    if (geo.error) throw geo.error
    if (targeted.error) throw targeted.error
    if (rest.error) throw rest.error
    const seen = new Set<string>()
    pool = [...(geo.data ?? []), ...(targeted.data ?? []), ...(rest.data ?? [])].filter((c) => {
      if (seen.has(c.id)) return false
      seen.add(c.id)
      return true
    })
  }
  const inbound = await inboundLinkCounts(db, pool.map((c) => c.domain))
  const coverage = await activeCoverage(db)
  const queue = pool
    .map((c) => ({
      ...c,
      priority:
        candidatePriority({ discovered_from: c.discovered_from, inboundLinks: inbound.get(c.domain) ?? 0 }) +
        industryBoost(c.industry, coverage.industry) +
        regionBoost(c.region, coverage.region),
    }))
    .sort((a, b) => b.priority - a.priority)
    .slice(0, limit)

  const report: EvaluateReport = { active: 0, candidate: 0, rejected: 0, failed: 0, activated: [] }
  let done = 0
  await mapLimit(queue, options.concurrency ?? 6, async (c) => {
    try {
      const result = await withTimeout(evaluateCandidate(db, c.id, { allowBrowser: options.allowBrowser, allowLlm: options.allowLlm }), options.allowBrowser ? EVALUATE_TIMEOUT_MS * 2 : EVALUATE_TIMEOUT_MS, `evaluating ${c.domain}`)
      report[result.status] += 1
      if (result.status === 'active') report.activated.push(c.id)
    } catch (err) {
      // Park the row for review instead of leaving it unevaluated, or one poison candidate is retried (and fails) on every run.
      report.failed += 1
      const reason = `Evaluation error: ${String((err as Error).message ?? err).slice(0, 300)}`
      log(`evaluate ${c.domain} failed: ${reason}`)
      await db.from('companies').update({ evaluated_at: new Date().toISOString(), review_reason: reason }).eq('id', c.id)
    }
    if (++done % 20 === 0) log(`  evaluated ${done}/${queue.length} · active ${report.active} · review ${report.candidate} · rejected ${report.rejected} · failed ${report.failed}`)
  })
  log(`evaluation: active ${report.active}, review ${report.candidate}, rejected ${report.rejected}, failed ${report.failed}`)
  return report
}
