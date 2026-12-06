/**
 * Employers found by their own markup. Any site that wants its jobs in Google for Jobs publishes them as schema.org
 * `JobPosting` data, in every country and language, and the engine already reads it (`extractJsonLdJobs`). Web Data
 * Commons extracts that markup from each Common Crawl crawl and publishes, per host, how many postings the crawl held.
 * That list names tens of thousands of employers nobody had to look up one by one, including the ones no ATS vendor
 * hosts and no company list mentions.
 *
 * Nothing here is trusted. A host is a candidate like any other: evaluation finds its careers page, proves that the
 * postings can be read, and decides. The crawl is a snapshot (the newest release is December 2024), so a host can have
 * changed or vanished, and its old postings are never imported, only the fact that it publishes them.
 */
import { selectAll } from '@/lib/db/paginate'
import type { ServiceClient } from '@/lib/supabase/service'
import { nameFromDomain } from '../discover'
import { regionForCountry } from '../location'
import { rootDomain } from '../text'
import { BOARD_HOSTS } from './boards'
import { countryFromDomain } from './country'
import { dedupeByLabel, domainLabel } from './links'
import { NOISE_DOMAINS, HOSTING_DOMAINS } from '../extract/html'
import { isRecruitmentFirm } from '@/lib/live/recruiters'
import type { SourceCandidate } from './sources'

export type Log = (message: string) => void

const DEFAULT_RELEASE = '2024-12'

/** Where a release's per-host counts live. `WDC_RELEASE` picks a newer one once Web Data Commons publishes it. */
export function statsUrl(release: string = process.env.WDC_RELEASE || DEFAULT_RELEASE): string {
  return `https://data.dws.informatik.uni-mannheim.de/structureddata/${release}/quads/classspecific/JobPosting/JobPosting_domain_stats.csv`
}

export interface JobPostingHost {
  /** Registrable domain: the company. */
  domain: string
  /** Postings the crawl held across all the domain's hosts. */
  entities: number
  /** The subdomain that carried the postings (`jobs.acme.com`), when it is not the main site: where to start looking. */
  careersHost: string | null
}

/**
 * A host that carries this many postings in one crawl is a job board or aggregator far more often than an employer
 * (`rabota.ru` 68k, `mynavi.jp` 25k); the biggest real employers sit below it (DHL 16k, Hilton 16k, Allianz 17k).
 */
export const MAX_POSTINGS = 20_000

/** Names of job boards, staffing and temp agencies, in the languages the list is mostly in. Their listings are not the company's own. */
const BOARD_NAME = /(job|stellen|vacatur|vieclam|rabota|lowongan|loker|empleo|trabajo|recruit|staffing|headhunt|uitzend|zeitarbeit|interim|jobb|praca|kariera)/i

/** ATS vendors and other hosts whose subdomains are other companies' pages. Derived from the boards the engine reads, plus the ones it can't. */
const VENDOR_ROOTS: ReadonlySet<string> = new Set([
  ...BOARD_HOSTS.flatMap((h) => h.patterns.map((p) => rootDomain(p.replace(/^\*\./, '').replace(/\/.*$/, '')))).filter((d): d is string => !!d),
  'successfactors.com', 'successfactors.eu', 'sapsf.com', 'sapsf.eu', 'taleo.net', 'jobs2web.com', 'ultipro.com', 'dayforcehcm.com',
  'brassring.com', 'adp.com', 'cornerstoneondemand.com', 'hrmos.co', 'jposting.net', 'kekahire.com', 'paylocity.com', 'workable.com',
  'indeed.com', 'linkedin.com', 'glassdoor.com', 'monster.com', 'ziprecruiter.com', 'google.com', 'facebook.com', 'webflow.io',
  // Job boards and aggregators whose names say nothing about jobs. Their postings belong to other companies.
  'stepstone.de', 'stepstone.com', 'jooble.org', 'adzuna.com', 'jobrapido.com', 'careerbuilder.com', 'reed.co.uk', 'totaljobs.com', 'seek.com.au',
  'naukri.com', 'mynavi.jp', 'rikunabi.com', 'doda.jp', 'en-japan.com', 'levtech.jp', 'wantedly.com', 'pracuj.pl', 'infojobs.net', 'hipo.ro',
  'bayt.com', 'gulftalent.com', 'timesjobs.com', 'shine.com', 'foundit.in', 'apna.co', 'dice.com', 'simplyhired.com', 'talent.com', 'neuvoo.com',
  'ctgoodjobs.com', 'jobsdb.com', 'cpjobs.com', 'hays.com', 'randstad.com', 'adecco.com', 'manpowergroup.com', 'kellyservices.com',
])

/** True for a domain that is a job board, an ATS vendor or a staffing business rather than an employer. */
export function isJobBoardDomain(domain: string): boolean {
  const root = rootDomain(domain) ?? domain
  if (VENDOR_ROOTS.has(root) || NOISE_DOMAINS.test(root) || HOSTING_DOMAINS.test(root)) return true
  if (BOARD_NAME.test(domainLabel(root))) return true
  return isRecruitmentFirm({ name: nameFromDomain(root), domain: root })
}

/** The first three tab-separated columns of each data line (`host`, quads, entities); the property table after them is not needed. */
export function parseStatsLine(line: string): { host: string; entities: number } | null {
  const [host, , entities] = line.split('\t')
  const count = Number(entities)
  if (!host || !/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(host) || !Number.isFinite(count) || count < 1) return null
  return { host: host.toLowerCase(), entities: count }
}

