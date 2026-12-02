import * as Sentry from '@sentry/node'
import { logger, schedules } from '@trigger.dev/sdk'
import { claimAlert, evaluateHealth, type RunStat } from '@/lib/alerts'
import { emailLayout, escapeHtml } from '@/lib/email/layout'
import { sendEmail } from '@/lib/email/send'
import { siteUrl } from '@/lib/env'
import { createServiceClient } from '@/lib/supabase/service'

const WINDOW_HOURS = 2

function alertRecipients(): string[] {
  return (process.env.ALERT_EMAIL ?? '')
    .split(',')
    .map((e) => e.trim())
    .filter(Boolean)
}

/** Immediate alerts for system-wide problems, deduped so a long outage emails every 6 hours, not every 30 minutes. */
export const healthCheck = schedules.task({
  id: 'health-check',
  cron: '*/30 * * * *',
  maxDuration: 120,
  run: async () => {
    const db = createServiceClient()
    const since = new Date(Date.now() - WINDOW_HOURS * 3600_000).toISOString()
    const [{ data: stats, error }, { count: activeCompanies }, { count: unenrichedJobs }] = await Promise.all([
      db.rpc('run_stats', { p_since: since }),
      db.from('companies').select('id', { count: 'exact', head: true }).eq('status', 'active').neq('health', 'paused'),
      db.from('jobs').select('id', { count: 'exact', head: true }).is('enriched_at', null).neq('status', 'closed'),
    ])
    if (error) throw error

    const alerts = evaluateHealth({
      stats: (stats ?? []) as RunStat[],
      activeCompanies: activeCompanies ?? 0,
      unenrichedJobs: unenrichedJobs ?? 0,
      windowHours: WINDOW_HOURS,
    })
    const fired: string[] = []
    for (const alert of alerts) {
      if (!(await claimAlert(db, alert.key))) continue
      fired.push(alert.key)
      Sentry.captureMessage(`[hunt] ${alert.title}`, { level: 'error', tags: { alert: alert.key }, extra: { detail: alert.detail } })
      const to = alertRecipients()
      if (to.length) {
        await sendEmail({
          to,
          subject: `🚨 Hunt: ${alert.title}`,
          text: `${alert.detail}\n\n${siteUrl()}/admin`,
          html: emailLayout({
            preheader: alert.detail,
            body: `<h2 style="margin:0 0 8px;font-size:18px;">${escapeHtml(alert.title)}</h2><p style="margin:0 0 16px;line-height:1.6;color:#44403c;">${escapeHtml(alert.detail)}</p><a href="${siteUrl()}/admin" style="color:#FF4500;">Open admin →</a>`,
          }),
          idempotencyKey: `alert:${alert.key}:${Math.floor(Date.now() / 3600_000)}`,
          track: { candidateId: 'ops', kind: 'health' },
        })
      }
    }
    if (fired.length) await Sentry.flush(2000)
    logger.info('Health check', { alerts: alerts.map((a) => a.key), fired })
    return { alerts: alerts.map((a) => a.key), fired }
  },
})

type Overview = Record<string, number | Record<string, number>>

/** A morning summary of the engine, so slow degradation is noticed before it becomes an outage. */
export const healthDigest = schedules.task({
  id: 'health-digest',
  cron: '0 7 * * *',
  maxDuration: 120,
  run: async () => {
    const to = alertRecipients()
    if (!to.length) return { sent: false, reason: 'ALERT_EMAIL not set' }
    const db = createServiceClient()
    const since = new Date(Date.now() - 864e5).toISOString()
    const [{ data: overview }, { data: stats }, { data: broken }, { count: reviewQueue }] = await Promise.all([
      db.rpc('admin_overview'),
      db.rpc('run_stats', { p_since: since }),
      db
        .from('companies')
        .select('id, name, health, consecutive_failures, review_reason')
        .eq('status', 'active')
        .in('health', ['broken', 'paused'])
        .order('consecutive_failures', { ascending: false })
        .limit(10),
      db.from('companies').select('id', { count: 'exact', head: true }).eq('status', 'candidate').not('evaluated_at', 'is', null),
    ])
    const o = (overview ?? {}) as Overview
    const rows = ((stats ?? []) as RunStat[]).map((s) => ({ ...s, rate: s.total ? Math.round((s.ok / s.total) * 100) : 0 }))
    const total = rows.reduce((a, r) => a + r.total, 0)
    const ok = rows.reduce((a, r) => a + r.ok, 0)
    const health = (o.companies_by_health ?? {}) as Record<string, number>
    const headline = `${total ? Math.round((ok / total) * 100) : 0}% scrape success · +${o.jobs_new_24h ?? 0} jobs · ${health.broken ?? 0} broken`

    const td = 'padding:6px 8px;border-bottom:1px solid #f0efed;font-size:13px;'
    const table = rows.length
      ? `<table style="width:100%;border-collapse:collapse;margin:8px 0 20px;"><tr>${['Method', 'Runs', 'Success', 'Top error'].map((h) => `<th style="${td}text-align:left;color:#78716c;font-weight:600;">${h}</th>`).join('')}</tr>${rows
          .map(
            (r) =>
              `<tr><td style="${td}">${escapeHtml(r.method)}</td><td style="${td}">${r.total}</td><td style="${td}color:${r.rate < 80 ? '#dc2626' : '#111'}">${r.rate}%</td><td style="${td}color:#78716c">${escapeHtml(r.top_error ?? '')}</td></tr>`,
          )
          .join('')}</table>`
      : '<p style="color:#dc2626">No scrape runs in the last 24 hours.</p>'
    const brokenList = broken?.length
      ? `<h3 style="font-size:14px;margin:0 0 6px;">Needs attention</h3><ul style="margin:0 0 16px;padding-left:18px;font-size:13px;line-height:1.7;">${broken
          .map((c) => `<li><a href="${siteUrl()}/admin/companies/${c.id}" style="color:#111;">${escapeHtml(c.name)}</a>: ${c.health}, ${c.consecutive_failures} failures in a row</li>`)
          .join('')}</ul>`
      : ''

    const body = `<h2 style="margin:0 0 4px;font-size:18px;">Daily engine report</h2>
<p style="margin:0 0 16px;color:#57534e;font-size:14px;">${escapeHtml(headline)}</p>
<p style="margin:0 0 4px;font-size:13px;color:#44403c;">${o.companies_active ?? 0} active companies · ${o.jobs_active_in_region ?? 0} matchable jobs · ${o.jobs_closed_24h ?? 0} closed today · ${o.quarantine_open ?? 0} quarantined rows · ${reviewQueue ?? 0} companies to review</p>
${table}${brokenList}<a href="${siteUrl()}/admin" style="color:#FF4500;font-size:14px;">Open admin →</a>`

    const result = await sendEmail({
      to,
      subject: `Hunt daily: ${headline}`,
      text: `${headline}\n\n${rows.map((r) => `${r.method}: ${r.rate}% of ${r.total}`).join('\n')}\n\n${siteUrl()}/admin`,
      html: emailLayout({ preheader: headline, body }),
      idempotencyKey: `health-digest:${new Date().toISOString().slice(0, 10)}`,
      track: { candidateId: 'ops', kind: 'health' },
    })
    return result
  },
})
