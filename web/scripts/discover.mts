/**
 * Runs discovery and everything after it locally, without Trigger.dev.
 *
 *   npm run discover -- pipeline            sources -> links -> evaluate -> scrape new -> enrich -> embed
 *   npm run discover -- sources [--only a16z,industry_seeds,wikidata,hn_hiring,simplify,remote_in_tech]
 *   npm run discover -- boards [--limit 1000] [--only greenhouse,lever,ashby,workable] [--crawls 2]
 *                                           every company on the ATS vendors, from Common Crawl
 *                                           --only personio,teamtailor,recruitee,smartrecruiters,pinpoint for Europe
 *   npm run discover -- links [--limit 120]
 *   npm run discover -- evaluate [--limit 150]
 *   npm run discover -- scrape              scrape evaluated companies that have never been scraped
 *   npm run discover -- enrich              enrich and embed pending jobs
 *   npm run discover -- report              where the pipeline stands
 *
 * evaluate flags: --no-browser (plain HTTP only)  --llm (let a model read careers pages as a last resort)
 *                 --recheck-browser (re-evaluate candidates parked as "may need a browser", now with one)
 *                 --from a16z (only unevaluated candidates from that discovery source)
 *                 --requeue (put candidates whose "not now" verdict is due for another look back in the queue first; the hourly task does this too)
 * pipeline flags: --boards N (default 1000)  --skip-boards  --links N (default 120)  --evaluate N (default 150)  --skip-sources  --skip-links
 *                 --skip-enrich  --enrich-max-ms N (stop enriching/embedding after this long)
 *                 plus the evaluate flags
 *
 * Every stage isolates failures per item and every stage is safe to re-run: evaluation and scraping
 * pick up exactly the rows the previous run left unfinished.
 */
import { closeBrowser } from '../src/lib/engine/browser'
import { embedPending, enrichPending } from '../src/lib/engine/enrich'
import { runBoardDiscovery } from '../src/lib/engine/discovery/boards'
import { requeueCandidates } from '../src/lib/engine/discovery/requeue'
import { evaluateQueue, runLinkScan, runSourceDiscovery } from '../src/lib/engine/discovery/run'
import type { CandidateSource } from '../src/lib/engine/discovery/sources'
import { mapLimit } from '../src/lib/engine/http'
import { scrapeCompany } from '../src/lib/engine/scrape'
import { needsBrowser, type AtsMethod } from '../src/lib/engine/types'
import { createServiceClient } from '../src/lib/supabase/service'

const args = process.argv.slice(2)
const command = args[0]
const flag = (name: string) => args.includes(`--${name}`)
const option = (name: string) => {
  const i = args.indexOf(`--${name}`)
  return i >= 0 ? args[i + 1] : undefined
}
const num = (name: string, fallback: number) => Number(option(name)) || fallback

const db = createServiceClient()
const started = Date.now()
const log = (message: string) => console.log(`[${String(Math.round((Date.now() - started) / 1000)).padStart(5)}s] ${message}`)

async function evaluate(limit: number) {
  if (flag('requeue')) log(`re-queued ${JSON.stringify(await requeueCandidates(db))}`)
  if (flag('recheck-browser') && !flag('no-browser')) {
    const { data, error } = await db
      .from('companies')
      .update({ evaluated_at: null, review_reason: null })
      .eq('status', 'candidate')
      .or('review_reason.like.Careers page found%,review_reason.like.No readable job source%')
      .select('id')
    if (error) throw error
    log(`re-queued ${data?.length ?? 0} candidates that needed a browser`)
  }
  // Browser renders are capped inside the engine, so evaluation can stay wide for the cheap HTTP work.
  await evaluateQueue(db, { limit, concurrency: 10, allowBrowser: !flag('no-browser'), allowLlm: flag('llm'), from: option('from'), log })
}

async function scrapeNew() {
  const { data, error } = await db
    .from('companies')
    .select('id, domain, company_sources(method)')
    .eq('status', 'active')
    .not('evaluated_at', 'is', null)
    .is('last_scraped_at', null)
  if (error) throw error
  const rows = (data ?? []).map((c) => ({ id: c.id, domain: c.domain, method: (Array.isArray(c.company_sources) ? c.company_sources[0] : c.company_sources)?.method as string | undefined }))
  const withRecipe = rows.filter((r) => r.method)
  log(`scrape: ${withRecipe.length} companies to scrape (${rows.length - withRecipe.length} have no recipe)`)

  const tally: Record<string, number> = {}
  let jobsNew = 0
  let done = 0
  const batchId = `discover-scrape:${new Date().toISOString()}`
  const run = async (row: (typeof rows)[number]) => {
    try {
      const outcome = await scrapeCompany(db, row.id, { dryRun: false, batchId })
      tally[outcome.status] = (tally[outcome.status] ?? 0) + 1
      jobsNew += outcome.jobsNew
    } catch (err) {
      tally.crashed = (tally.crashed ?? 0) + 1
      log(`scrape ${row.domain} crashed: ${String(err).slice(0, 150)}`)
    }
    if (++done % 20 === 0) log(`  scraped ${done}/${withRecipe.length} · ${jobsNew} new jobs`)
  }
  await Promise.all([mapLimit(withRecipe.filter((r) => !needsBrowser(r.method)), 8, run), mapLimit(withRecipe.filter((r) => needsBrowser(r.method)), 2, run)])
  log(`scrape: ${JSON.stringify(tally)} · ${jobsNew} new jobs`)
  await closeBrowser()
}