/** Merges hosts into domains (`jobs.acme.com` and `acme.com` are one employer) and drops job boards, vendors and oversized hosts. */
export function collapseHosts(rows: Iterable<{ host: string; entities: number }>): JobPostingHost[] {
  const byDomain = new Map<string, { entities: number; hosts: Map<string, number> }>()
  for (const { host, entities } of rows) {
    const domain = rootDomain(host)
    if (!domain || !domain.includes('.')) continue
    const entry = byDomain.get(domain) ?? { entities: 0, hosts: new Map() }
    entry.entities += entities
    entry.hosts.set(host, (entry.hosts.get(host) ?? 0) + entities)
    byDomain.set(domain, entry)
  }
  const out: JobPostingHost[] = []
  for (const [domain, { entities, hosts }] of byDomain) {
    if (entities > MAX_POSTINGS || isJobBoardDomain(domain)) continue
    const [best] = [...hosts].filter(([h]) => h !== domain && h !== `www.${domain}`).sort((a, b) => b[1] - a[1])
    out.push({ domain, entities, careersHost: best?.[0] ?? null })
  }
  return out
}

/**
 * Evaluation order within a batch: employers in countries candidates asked for first, then the ones with more postings
 * (more jobs per site evaluated), with the count capped so a giant doesn't outrank every small employer.
 */
export function rankHosts(hosts: JobPostingHost[], demanded: readonly string[] = []): JobPostingHost[] {
  const wanted = new Set(demanded.map((c) => c.toUpperCase()))
  const score = (h: JobPostingHost) => {
    const country = countryFromDomain(h.domain)
    return (country && wanted.has(country) ? 10 : 0) + Math.min(Math.log10(h.entities + 1), 3.3)
  }
  return [...hosts].sort((a, b) => score(b) - score(a) || a.domain.localeCompare(b.domain))
}

export function toCandidate(host: JobPostingHost): SourceCandidate {
  const country = countryFromDomain(host.domain)
  return {
    name: nameFromDomain(host.domain),
    domain: host.domain,
    website: `https://${host.domain}`,
    ...(host.careersHost ? { careersUrl: `https://${host.careersHost}/` } : {}),
    region: (country && regionForCountry(country)) || 'unknown',
    from: 'jobposting',
  }
}

/** Streams the release and keeps only the rows, so the property tables (most of the 13 MB) are never held. */
export async function fetchJobPostingHosts(url = statsUrl()): Promise<JobPostingHost[]> {
  const res = await fetch(url, { headers: { 'user-agent': 'HuntBot/1.0 (+https://hunt.careers/bot)' }, signal: AbortSignal.timeout(180_000) })
  if (!res.ok || !res.body) throw new Error(`Web Data Commons ${url}: HTTP ${res.status}`)
  const rows: { host: string; entities: number }[] = []
  const reader = res.body.getReader()
  const decoder = new TextDecoder()
  let tail = ''
  for (;;) {
    const { done, value } = await reader.read()
    const text = tail + (value ? decoder.decode(value, { stream: !done }) : '')
    const lines = text.split('\n')
    tail = done ? '' : (lines.pop() ?? '')
    for (const line of lines) {
      const row = parseStatsLine(line)
      if (row) rows.push(row)
    }
    if (done) break
  }
  return collapseHosts(rows)
}

/** Candidates from this source waiting to be evaluated; past this the source adds nothing, so it can't flood the queue. */
export const MAX_PENDING = 4_000
/** Employers added per run. */
export const BATCH = 2_500

/**
 * The next batch: employers we don't track yet (a name we track under another country's domain counts as tracked),
 * best first. Nothing to remember between runs, since an added domain is tracked and drops out of the next list.
 */
export async function nextJobPostingBatch(
  db: ServiceClient,
  options: { demanded?: readonly string[]; batch?: number; log?: Log; hosts?: JobPostingHost[] } = {},
): Promise<SourceCandidate[]> {
  const log = options.log ?? (() => undefined)
  const { count, error } = await db
    .from('companies')
    .select('id', { count: 'exact', head: true })
    .eq('discovered_from', 'jobposting')
    .eq('status', 'candidate')
    .is('evaluated_at', null)
  if (error) throw error
  if ((count ?? 0) >= MAX_PENDING) {
    log(`jobposting: ${count} still waiting to be evaluated, adding none`)
    return []
  }

  const hosts = options.hosts ?? (await fetchJobPostingHosts())
  const known = await selectAll<{ domain: string }>((from, to) => db.from('companies').select('domain').order('id').range(from, to))
  const knownDomains = new Set(known.map((k) => k.domain.toLowerCase()))
  const knownLabels = new Set(known.map((k) => domainLabel(k.domain)))
  const fresh = hosts.filter((h) => !knownDomains.has(h.domain))
  const ranked = rankHosts(fresh, options.demanded)
  // Best first, so of acme.de and acme.nl the one with more postings is kept; a name already tracked in any country is skipped.
  const keep = new Set(dedupeByLabel(ranked.map((h) => h.domain), knownLabels))
  const batch = ranked.filter((h) => keep.has(h.domain)).slice(0, options.batch ?? BATCH)
  log(`jobposting: ${hosts.length} employers publish postings, ${fresh.length} not tracked, adding ${batch.length}`)
  return batch.map(toCandidate)
}
