/**
 * Health check for the job history the scrape records (job_events, long_listed, job_lineage). Run it a day after the
 * scrape code deploys, and now and then after:
 *   npm run history:check
 *
 * It prints counts and flags the two things that would make the history untrustworthy:
 *   - flapping: a job with several events in the last day (a job taken down and reopened on every scrape)
 *   - Hunt's own age rule showing up as employer behaviour: reopened events whose reason is 'older_than_*'
 */
import { createServiceClient } from '../src/lib/supabase/service'

const db = createServiceClient()
const DAY = 864e5
const since = new Date(Date.now() - DAY).toISOString()

// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function count(table: 'job_events' | 'long_listed' | 'job_lineage', build: (q: any) => any = (q) => q): Promise<number> {
  const { count: n, error } = await build(db.from(table).select('*', { count: 'exact', head: true }))
  if (error) throw error
  return n ?? 0
}

const events = ['taken_down', 'reopened', 'date_changed', 'changed'] as const
console.log('job_events')
for (const e of events) {
  const total = await count('job_events', (q) => q.eq('event', e))
  const recent = await count('job_events', (q) => q.eq('event', e).gte('at', since))
  console.log(`  ${e.padEnd(13)} ${String(total).padStart(8)} total ${String(recent).padStart(7)} in the last 24h`)
}

// Recent events: group by job in memory (one day of events is small once the backfill is excluded).
const { data: recent, error } = await db.from('job_events').select('job_id, event, reason, detail').gte('at', since).limit(50000)
if (error) throw error
const perJob = new Map<string, number>()
let ageRuleReopens = 0
for (const r of recent ?? []) {
  perJob.set(r.job_id, (perJob.get(r.job_id) ?? 0) + 1)
  if (r.event === 'reopened' && typeof r.reason === 'string' && r.reason.startsWith('older_than_')) ageRuleReopens += 1
}
const flapping = [...perJob.entries()].filter(([, n]) => n >= 3)
console.log(`\nflapping jobs (3+ events in 24h): ${flapping.length}${flapping.length ? '  <- investigate' : ''}`)
for (const [id, n] of flapping.slice(0, 10)) console.log(`  ${id}  ${n} events`)
console.log(`age-rule reopens logged as employer behaviour: ${ageRuleReopens}${ageRuleReopens ? '  <- should be 0' : ''}`)

const dc = (recent ?? []).filter((r) => r.event === 'date_changed')
const byMethod = new Map<string, number>()
for (const r of dc) {
  const m = (r.detail as { method?: string } | null)?.method ?? 'unknown'
  byMethod.set(m, (byMethod.get(m) ?? 0) + 1)
}
if (byMethod.size) {
  console.log('\ndate_changed in the last 24h by source (a source with a huge count probably moves its date on every edit):')
  for (const [m, n] of [...byMethod.entries()].sort((a, b) => b[1] - a[1])) console.log(`  ${m.padEnd(16)} ${n}`)
}

console.log('\nlong_listed')
console.log(`  rows        ${await count('long_listed')}`)
console.log(`  ended       ${await count('long_listed', (q) => q.not('ended_at', 'is', null))}`)
console.log(`  seen in 24h ${await count('long_listed', (q) => q.gte('last_seen_at', since))}`)

console.log('\njob_lineage')
console.log(`  rows        ${await count('job_lineage')}`)
