import { logger, schedules, task } from '@trigger.dev/sdk'
import { aiConfigured, fastModelId } from '@/lib/ai/models'
import { trackUsage } from '@/lib/ai/telemetry'
import { closeBrowser } from '@/lib/engine/browser'
import { addCandidates } from '@/lib/engine/discover'
import { backfillIndustries, backfillRoleFamilies, databaseHealthy } from '@/lib/engine/discovery/backfill'
import { runCommonCrawlArchive, runWaybackStep } from '@/lib/engine/discovery/archive'
import { CORE_BOARD_METHODS, ENTERPRISE_BOARD_METHODS, EUROPE_BOARD_METHODS, MORE_BOARD_METHODS, crawlOffsetFor, resolvePlaceholderDomains, reviveBoardOnly, runBoardDiscovery } from '@/lib/engine/discovery/boards'
import { runWebSearch } from '@/lib/engine/discovery/web-search'
import { runWorkableSearch } from '@/lib/engine/discovery/workable-search'
import { requeueAsia, requeueCandidates, requeueListed } from '@/lib/engine/discovery/requeue'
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
  cron: '30 */2 * * *',
  machine: 'small-1x',
  maxDuration: 1800,
  queue: { concurrencyLimit: 1 },
  run: async () => guarded('discover-companies', (db) => runLinkScan(db, { limit: 120, log })),
})

/**
 * Evaluation used to insist on finishing its whole batch and then hit Trigger's time limit, so the
 * run was killed with nothing returned. A time budget leaves room for in-flight companies to finish;
 * leftover work is picked up by a follow-up task instead of waiting for the next cron.
 *
 * One worker runs at a time. Three used to run side by side, which kept three `medium-1x` machines busy around the
 * clock whenever the queue was deep: most of the Trigger.dev bill, and most of the model spend, for a queue that
 * only needs to drain, not drain fast. An hourly cap bounds the rest (see `EVALUATE_HOURLY_CAP`).
 */
const EVALUATE_QUEUE = { name: 'evaluate-candidates', concurrencyLimit: 1 } as const
const EVALUATE_WORKERS = 1
/** Shorter than `maxDuration` by one per-company timeout, so in-flight work can finish and the run can return. */
const EVALUATE_MAX_MS = 50 * 60_000
const EVALUATE_FOLLOWUPS = 8
const EVALUATE_BATCH = 100

/**
 * Most companies evaluated in a rolling hour. Each heavy evaluation runs Chromium and the model, so this is the spend dial.
 * It is per hour, not per day, on purpose: a rolling-day count also counted one-off bursts (an engine improvement re-reads
 * thousands of old verdicts at once), which then blocked every new company for the rest of the day. The default, 150 an
 * hour (3,600 a day at most), is above the roughly 100 an hour that discovery adds, so the queue drains instead of growing.
 */
function evaluateHourlyCap(): number {
  const n = Number(process.env.EVALUATE_HOURLY_CAP)
  return Number.isFinite(n) && n >= 0 ? n : 150
}

/**
 * US and UK companies are read with plain HTTP, which is what their career sites (Greenhouse, Lever, Ashby) need. Everywhere
 * else, careers sites are often rendered in the browser, run on a regional vendor, or list jobs with no location, and the
 * plain pass rejects them as "no job source found". Those regions get the browser, a model and the AI-guided agent instead.
 * The agent costs a fraction of a cent per company, but a bulk import sends tens of thousands, so companies whose region isn't
 * known yet (most Wikidata imports) only get it when their country is one candidates picked. The rest are read with plain HTTP.
 */
function escalation() {
  const ai = aiConfigured()
  return { regions: ['eu', 'other', 'unknown'], demandOnly: ['unknown'], allowBrowser: true, allowLlm: ai, allowAgent: ai } as const
}

