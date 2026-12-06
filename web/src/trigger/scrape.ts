import { logger, schedules, schemaTask, tasks } from '@trigger.dev/sdk'
import { z } from 'zod'
import { fastModelId } from '@/lib/ai/models'
import { trackUsage } from '@/lib/ai/telemetry'
import { chunk } from '@/lib/db/paginate'
import { isDryRun } from '@/lib/env'
import { closeBrowser } from '@/lib/engine/browser'
import { BLOCKED_RETRY_HOURS } from '@/lib/engine/health'
import { mapLimit } from '@/lib/engine/http'
import { InfraError, scrapeCompany, type ScrapeOutcome } from '@/lib/engine/scrape'
import { isAtsMethod, needsBrowser } from '@/lib/engine/types'
import { createServiceClient } from '@/lib/supabase/service'
import type { detectSource } from './detect'
import { browserLimit } from './limits'

// Sized for a small database (60 connections, one jobs table with vectors). Scrapes were averaging ~100s each
// against it, so 25-company batches overran their time limit and their leases (90 min) held companies unscraped.
// Fewer, smaller batches finish inside the limit and leave the database room for everything else. 450 every 15 minutes
// (about 43,000 a day) covers wanted employers every 6 hours and the rest every 3 days (see `scrapeIntervalHours`).
const CLAIM_LIMIT = 450
const BATCH_SIZE = 10
const SCRAPES_IN_FLIGHT_PER_BATCH = 4

/**
 * Workday's WAF works per client IP across every tenant, so its companies are scraped one at a time with a
 * jittered pause between them, instead of firing several first requests at once from the same address.
 */
const PACED_METHODS: ReadonlySet<string> = new Set(['workday'])
const PACE_MIN_MS = 1500
const PACE_JITTER_MS = 2500

/**
 * Employers whose job list is far bigger than a normal board (Amazon reads about 20,000 postings with their
 * descriptions, then diffs and writes them), which runs a 0.5 GB machine out of memory. They get a larger one.
 */
const HEAVY_METHODS: ReadonlySet<string> = new Set(['amazon'])

/** 15-minute slot, so a retried or overlapping schedule never double-dispatches the same company. */
function slot(): string {
  return String(Math.floor(Date.now() / (15 * 60_000)))
}

async function scrapeMany(companyIds: string[], dryRun: boolean, batchId: string, runId: string, method?: string) {
  const db = createServiceClient()
  const paced = !!method && PACED_METHODS.has(method)
  // Once a shared ATS host blocks us, every other company in the batch would get the same answer.
  let hostBlocked = false
  let started = 0
  const skipped: string[] = []
  const settled = await mapLimit(companyIds, paced ? 1 : SCRAPES_IN_FLIGHT_PER_BATCH, async (companyId) => {
    if (hostBlocked) {
      skipped.push(companyId)
      return null
    }
    if (paced && started++ > 0) await new Promise((r) => setTimeout(r, PACE_MIN_MS + Math.random() * PACE_JITTER_MS))
    let outcome: ScrapeOutcome
    try {
      outcome = await scrapeCompany(db, companyId, { dryRun, batchId, triggerRunId: runId })
    } catch (err) {
      // One database hiccup gets one more try; after that the lease expires and the company is reclaimed.
      if (!(err instanceof InfraError)) throw err
      await new Promise((r) => setTimeout(r, 2000))
      outcome = await scrapeCompany(db, companyId, { dryRun, batchId, triggerRunId: runId })
    }
    if (outcome.errorClass === 'blocked' && isAtsMethod(outcome.method)) hostBlocked = true
    return outcome
  })
  if (skipped.length) {
    logger.warn('ATS host blocked this IP; skipping the rest of the batch', { method, skipped: skipped.length })
    if (!dryRun) {
      const retryAt = new Date(Date.now() + BLOCKED_RETRY_HOURS * 3600_000).toISOString()
      await db.from('companies').update({ next_scrape_at: retryAt }).in('id', skipped)
    }
  }
  const outcomes: ScrapeOutcome[] = []
  let infraFailures = 0
  for (const [i, s] of settled.entries()) {
    if (s.status === 'fulfilled') {
      if (s.value) outcomes.push(s.value)
    } else {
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
  concurrency: { perKey: 2, total: 6 },
  maxDuration: 1800,
  run: async ({ companyIds, method, dryRun }, { ctx }) => {
    const usage = trackUsage(fastModelId())
    const result = await scrapeMany(companyIds, dryRun ?? isDryRun(), `${method}:${ctx.run.id}`, ctx.run.id, method)
    logger.info('Batch finished', { method, ...result.summary, redetect: result.redetect })
    const model = usage()
    if (model.calls) logger.info('Scrape model usage', { ...model })
    return { method, summary: result.summary, redetect: result.redetect, infraFailures: result.infraFailures, ...(model.calls ? { model } : {}) }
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
    const usage = trackUsage(fastModelId())
    try {
      const { outcomes } = await scrapeMany([companyId], dryRun ?? isDryRun(), `browser:${ctx.run.id}`, ctx.run.id)
      return outcomes[0]
    } finally {
      await closeBrowser()
      const model = usage()
      if (model.calls) logger.info('Scrape model usage', { ...model })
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
      options: {
        concurrencyKey: method,
        idempotencyKey: `scrape-batch:${method}:${key}:${i}`,
        idempotencyKeyTTL: '1h',
        ...(HEAVY_METHODS.has(method) ? { machine: 'medium-1x' as const } : {}),
      },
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
