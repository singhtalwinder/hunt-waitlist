import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/db/database.types'
import { siteUrl } from '@/lib/env'
import { postEmailConfigured, sendPostEmail } from '@/lib/social/send'
import { loadExcludedCompanyIds, loadRates } from './data'
import { insightsEmail } from './email'
import type { InsightKind, Period } from './periods'
import { buildReport } from './report'
import type { ReportRow } from './report-types'
import { recentFindings, saveReport } from './store'

type Db = SupabaseClient<Database>

/** A report with fewer findings than this is not worth sending: the data was too thin. */
const MIN_FINDINGS: Record<InsightKind, number> = { daily: 1, weekly: 3, monthly: 4, quarterly: 4, yearly: 4 }

export function draftRecipients(): string[] {
  return (process.env.TWEET_EMAIL || process.env.ALERT_EMAIL || '')
    .split(',')
    .map((e) => e.trim())
    .filter(Boolean)
}

export type GenerateResult =
  | { status: 'saved'; row: ReportRow; created: boolean; emailed: boolean; emailReason?: string }
  | { status: 'skipped'; reason: string }

export interface GenerateOptions {
  /** Replace an unpublished draft (an admin regenerating it). Published reports are never replaced. */
  overwrite?: boolean
  /** Email the draft. Off for previews. */
  notify?: boolean
  now?: Date
}

/**
 * Builds, stores and (optionally) emails the report for one period. Safe to retry: an existing report is kept,
 * and the email carries an idempotency key per period, so a retried task never changes numbers or double-sends.
 */
export async function generateReport(db: Db, period: Period, o: GenerateOptions = {}): Promise<GenerateResult> {
  const [rates, exclude, recent] = await Promise.all([
    loadRates(),
    loadExcludedCompanyIds(db),
    recentFindings(db, period.kind, period.key),
  ])
  const built = await buildReport({ db, period, rates, exclude, recent, siteUrl: siteUrl(), now: o.now })
  const { payload } = built
  if (payload.findings.length < MIN_FINDINGS[period.kind]) {
    return { status: 'skipped', reason: `only ${payload.findings.length} findings from ${payload.coverage.roles} roles` }
  }

  const { row, created } = await saveReport(db, payload, rates, { overwrite: o.overwrite })

  let emailed = false
  let emailReason: string | undefined
  if (o.notify && (created || o.overwrite)) {
    const to = draftRecipients()
    if (!to.length) emailReason = 'TWEET_EMAIL / ALERT_EMAIL not set'
    else if (!postEmailConfigured()) emailReason = 'TWEET_RESEND_API_KEY not set'
    else {
      const base = siteUrl()
      const email = insightsEmail(row.payload, {
        siteUrl: base,
        adminUrl: `${base.replace(/\/$/, '')}/admin/insights/${row.kind}/${row.period_key}`,
        published: row.status === 'published',
      })
      // A regenerated draft is a different set of numbers, so it gets its own key.
      const key = `insights:${row.kind}:${row.period_key}${o.overwrite && !created ? `:${row.updated_at}` : ''}`
      const sent = await sendPostEmail({ to, ...email, idempotencyKey: key })
      if (!sent.sent) throw new Error(`Insights draft email failed: ${sent.reason}`)
      emailed = true
    }
  }
  return { status: 'saved', row, created, emailed, emailReason }
}