async function runEvaluation(db: ReturnType<typeof createServiceClient>) {
  const since = new Date(Date.now() - 3_600_000).toISOString()
  const { count, error } = await db.from('companies').select('id', { count: 'exact', head: true }).gte('evaluated_at', since)
  if (error) throw error
  const room = evaluateHourlyCap() - (count ?? 0)
  if (room <= 0) {
    logger.info('Hourly evaluation cap reached', { evaluatedLastHour: count, cap: evaluateHourlyCap() })
    return { skipped: 'hourly cap reached' as const }
  }
  const usage = trackUsage(fastModelId())
  const { activated, ...counts } = await evaluateQueue(db, { limit: Math.min(EVALUATE_BATCH, room), concurrency: 4, maxMs: EVALUATE_MAX_MS, escalate: escalation(), log })
  const used = usage()
  logger.info('Evaluation model usage', { ...used })
  return { ...counts, activated: activated.length, model: used }
}

function shouldContinue(result: Awaited<ReturnType<typeof runEvaluation>> | { skipped: string }): result is Extract<Awaited<ReturnType<typeof runEvaluation>>, { stoppedEarly: boolean }> {
  return 'stoppedEarly' in result && result.stoppedEarly && !('aiUnavailable' in result && result.aiUnavailable)
}

function evaluateSlot(): string {
  return String(Math.floor(Date.now() / 3_600_000))
}

/**
 * Hourly dispatcher: puts candidates whose "not now" verdict is due for another look back in the queue (a few at a
 * time), then starts the evaluation worker.
 */
export const evaluateCandidates = schedules.task({
  id: 'evaluate-candidates',
  cron: '15 * * * *',
  machine: 'small-1x',
  maxDuration: 60,
  run: async () => {
    // Without this a candidate judged "no readable source" or hit by an error was never looked at again. A database
    // hiccup here only delays the re-queue to the next hour; it must not stop evaluation.
    const requeued = await requeueCandidates(createServiceClient()).catch((err) => {
      logger.warn('Could not re-queue candidates', { error: String(err?.message ?? err) })
      return {}
    })
    logger.info('Re-queued candidates for evaluation', requeued)
    // Listed companies rejected before they got the heavier read (bot walls read as "unreachable", custom careers sites).
    const requeuedListed = await requeueListed(createServiceClient()).catch((err) => {
      logger.warn('Could not re-queue listed companies', { error: String(err?.message ?? err) })
      return 0
    })
    logger.info('Re-queued listed companies for evaluation', { requeuedListed })
    // Same for Asian employers and non-Western seeds, which are mostly not on a stock exchange list.
    const requeuedAsia = await requeueAsia(createServiceClient()).catch((err) => {
      logger.warn('Could not re-queue Asian companies', { error: String(err?.message ?? err) })
      return 0
    })
    logger.info('Re-queued Asian companies for evaluation', { requeuedAsia })
    const slot = evaluateSlot()
    await evaluateCandidatesNow.batchTrigger(
      Array.from({ length: EVALUATE_WORKERS }, (_, i) => ({
        payload: { round: 1 },
        options: { idempotencyKey: `evaluate:${slot}:${i}`, idempotencyKeyTTL: '2h' },
      })),
    )
    return { queued: EVALUATE_WORKERS, requeued }
  },
})

/**
 * Evaluates one claimed slice. If the queue still has work, it queues another round two minutes later.
 * Bounded so a stuck queue cannot loop forever; the next cron starts a fresh worker. Stops at once when the model
 * is out of credit: those companies stay unevaluated instead of being recorded as having no job source.
 */
export const evaluateCandidatesNow = task({
  id: 'evaluate-candidates-now',
  machine: 'medium-1x',
  maxDuration: 3600,
  queue: EVALUATE_QUEUE,
  // One try, except a worker the system killed for running out of memory (12 on Dec 4-5, none since the one-worker change):
  // that retries once on a bigger machine instead of losing the round.
  retry: { maxAttempts: 2, outOfMemory: { machine: 'large-1x' } },
  run: async (payload: { round?: number } = {}) => {
    const round = payload?.round ?? 1
    // Escalated companies launch a browser; always close it so the worker exits.
    const result = await guarded('evaluate-candidates-now', (db) => runEvaluation(db)).finally(() => closeBrowser())
    if (shouldContinue(result) && round < EVALUATE_FOLLOWUPS) {
      await evaluateCandidatesNow.trigger({ round: round + 1 }, { delay: '2m' })
    }
    return { round, ...result }
  },
})

