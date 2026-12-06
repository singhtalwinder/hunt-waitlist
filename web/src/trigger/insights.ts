import { logger, schedules, task } from '@trigger.dev/sdk'
import { fetchSnapshot, loadExcludedCompanyIds, loadRates, writeDailySnapshot } from '@/lib/insights/data'
import { REPORT_COUNTRY } from '@/lib/insights/scope'
import { generateReport } from '@/lib/insights/generate'
import { isInsightKind, latestComplete, parsePeriodKey, type InsightKind } from '@/lib/insights/periods'
import { createServiceClient } from '@/lib/supabase/service'

/**
 * 00:10 UTC every day: store the stock of open roles per scope (all, role family, country, industry, seniority,
 * workplace), limited to the report country (the US) in insight_daily. The stock on a given day cannot be rebuilt later because jobs close, so this is
 * the only source for "open roles over time" charts and the per-role trend pages. Idempotent per UTC day.
 */
export const insightsSnapshot = schedules.task({
  id: 'insights-snapshot',
  cron: '10 0 * * *',
  maxDuration: 300,
  run: async (payload) => {
    const db = createServiceClient()
    const [rates, exclude] = await Promise.all([loadRates(), loadExcludedCompanyIds(db)])
    const rows = await fetchSnapshot(db, rates, exclude, REPORT_COUNTRY)
    // The snapshot describes the moment it runs, which is the start of the scheduled day.
    const day = new Date(Date.UTC(payload.timestamp.getUTCFullYear(), payload.timestamp.getUTCMonth(), payload.timestamp.getUTCDate()))
    const written = await writeDailySnapshot(db, day, rows)
    const all = rows.find((r) => r.scope_type === 'all')
    logger.info('Wrote insight snapshot', { day: day.toISOString().slice(0, 10), written, openRoles: all?.metrics.open_roles })
    return { day: day.toISOString().slice(0, 10), written }
  },
})

/**
 * Builds the report for the most recent complete period of `kind`, stores it as a draft and emails the copy-ready
 * post and graphics. The period comes from the scheduled time, not "now", so a retry rebuilds the same report.
 * A report that already exists is kept, so numbers somebody has seen never change; an admin can regenerate a draft.
 */
async function run(kind: InsightKind, scheduled: Date) {
  const period = latestComplete(kind, scheduled)
  const result = await generateReport(createServiceClient(), period, { notify: true, now: scheduled })
  if (result.status === 'skipped') {
    logger.warn('Insights report skipped', { kind, period: period.key, reason: result.reason })
    return { kind, period: period.key, saved: false, reason: result.reason }
  }
  logger.info('Insights report ready', { kind, period: period.key, created: result.created, emailed: result.emailed, emailReason: result.emailReason })
  return { kind, period: period.key, saved: true, created: result.created, emailed: result.emailed, emailReason: result.emailReason }
}

/** 06:30 UTC: one X post about yesterday, following the weekday theme. No page: daily figures are too noisy to publish. */
export const insightsDaily = schedules.task({
  id: 'insights-daily',
  cron: '30 6 * * *',
  maxDuration: 600,
  run: (payload) => run('daily', payload.timestamp),
})

/** Monday 07:00 UTC: the Hiring Pulse for the week that ended on Sunday. */
export const insightsWeekly = schedules.task({
  id: 'insights-weekly',
  cron: '0 7 * * 1',
  maxDuration: 900,
  run: (payload) => run('weekly', payload.timestamp),
})

/** 08:00 UTC on the 1st: last month's report. */
export const insightsMonthly = schedules.task({
  id: 'insights-monthly',
  cron: '0 8 1 * *',
  maxDuration: 900,
  run: (payload) => run('monthly', payload.timestamp),
})

/** 08:30 UTC on the 1st of January, April, July and October: last quarter's report. */
export const insightsQuarterly = schedules.task({
  id: 'insights-quarterly',
  cron: '30 8 1 1,4,7,10 *',
  maxDuration: 900,
  run: (payload) => run('quarterly', payload.timestamp),
})

/** 09:00 UTC on 1 January: last year's report. */
export const insightsYearly = schedules.task({
  id: 'insights-yearly',
  cron: '0 9 1 1 *',
  maxDuration: 900,
  run: (payload) => run('yearly', payload.timestamp),
})

/**
 * On demand, from /admin/insights: build (or rebuild) the report for one period. `overwrite` replaces an unpublished
 * draft; a published report is never touched. Emails the draft unless `notify` is false.
 */
export const insightsGenerate = task({
  id: 'insights-generate',
  maxDuration: 900,
  run: async (payload: { kind: string; key: string; overwrite?: boolean; notify?: boolean }) => {
    if (!isInsightKind(payload.kind)) throw new Error(`Unknown kind ${payload.kind}`)
    const period = parsePeriodKey(payload.kind, payload.key)
    if (!period) throw new Error(`Invalid ${payload.kind} period ${payload.key}`)
    const result = await generateReport(createServiceClient(), period, { overwrite: payload.overwrite, notify: payload.notify ?? true })
    if (result.status === 'skipped') return { saved: false, reason: result.reason }
    return { saved: true, created: result.created, emailed: result.emailed, emailReason: result.emailReason }
  },
})
