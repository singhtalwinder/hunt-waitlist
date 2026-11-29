import { logger, schedules, schemaTask, tasks } from '@trigger.dev/sdk'
import { z } from 'zod'
import { chunk } from '@/lib/db/paginate'
import { isDryRun } from '@/lib/env'
import { closeBrowser } from '@/lib/engine/browser'
import { mapLimit } from '@/lib/engine/http'
import { InfraError, scrapeCompany, type ScrapeOutcome } from '@/lib/engine/scrape'
import { needsBrowser } from '@/lib/engine/types'
import { createServiceClient } from '@/lib/supabase/service'
import type { detectSource } from './detect'
import { browserLimit } from './limits'

const CLAIM_LIMIT = 500
const BATCH_SIZE = 25
const SCRAPES_IN_FLIGHT_PER_BATCH = 5

/** 15-minute slot, so a retried or overlapping schedule never double-dispatches the same company. */
function slot(): string {
  return String(Math.floor(Date.now() / (15 * 60_000)))
}

async function scrapeMany(companyIds: string[], dryRun: boolean, batchId: string, runId: string) {
  const db = createServiceClient()
  const settled = await mapLimit(companyIds, SCRAPES_IN_FLIGHT_PER_BATCH, async (companyId) => {
    try {
      return await scrapeCompany(db, companyId, { dryRun, batchId, triggerRunId: runId })
    } catch (err) {
      // One database hiccup gets one more try; after that the lease expires and the company is reclaimed.
      if (!(err instanceof InfraError)) throw err
      await new Promise((r) => setTimeout(r, 2000))
      return scrapeCompany(db, companyId, { dryRun, batchId, triggerRunId: runId })
    }
  })
  const outcomes: ScrapeOutcome[] = []
  let infraFailures = 0
  for (const [i, s] of settled.entries()) {
    if (s.status === 'fulfilled') outcomes.push(s.value)
    else {
      infraFailures += 1
      logger.error('Scrape could not be recorded', { companyId: companyIds[i], error: String(s.reason) })
    }
  }
  const redetect = outcomes.filter((o) => o.needsRedetect).map((o) => o.companyId)
  if (redetect.length && !dryRun) {
    await tasks.batchTrigger<typeof detectSource>(
      'detect-source',
      redetect.map((companyId) => ({
        payload: { companyId, reason: 'broken' as const },
        options: { idempotencyKey: `detect:${companyId}`, idempotencyKeyTTL: '12h' },
      })),
    )
  }
  const summary = outcomes.reduce<Record<string, number>>((acc, o) => {
    acc[o.wouldBe] = (acc[o.wouldBe] ?? 0) + 1
    return acc
  }, {})
  if (infraFailures === companyIds.length) throw new Error(`All ${companyIds.length} scrapes failed to record`)
  return { summary, redetect: redetect.length, infraFailures, outcomes }
}

/** A batch of companies on the same ATS. The concurrency key keeps each ATS host to a couple of batches at once. */
export const scrapeBatch = schemaTask({
  id: 'scrape-batch',
  schema: z.object({ companyIds: z.array(z.string().uuid()).min(1).max(100), method: z.string(), dryRun: z.boolean().optional() }),
  machine: 'small-1x',
  concurrency: { perKey: 2, total: 12 },
  maxDuration: 900,
  run: async ({ companyIds, method, dryRun }, { ctx }) => {
    const result = await scrapeMany(companyIds, dryRun ?? isDryRun(), `${method}:${ctx.run.id}`, ctx.run.id)
    logger.info('Batch finished', { method, ...result.summary, redetect: result.redetect })
    return { method, summary: result.summary, redetect: result.redetect, infraFailures: result.infraFailures }
  },
})

/** One company over plain HTTP (ATS APIs, JSON-LD, HTML, sitemap). Used for manual re-runs. */
export const scrapeCompanyTask = schemaTask({
  id: 'scrape-company',
  schema: z.object({ companyId: z.string().uuid(), dryRun: z.boolean().optional() }),
  machine: 'small-1x',
  maxDuration: 600,
  run: async ({ companyId, dryRun }, { ctx }) => {
    const { outcomes } = await scrapeMany([companyId], dryRun ?? isDryRun(), `manual:${ctx.run.id}`, ctx.run.id)
    return outcomes[0]
  },
})

