/**
 * Catch-up jobs for data that predates the industry and role-family changes. Written for a busy
 * database: small pages, a pause between batches, and an early stop when the database stops answering.
 */
import { chunk } from '@/lib/db/paginate'
import type { ServiceClient } from '@/lib/supabase/service'
import { roleFamilyFromTitle } from '../classify'
import { mapLimit } from '../http'
import { classifyIndustry } from '../industry'
import type { Log } from './run'

const noop: Log = () => undefined
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

/** True when the database answers a trivial query quickly. Scheduled work skips a run rather than pile onto a struggling instance. */
export async function databaseHealthy(db: ServiceClient, timeoutMs = 10_000): Promise<boolean> {
  let timer: NodeJS.Timeout | undefined
  const timeout = new Promise<false>((resolve) => {
    timer = setTimeout(() => resolve(false), timeoutMs)
  })
  try {
    const probe = Promise.resolve(db.from('companies').select('id').limit(1)).then(({ error }) => !error)
    return await Promise.race([probe, timeout])
  } catch {
    return false
  } finally {
    if (timer) clearTimeout(timer)
  }
}

export interface IndustryBackfillReport {
  labeled: number
  skipped: number
  checked: number
  stoppedEarly: boolean
}

/** Labels active companies that have no industry, from their job titles and departments. */
export async function backfillIndustries(db: ServiceClient, options: { limit?: number; concurrency?: number; maxMs?: number; log?: Log } = {}): Promise<IndustryBackfillReport> {
  const log = options.log ?? noop
  const started = Date.now()
  const { data: companies, error } = await db
    .from('companies')
    .select('id, name, domain')
    .eq('status', 'active')
    .is('industry', null)
    .order('active_job_count', { ascending: false })
    .limit(options.limit ?? 500)
  if (error) throw error

  const report: IndustryBackfillReport = { labeled: 0, skipped: 0, checked: 0, stoppedEarly: false }
  let failures = 0
  await mapLimit(companies ?? [], options.concurrency ?? 3, async (c) => {
    if (report.stoppedEarly) return
    if (options.maxMs && Date.now() - started > options.maxMs) {
      report.stoppedEarly = true
      return
    }
    try {
      const { data: jobs, error: jobsError } = await db.from('jobs').select('title, department').eq('company_id', c.id).eq('status', 'active').limit(80)
      if (jobsError) throw jobsError
      const titles = (jobs ?? []).map((j) => j.title)
      const departments = (jobs ?? []).flatMap((j) => (j.department ? [j.department] : []))
      const industry = await classifyIndustry({ name: c.name, domain: c.domain, titles, departments }, { useLlm: titles.length < 5 })
      report.checked += 1
      if (!industry) {
        report.skipped += 1
        return
      }
      const { error: updateError } = await db.from('companies').update({ industry }).eq('id', c.id)
      if (updateError) throw updateError
      report.labeled += 1
    } catch (err) {
      failures += 1
      log(`industry ${c.domain} failed: ${String((err as Error).message ?? err).slice(0, 200)}`)
      // A run of failures means the database is struggling: stop and let the next run pick up.
      if (failures >= 8) report.stoppedEarly = true
    }
    if (report.checked % 50 === 0 && report.checked > 0) log(`  industries ${report.checked}/${companies?.length ?? 0} · labeled ${report.labeled}`)
  })
  log(`industries: labeled ${report.labeled}, skipped ${report.skipped}, checked ${report.checked}${report.stoppedEarly ? ' (stopped early)' : ''}`)
  return report
}

export interface FamilyBackfillReport {
  checked: number
  updated: number
  stoppedEarly: boolean
  /** Last job id handled; pass it back as `after` to resume. */
  lastId: string | null
}

/**
 * Re-runs the role family over active jobs with the current rules. Walks by primary key in small pages
 * (no sort or filter the database has to work for), writes only the rows that change, and can resume
 * from `after`.
 */
export async function backfillRoleFamilies(
  db: ServiceClient,
  options: { after?: string | null; pageSize?: number; maxMs?: number; pauseMs?: number; log?: Log } = {},
): Promise<FamilyBackfillReport> {
  const log = options.log ?? noop
  const pageSize = options.pageSize ?? 500
  const pauseMs = options.pauseMs ?? 500
  const started = Date.now()
  const report: FamilyBackfillReport = { checked: 0, updated: 0, stoppedEarly: false, lastId: options.after ?? null }
  let failures = 0

  for (;;) {
    if (options.maxMs && Date.now() - started > options.maxMs) {
      report.stoppedEarly = true
      break
    }
    let query = db.from('jobs').select('id, title, role_family').eq('status', 'active').order('id').limit(pageSize)
    if (report.lastId) query = query.gt('id', report.lastId)
    const { data, error } = await query
    if (error) {
      failures += 1
      log(`families page failed: ${error.message}`)
      if (failures >= 5) {
        report.stoppedEarly = true
        break
      }
      await sleep(5000 * failures)
      continue
    }
    failures = 0
    if (!data?.length) break

    const updates = data.flatMap((j) => {
      const family = roleFamilyFromTitle(j.title)
      return family !== j.role_family ? [{ id: j.id, role_family: family }] : []
    })
    for (const part of chunk(updates, 20)) {
      await mapLimit(part, 4, async (u) => {
        const { error: updateError } = await db.from('jobs').update({ role_family: u.role_family }).eq('id', u.id)
        if (updateError) throw updateError
        report.updated += 1
      })
    }
    report.checked += data.length
    report.lastId = data[data.length - 1].id
    log(`  families checked ${report.checked} · updated ${report.updated}`)
    if (data.length < pageSize) break
    await sleep(pauseMs)
  }
  log(`families: checked ${report.checked}, updated ${report.updated}${report.stoppedEarly ? ` (stopped early; resume after ${report.lastId})` : ''}`)
  return report
}
