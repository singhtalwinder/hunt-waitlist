import { logger, schedules, task } from '@trigger.dev/sdk'
import { addCandidates } from '@/lib/engine/discover'
import { backfillIndustries, backfillRoleFamilies, databaseHealthy } from '@/lib/engine/discovery/backfill'
import { CORE_BOARD_METHODS, EUROPE_BOARD_METHODS, runBoardDiscovery } from '@/lib/engine/discovery/boards'
import { evaluateQueue, runLinkScan, runSourceDiscovery } from '@/lib/engine/discovery/run'
import { fetchA16z, ycRegion } from '@/lib/engine/discovery/sources'
import { rootDomain } from '@/lib/engine/text'
import { createServiceClient } from '@/lib/supabase/service'

const log = (message: string) => logger.info(message)

/**
 * Waits for the database to answer (up to ~6 minutes), then runs. If it never does, the run is skipped
 * rather than piled onto a struggling instance; the next scheduled run picks the work up.
 */
async function guarded<T>(name: string, run: (db: ReturnType<typeof createServiceClient>) => Promise<T>): Promise<T | { skipped: string }> {
  const db = createServiceClient()
  for (let attempt = 1; attempt <= 6; attempt += 1) {
    if (await databaseHealthy(db, 20_000)) return run(db)
    logger.warn(`${name}: database not responding (attempt ${attempt}/6)`)
    if (attempt < 6) await new Promise((r) => setTimeout(r, 60_000))
  }
  logger.warn(`${name}: database still not responding, skipping this run`)
  return { skipped: 'database unhealthy' }
}

/**
 * Mines the companies we already track for new ones: reads each site's homepage and its
 * investor/customer/partner/integration pages and records who they link to. Never-scanned
 * companies go first, so a newly approved company is mined on the next run. Evaluation is its
 * own schedule (`evaluate-candidates`).
 */
export const discoverCompanies = schedules.task({
  id: 'discover-companies',
  cron: '30 */6 * * *',
  machine: 'small-1x',
  maxDuration: 1800,
  queue: { concurrencyLimit: 1 },
  run: async () => guarded('discover-companies', (db) => runLinkScan(db, { limit: 120, log })),
})

const EVALUATE_QUEUE = { name: 'evaluate-candidates', concurrencyLimit: 1 } as const

async function runEvaluation(db: ReturnType<typeof createServiceClient>) {
  const { activated, ...counts } = await evaluateQueue(db, { limit: 100, concurrency: 3, log })
  return { ...counts, activated: activated.length }
}

/** Proves a job source for each unevaluated candidate: activates clear wins, rejects clear misses, queues the rest for review. */
export const evaluateCandidates = schedules.task({
  id: 'evaluate-candidates',
  cron: '15 */3 * * *',
  // A previous run was killed for memory on small-1x (six concurrent site fetches plus parsing).
  machine: 'medium-1x',
  maxDuration: 1800,
  // Two overlapping runs would evaluate the same rows twice.
  queue: EVALUATE_QUEUE,
  run: async () => guarded('evaluate-candidates', runEvaluation),
})

/** Manual catch-up from admin: same work as the three-hour cron, without waiting for it. */
export const evaluateCandidatesNow = task({
  id: 'evaluate-candidates-now',
  machine: 'medium-1x',
  maxDuration: 1800,
  queue: EVALUATE_QUEUE,
  retry: { maxAttempts: 1 },
  run: async (_payload: { round?: number } = {}) => guarded('evaluate-candidates-now', runEvaluation),
})

type YcCompany = { name: string; website: string; status: string; isHiring: boolean; regions: string[] }

/** Picks up newly listed YC companies hiring anywhere in the world (daily). */
export const discoverYc = schedules.task({
  id: 'discover-yc',
  cron: '0 5 * * *',
  machine: 'small-1x',
  maxDuration: 900,
  run: async () => {
    const res = await fetch('https://yc-oss.github.io/api/companies/hiring.json')
    if (!res.ok) throw new Error(`YC directory returned ${res.status}`)
    const companies = (await res.json()) as YcCompany[]
    const rows = companies.flatMap((c) => {
      const domain = c.website ? rootDomain(c.website) : null
      const region = ycRegion(c.regions)
      if (c.status !== 'Active' || !domain || !region) return []
      return [{ domain, name: c.name, website: c.website, region, from: 'yc' as const }]
    })
    const added = await addCandidates(createServiceClient(), rows)
    return { listed: companies.length, inMarket: rows.length, added }
  },
})