/** Companies whose recipe needs headless Chromium (or Chromium plus a model). */
export const browserScrape = schemaTask({
  id: 'browser-scrape',
  schema: z.object({ companyId: z.string().uuid(), dryRun: z.boolean().optional() }),
  machine: 'medium-1x',
  concurrency: browserLimit,
  maxDuration: 600,
  run: async ({ companyId, dryRun }, { ctx }) => {
    try {
      const { outcomes } = await scrapeMany([companyId], dryRun ?? isDryRun(), `browser:${ctx.run.id}`, ctx.run.id)
      return outcomes[0]
    } finally {
      await closeBrowser()
    }
  },
})

async function dispatchDue(opts: { dryRun?: boolean; limit?: number; key?: string } = {}) {
  const db = createServiceClient()
  const { data, error } = await db.rpc('claim_due_companies', { p_limit: opts.limit ?? CLAIM_LIMIT })
  if (error) throw error
  if (!data?.length) return { claimed: 0, batches: 0, browser: 0, undetected: 0 }

  const dryRun = opts.dryRun ?? isDryRun()
  const key = opts.key ?? slot()
  const byMethod = new Map<string, string[]>()
  const browser: string[] = []
  const undetected: string[] = []
  for (const { company_id, method } of data) {
    if (!method) undetected.push(company_id)
    else if (needsBrowser(method)) browser.push(company_id)
    else byMethod.set(method, [...(byMethod.get(method) ?? []), company_id])
  }

  const batchItems = [...byMethod.entries()].flatMap(([method, ids]) =>
    chunk(ids, BATCH_SIZE).map((companyIds, i) => ({
      payload: { companyIds, method, dryRun },
      options: { concurrencyKey: method, idempotencyKey: `scrape-batch:${method}:${key}:${i}`, idempotencyKeyTTL: '1h' },
    })),
  )
  for (const items of chunk(batchItems, 500)) await scrapeBatch.batchTrigger(items)

  for (const ids of chunk(browser, 500)) {
    await browserScrape.batchTrigger(
      ids.map((companyId) => ({
        payload: { companyId, dryRun },
        options: { idempotencyKey: `browser-scrape:${companyId}:${key}`, idempotencyKeyTTL: '1h' },
      })),
    )
  }
  for (const ids of chunk(undetected, 500)) {
    await tasks.batchTrigger<typeof detectSource>(
      'detect-source',
      ids.map((companyId) => ({
        payload: { companyId, reason: 'missing' as const },
        options: { idempotencyKey: `detect:${companyId}`, idempotencyKeyTTL: '12h' },
      })),
    )
  }
  const counts = { claimed: data.length, batches: batchItems.length, browser: browser.length, undetected: undetected.length }
  logger.info('Dispatched due companies', counts)
  return counts
}

/** Leases every company that is due and fans the work out by method. */
export const scrapeDue = schedules.task({
  id: 'scrape-due',
  cron: '*/15 * * * *',
  maxDuration: 300,
  run: async () => dispatchDue(),
})

/** Manual catch-up: mark never-scraped companies due and dispatch real (non-dry-run) scrapes. */
export const scrapeNow = schemaTask({
  id: 'scrape-now',
  schema: z.object({
    dryRun: z.boolean().optional(),
    markNeverScraped: z.boolean().optional(),
  }),
  maxDuration: 300,
  run: async ({ dryRun, markNeverScraped }) => {
    const db = createServiceClient()
    if (markNeverScraped) {
      await db
        .from('companies')
        .update({ next_scrape_at: new Date().toISOString() })
        .eq('status', 'active')
        .is('last_scraped_at', null)
    }
    const parts = []
    let claimed = 0
    for (let pass = 0; pass < 4; pass++) {
      const result = await dispatchDue({ dryRun: dryRun ?? false, key: `${slot()}:now${pass}` })
      claimed += result.claimed
      parts.push(result)
      if (!result.claimed) break
    }
    return { claimed, parts }
  },
})