type YcCompany = { name: string; slug?: string; website: string; status: string; isHiring: boolean; regions: string[] }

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
      // YC lists the company's openings on its own page, so a hiring YC company brings its job source with it.
      return [{ domain, name: c.name, website: c.website, region, from: 'yc' as const, ...(c.slug ? { hint: { method: 'yc' as const, atsSlug: c.slug } } : {}) }]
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
 * board is read from the vendor's API and activated directly, so this needs none of the website detection that
 * candidates go through; a board whose company site can't be found is tracked by the board alone. A run works for
 * about an hour on a random slice of what's new; the backlog drains over the days, and boards already looked at are
 * not repeated. Each run reads one of the three newest crawls (`crawlOffsetFor`), so over three days all of them are
 * covered, because each crawl holds boards the others missed.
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
        crawl: { crawls: 1, crawlOffset: crawlOffsetFor(), methods: CORE_BOARD_METHODS },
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
        crawl: { crawls: 1, crawlOffset: crawlOffsetFor(), methods: EUROPE_BOARD_METHODS },
        log,
      })
      logger.info('EU board discovery finished', { ...summary })
      return summary
    }),
})

/**
 * The smaller vendors whose boards can be listed (BambooHR, Jobvite, Rippling, Gem, HiBob, Breezy, JazzHR, iCIMS,
 * Zoho Recruit), mined the same way as the others on their own schedule.
 */
export const discoverBoardsMore = schedules.task({
  id: 'discover-boards-more',
  cron: '30 9 * * *',
  machine: 'medium-1x',
  maxDuration: 5400,
  queue: { concurrencyLimit: 1 },
  run: async () =>
    guarded('discover-boards-more', async (db) => {
      const summary = await runBoardDiscovery(db, {
        limit: 20_000,
        concurrency: 4,
        maxMs: 55 * 60_000,
        crawl: { crawls: 1, crawlOffset: crawlOffsetFor(), methods: MORE_BOARD_METHODS },
        log,
      })
      logger.info('More board discovery finished', { ...summary })
      return summary
    }),
})

/**
 * Workday and Oracle, where most large employers post, listed the same way. Workday turns away datacenter IPs, so
 * without `WORKDAY_PROXY_URL` its boards mostly come back refused; the run then stops trying them and leaves them for later.
 */
export const discoverBoardsEnterprise = schedules.task({
  id: 'discover-boards-enterprise',
  cron: '0 11 * * *',
  machine: 'medium-1x',
  maxDuration: 5400,
  queue: { concurrencyLimit: 1 },
  run: async () =>
    guarded('discover-boards-enterprise', async (db) => {
      const summary = await runBoardDiscovery(db, {
        limit: 20_000,
        concurrency: 4,
        maxMs: 55 * 60_000,
        crawl: { crawls: 1, crawlOffset: crawlOffsetFor(), methods: ENTERPRISE_BOARD_METHODS },
        log,
      })
      logger.info('Enterprise board discovery finished', { ...summary })
      return summary
    }),
})

/**
 * Every older Common Crawl crawl, one per run and every vendor, walking back to the first crawl once. The daily board
 * tasks only read the three newest, and each crawl holds boards the others missed. Does nothing once the walk is done.
 */
export const discoverBoardsArchive = task({
  id: 'discover-boards-archive',
  // Not on a schedule. Every run since it was added hit the 90-minute cap and was killed: reading a crawl has no time limit
  // (only probing does), and the place is saved only after a run completes, so no crawl was ever finished and the same
  // one was started again every 3 hours on `medium-1x` (about $0.46 a run, $3.70 a day). Run it by hand
  // (`npm run discover -- boards-archive`) until reading a crawl is bounded and resumable, then put a cron back.
  machine: 'medium-1x',
  maxDuration: 5400,
  queue: { concurrencyLimit: 1 },
  run: async () =>
    guarded('discover-boards-archive', async (db) => {
      const summary = await runCommonCrawlArchive(db, { probeMs: 55 * 60_000, log })
      logger.info('Common Crawl archive', { ...summary })
      return summary
    }),
})