/** Picks up newly listed a16z portfolio companies (daily). Acquired firms are skipped; evaluation proves each job source. */
export const discoverA16z = schedules.task({
  id: 'discover-a16z',
  cron: '15 5 * * *',
  machine: 'small-1x',
  maxDuration: 900,
  run: async () => {
    const companies = await fetchA16z()
    const rows = companies.flatMap((c) =>
      c.domain ? [{ domain: c.domain, name: c.name, website: c.website, region: c.region, from: 'a16z' as const }] : [],
    )
    const added = await addCandidates(createServiceClient(), rows)
    return { listed: companies.length, added }
  },
})

/**
 * Pulls companies from places that list them alongside their hiring: a16z's portfolio, curated
 * non-software employers, Wikidata's large-employer set, Hacker News "Who is hiring?", Simplify's
 * job listings, and the Remote In Tech directory. New domains become candidates; the evaluation
 * schedule decides.
 */
export const discoverSources = schedules.task({
  id: 'discover-sources',
  cron: '0 6 * * *',
  machine: 'medium-1x',
  maxDuration: 5400,
  run: async () =>
    guarded('discover-sources', async (db) => {
      const summary = await runSourceDiscovery(db, { log })
      logger.info('Source discovery finished', summary)
      return summary
    }),
})

/**
 * Every company on Greenhouse, Lever, Ashby and Workable, listed from Common Crawl's index of job-board URLs. Each
 * board is read from the vendor's API and activated directly when it has a company behind it, so this needs none
 * of the website detection that candidates go through. A run works for about an hour on a random slice of what's
 * new; the backlog drains over the days, and boards already looked at are not repeated.
 */
export const discoverBoards = schedules.task({
  id: 'discover-boards',
  cron: '0 7 * * *',
  machine: 'medium-1x',
  maxDuration: 5400,
  queue: { concurrencyLimit: 1 },
  run: async () =>
    guarded('discover-boards', async (db) => {
      const summary = await runBoardDiscovery(db, {
        limit: 20_000,
        concurrency: 6,
        maxMs: 55 * 60_000,
        crawl: { crawls: 1, methods: CORE_BOARD_METHODS },
        log,
      })
      logger.info('Board discovery finished', { ...summary })
      return summary
    }),
})

/**
 * The European ATS vendors (Personio, Teamtailor, Recruitee, SmartRecruiters, Pinpoint), listed the same way.
 * Separate from the US-centric pass so those hosts get a full hour instead of starving behind Greenhouse.
 */
export const discoverBoardsEu = schedules.task({
  id: 'discover-boards-eu',
  cron: '0 8 * * *',
  machine: 'medium-1x',
  maxDuration: 5400,
  queue: { concurrencyLimit: 1 },
  run: async () =>
    guarded('discover-boards-eu', async (db) => {
      const summary = await runBoardDiscovery(db, {
        limit: 20_000,
        concurrency: 6,
        maxMs: 55 * 60_000,
        crawl: { crawls: 1, methods: EUROPE_BOARD_METHODS },
        log,
      })
      logger.info('EU board discovery finished', { ...summary })
      return summary
    }),
})

/** Labels active companies that have no industry yet. Cheap and self-limiting: it only touches unlabeled rows. */
export const backfillIndustriesTask = schedules.task({
  id: 'backfill-industries',
  cron: '45 */6 * * *',
  machine: 'small-1x',
  maxDuration: 1800,
  queue: { concurrencyLimit: 1 },
  run: async () => guarded('backfill-industries', (db) => backfillIndustries(db, { limit: 400, maxMs: 25 * 60_000, log })),
})

/**
 * One-off: re-runs the role family over every active job with the current rules (the non-tech families).
 * Start it once from the dashboard. When the database makes it stop early it queues its own next run 10 minutes
 * later, picking up after the last job it handled, until every job has been checked.
 */
export const backfillRoleFamiliesTask = task({
  id: 'backfill-role-families',
  machine: 'small-1x',
  maxDuration: 3600,
  queue: { concurrencyLimit: 1 },
  retry: { maxAttempts: 1 },
  run: async (payload: { after?: string | null; round?: number } = {}) => {
    const round = payload?.round ?? 1
    const result = await guarded('backfill-role-families', (db) => backfillRoleFamilies(db, { after: payload?.after ?? null, maxMs: 50 * 60_000, log }))
    const progress = 'lastId' in result ? result : { lastId: payload?.after ?? null, stoppedEarly: true, checked: 0, updated: 0 }
    // Done when a run reached the end of the table. Otherwise carry on from where it stopped (bounded, so it can't loop forever).
    if (progress.stoppedEarly && round < 200) {
      await backfillRoleFamiliesTask.trigger({ after: progress.lastId, round: round + 1 }, { delay: '10m' })
    }
    return { round, ...result }
  },
})
