import type { ServiceClient } from '@/lib/supabase/service'

export interface RunStat {
  method: string
  total: number
  ok: number
  soft: number
  failed: number
  top_error: string | null
}

export interface Alert {
  /** Stable key used to dedupe repeat alerts. */
  key: string
  title: string
  detail: string
}

export const FAILURE_RATE_THRESHOLD = 0.2
export const MIN_RUNS_FOR_RATE = 20
export const MIN_RUNS_FOR_METHOD_DOWN = 5
export const ENRICH_BACKLOG_THRESHOLD = 5000

/**
 * Pure: decides which system-wide problems deserve an immediate alert. Single-company failures
 * never alert; they show up in the daily digest and the admin area instead.
 */
export function evaluateHealth(input: {
  stats: RunStat[]
  activeCompanies: number
  unenrichedJobs: number
  windowHours: number
}): Alert[] {
  const alerts: Alert[] = []
  const total = input.stats.reduce((s, r) => s + r.total, 0)
  const failed = input.stats.reduce((s, r) => s + r.failed, 0)

  if (input.activeCompanies > 0 && total === 0) {
    alerts.push({
      key: 'scheduler-stalled',
      title: 'No scrapes have run',
      detail: `${input.activeCompanies} active companies but zero scrape runs in the last ${input.windowHours}h. Check the scrape-due schedule in Trigger.dev.`,
    })
  }

  if (total >= MIN_RUNS_FOR_RATE && failed / total > FAILURE_RATE_THRESHOLD) {
    alerts.push({
      key: 'failure-rate',
      title: `${Math.round((failed / total) * 100)}% of scrapes are failing`,
      detail: `${failed} of ${total} runs failed in the last ${input.windowHours}h. Worst: ${input.stats
        .filter((s) => s.failed)
        .sort((a, b) => b.failed - a.failed)
        .slice(0, 3)
        .map((s) => `${s.method} (${s.failed}/${s.total}, mostly ${s.top_error ?? 'unknown'})`)
        .join(', ')}.`,
    })
  }

  for (const s of input.stats) {
    if (s.method === 'none') continue
    if (s.total >= MIN_RUNS_FOR_METHOD_DOWN && s.ok === 0 && s.failed > 0) {
      alerts.push({
        key: `method-down:${s.method}`,
        title: `Every ${s.method} scrape is failing`,
        detail: `${s.failed} of ${s.total} ${s.method} runs failed in the last ${input.windowHours}h (mostly ${s.top_error ?? 'unknown'}). The ${s.method} API or our adapter likely changed.`,
      })
    }
  }

  if (input.unenrichedJobs > ENRICH_BACKLOG_THRESHOLD) {
    alerts.push({
      key: 'enrich-backlog',
      title: 'Enrichment is falling behind',
      detail: `${input.unenrichedJobs} jobs are waiting for enrichment. Check the enrich-jobs task and the AI provider quota.`,
    })
  }
  return alerts
}

/** True if this alert hasn't fired within the cooldown; records the firing either way it's allowed. */
export async function claimAlert(db: ServiceClient, key: string, cooldownHours = 6): Promise<boolean> {
  const { data: existing } = await db.from('alert_log').select('last_sent_at, count').eq('key', key).maybeSingle()
  if (existing && Date.now() - new Date(existing.last_sent_at).getTime() < cooldownHours * 3600_000) return false
  await db.from('alert_log').upsert({ key, last_sent_at: new Date().toISOString(), count: (existing?.count ?? 0) + 1 })
  return true
}