/**
 * The Wayback Machine's URL index for every vendor, read a part at a time (its pages are slow), then the new boards in that
 * part probed. It still holds the vendors that block Common Crawl, Lever above all. A finished walk starts again after 90 days.
 */
export const discoverBoardsWayback = schedules.task({
  id: 'discover-boards-wayback',
  // Twice a day on a small machine: a run mostly waits on Wayback's slow pages, and the machine is billed while it waits
  // (every 2 hours on `medium-1x` cost about $1.90 a day).
  cron: '15 */12 * * *',
  machine: 'small-1x',
  maxDuration: 5400,
  queue: { concurrencyLimit: 1 },
  run: async () =>
    guarded('discover-boards-wayback', async (db) => {
      const summary = await runWaybackStep(db, { readMs: 25 * 60_000, probeMs: 50 * 60_000, log })
      logger.info('Wayback boards', { ...summary })
      return summary
    }),
})

/**
 * Every employer hiring on Workable, from Workable's own job search: each company's board is guessed and proven, or the
 * company becomes a candidate. Paced by Workable's board API, so it works through the list an hour at a time.
 */
export const discoverWorkableSearch = task({
  id: 'discover-workable-search',
  // Not on a schedule. Hourly runs cost about $2 a day for about ten new boards each, because a run never saved its place
  // and re-read the search from the start. Run it by hand (`npm run discover -- workable-search`, or trigger this task) to
  // work through the list; put a cron back once a run advances and the boards it adds are worth the machine time.
  machine: 'micro',
  maxDuration: 3600,
  queue: { concurrencyLimit: 1 },
  run: async () =>
    guarded('discover-workable-search', async (db) => {
      const summary = await runWorkableSearch(db, { batch: 500, maxMs: 45 * 60_000, log })
      logger.info('Workable search', { ...summary })
      return summary
    }),
})

/** Job boards from search results (`site:jobs.lever.co engineer`). Needs `BRAVE_SEARCH_API_KEY`; spends `WEB_SEARCH_DAILY_QUERIES` a day. */
export const discoverBoardsWebSearch = schedules.task({
  id: 'discover-boards-web-search',
  cron: '30 10 * * *',
  machine: 'medium-1x',
  maxDuration: 3600,
  queue: { concurrencyLimit: 1 },
  run: async () =>
    guarded('discover-boards-web-search', async (db) => {
      const summary = await runWebSearch(db, { probeMs: 40 * 60_000, log })
      logger.info('Web search boards', { ...summary })
      return summary
    }),
})

/**
 * Takes on the job boards earlier runs turned down only because the company's site couldn't be found (they are tracked
 * by their board now), a slice a day so the jobs they bring don't arrive all at once, then looks again for the site of
 * companies tracked that way (each at most once a month) and moves them onto it when it turns up.
 */
export const adoptBoardOnly = schedules.task({
  id: 'adopt-board-only',
  cron: '0 6 * * *',
  machine: 'medium-1x',
  maxDuration: 3600,
  queue: { concurrencyLimit: 1 },
  run: async () =>
    guarded('adopt-board-only', async (db) => {
      const revived = await reviveBoardOnly(db, { limit: 400, concurrency: 6, maxMs: 25 * 60_000, log })
      const resolved = await resolvePlaceholderDomains(db, { limit: 300, concurrency: 4, maxMs: 20 * 60_000, log })
      logger.info('Board-only companies', { revived, resolved })
      return { revived, resolved }
    }),
})

/** Labels active companies that have no industry yet. Cheap and self-limiting: it only touches unlabeled rows. */
export const backfillIndustriesTask = schedules.task({
  id: 'backfill-industries',
  cron: '45 */6 * * *',
  machine: 'small-1x',
  maxDuration: 1800,
  queue: { concurrencyLimit: 1 },
  run: async () => {
    const usage = trackUsage(fastModelId())
    const result = await guarded('backfill-industries', (db) => backfillIndustries(db, { limit: 400, maxMs: 25 * 60_000, log }))
    const model = usage()
    if (model.calls) logger.info('Industry model usage', { ...model })
    return model.calls ? { ...result, model } : result
  },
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