async function enrichAndEmbed(maxMs: number) {
  const begun = Date.now()
  const errors = new Set<string>()
  let broken = 0
  // A database or provider hiccup costs one batch, not the run: stop only after repeated rounds with no progress.
  const attempt = async <T,>(label: string, fallback: T, fn: () => Promise<T>): Promise<T> => {
    try {
      return await fn()
    } catch (err) {
      errors.add(`${label}: ${String((err as Error)?.message ?? err).slice(0, 160)}`)
      return fallback
    }
  }
  for (;;) {
    const stats = await attempt('enrich', null, () => enrichPending(db, 500))
    const embedded = await attempt('embed', null, () => embedPending(db, 300, { onError: (m) => errors.add(m) }))
    if (!stats || embedded === null) {
      if (++broken >= 3) {
        log('stopping: three rounds in a row hit errors')
        break
      }
      log(`round hit an error (${broken}/3), backing off`)
      await new Promise((r) => setTimeout(r, 5000 * broken))
      continue
    }
    broken = 0
    log(`enriched ${stats.enriched} · described ${stats.described} · failed ${stats.failed} · embedded ${embedded}`)
    if (stats.enriched + stats.failed === 0 && embedded === 0) break
    if (maxMs && Date.now() - begun >= maxMs) {
      log(`stopping after ${Math.round(maxMs / 1000)}s with work remaining`)
      break
    }
  }
  for (const e of [...errors].slice(0, 5)) log(`  error: ${e}`)
}

// Supabase's filter builder is generic over the table; this script only chains .eq/.is/.not on it.
type Filterable = any // eslint-disable-line @typescript-eslint/no-explicit-any

async function report() {
  const count = async (table: 'companies' | 'jobs', f: (q: Filterable) => Filterable) => {
    const { count: n, error } = await f(db.from(table).select('id', { count: 'exact', head: true }))
    if (error) throw error
    return n as number
  }
  const bySource: Record<string, Record<string, number>> = {}
  for (const from of ['seed', 'yc', 'a16z', 'outbound_link', 'hn_hiring', 'simplify', 'remote_in_tech', 'industry_seeds', 'wikidata', 'common_crawl']) {
    const row: Record<string, number> = {}
    for (const status of ['active', 'candidate', 'rejected']) row[status] = await count('companies', (q) => q.eq('discovered_from', from).eq('status', status))
    row.unevaluated = await count('companies', (q) => q.eq('discovered_from', from).eq('status', 'candidate').is('evaluated_at', null))
    bySource[from] = row
  }
  console.log('companies by source:')
  console.table(bySource)

  const byIndustry: Record<string, number> = {}
  const { data: industryRows, error: industryError } = await db.from('companies').select('industry').eq('status', 'active')
  if (industryError) throw industryError
  for (const r of industryRows ?? []) {
    const key = r.industry ?? 'unclassified'
    byIndustry[key] = (byIndustry[key] ?? 0) + 1
  }
  console.log('active companies by industry:')
  console.table(
    Object.entries(byIndustry)
      .sort((a, b) => b[1] - a[1])
      .map(([industry, n]) => ({ industry, n })),
  )
  // Exact counts over jobs can time out while embedding is writing; show n/a rather than losing the whole report.
  const safe = async (fn: () => Promise<number>) => fn().catch(() => 'n/a (timed out)')
  const jobs = {
    active: await safe(() => count('jobs', (q) => q.eq('status', 'active'))),
    awaitingEnrich: await safe(() => count('jobs', (q) => q.neq('status', 'closed').is('enriched_at', null))),
    embedPending: await safe(() => count('jobs', (q) => q.eq('status', 'active').eq('in_region', true).not('enriched_at', 'is', null).is('embedding', null))),
    embedded: await safe(() => count('jobs', (q) => q.not('embedding', 'is', null))),
  }
  console.log('jobs:', jobs)
}

async function main() {
  const sources = option('only')?.split(',') as CandidateSource[] | undefined
  switch (command) {
    case 'sources':
      await runSourceDiscovery(db, { only: sources, log })
      break
    case 'boards':
      await runBoardDiscovery(db, { limit: num('limit', 1000), crawl: { crawls: num('crawls', 2), methods: option('only')?.split(',') as AtsMethod[] | undefined }, log })
      break
    case 'links':
      await runLinkScan(db, { limit: num('limit', 120), log })
      break
    case 'evaluate':
      await evaluate(num('limit', 150))
      break
    case 'scrape':
      await scrapeNew()
      break
    case 'enrich':
      await enrichAndEmbed(num('enrich-max-ms', 0))
      break
    case 'report':
      await report()
      break
    case 'pipeline': {
      if (!flag('skip-sources')) await runSourceDiscovery(db, { only: sources, log })
      if (!flag('skip-boards')) await runBoardDiscovery(db, { limit: num('boards', 1000), log })
      if (!flag('skip-links')) await runLinkScan(db, { limit: num('links', 120), log })
      await evaluate(num('evaluate', 150))
      await scrapeNew()
      if (!flag('skip-enrich')) await enrichAndEmbed(num('enrich-max-ms', 0))
      await report()
      break
    }
    default:
      console.log('usage: npm run discover -- pipeline | sources | links | evaluate | scrape | enrich | report')
      process.exitCode = 1
  }
}

main()
  .catch((err) => {
    console.error(err)
    process.exitCode = 1
  })
  .finally(() => closeBrowser())
