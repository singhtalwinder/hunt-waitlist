'use server'

import { refresh } from 'next/cache'
import { requireAdmin } from '@/lib/auth'
import { ACTIONS, ENTITIES, type ActionId, type Entity } from '@/lib/admin/pipeline'
import { chunk, IN_FILTER_CHUNK, selectIn } from '@/lib/db/paginate'
import { createServiceClient, type ServiceClient } from '@/lib/supabase/service'
import { dispatchDetect, dispatchEnrichJobs, dispatchEvaluateNow, dispatchScrape, dispatchScrapeNow } from '@/lib/trigger/dispatch'
import type { ActionResult } from '../actions'

/** Most rows one click may touch. Past it the message says how many are left, so a slip can't rewrite the whole table. */
const MAX_ROWS = 500
/** Most individual Trigger runs one click starts (detection and scrapes are one run per company). */
const MAX_DISPATCH = 25
/** Jobs enriched by one Trigger run. */
const ENRICH_RUN = 200

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const FRONT_OF_QUEUE = '1970-01-01T00:00:00Z'

const ok = (message: string): ActionResult => ({ ok: true, message })
const fail = (message: string): ActionResult => ({ ok: false, message })
const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString()} ${n === 1 ? one : many}`
const triggerReady = () => !!process.env.TRIGGER_SECRET_KEY

function field(fd: FormData, name: string): string {
  return String(fd.get(name) ?? '').trim()
}

/** The rows an action is for: the ones ticked (or the one whose button was pressed), or everything matching the filter, up to the cap. */
async function targetIds(db: ServiceClient, entity: Entity, fd: FormData): Promise<{ ids: string[]; matching: number | null }> {
  if (field(fd, 'scope') !== 'matching') {
    const ids = [...new Set(fd.getAll('ids').map(String).filter((id) => UUID.test(id)))]
    return { ids: ids.slice(0, MAX_ROWS), matching: ids.length }
  }
  const view = entity === 'companies' ? 'admin_company_state' : 'admin_job_state'
  const bucket = field(fd, 'bucket')
  const reason = field(fd, 'reason')
  const q = field(fd, 'q').replace(/[%,()]/g, '')
  if (!bucket) throw new Error('Choose a status (live, pending, stuck…) before acting on everything that matches')
  let query = db.from(view).select('id', { count: 'exact' })
  query = query.eq('bucket', bucket)
  if (reason) query = query.eq('reason', reason)
  if (q) query = query.or(entity === 'companies' ? `name.ilike.%${q}%,domain.ilike.%${q}%` : `title.ilike.%${q}%,company_name.ilike.%${q}%`)
  const { data, count, error } = await query.limit(MAX_ROWS)
  if (error) throw error
  return { ids: (data ?? []).flatMap((r) => (r.id ? [r.id] : [])), matching: count }
}

/** Runs `update` for each chunk of ids and returns the ids that actually changed, so "0 eligible" is visible. */
async function updateIn(
  ids: string[],
  run: (part: string[]) => PromiseLike<{ data: { id: string }[] | null; error: { message: string } | null }>,
): Promise<string[]> {
  const changed: string[] = []
  for (const part of chunk(ids, IN_FILTER_CHUNK)) {
    const { data, error } = await run(part)
    if (error) throw new Error(error.message)
    changed.push(...(data ?? []).map((r) => r.id))
  }
  return changed
}

async function closeJobsOf(db: ServiceClient, companyIds: string[], reason: string): Promise<number> {
  let closed = 0
  for (const part of chunk(companyIds, IN_FILTER_CHUNK)) {
    const { data, error } = await db.from('jobs').select('id').in('company_id', part).neq('status', 'closed').limit(5000)
    if (error) throw new Error(error.message)
    for (const ids of chunk((data ?? []).map((r) => r.id), 500)) {
      const { data: n, error: closeError } = await db.rpc('close_jobs', { p_ids: ids, p_reason: reason })
      if (closeError) throw new Error(closeError.message)
      closed += n ?? 0
    }
  }
  return closed
}

async function runCompanyAction(db: ServiceClient, action: ActionId, ids: string[]): Promise<ActionResult> {
  const now = new Date().toISOString()
  const skipped = (n: number) => (n < ids.length ? ` (${plural(ids.length - n, 'row')} did not fit and were left alone)` : '')

  switch (action) {
    case 'approve': {
      const changed = await updateIn(ids, (part) =>
        db
          .from('companies')
          .update({ status: 'active', health: 'healthy', consecutive_failures: 0, review_reason: 'Approved by admin', evaluated_at: now, next_scrape_at: now })
          .in('id', part)
          .in('status', ['candidate', 'rejected'])
          .select('id'),
      )
      if (!changed.length) return fail('Nothing to approve: only candidates and rejected companies can be approved.')
      const withSource = new Set((await selectIn<{ company_id: string }>(changed, (part) => db.from('company_sources').select('company_id').in('company_id', part))).map((s) => s.company_id))
      const detect = changed.filter((id) => !withSource.has(id))
      let detecting = 0
      if (triggerReady()) for (const id of detect.slice(0, MAX_DISPATCH)) detecting += (await dispatchDetect(id).then(() => 1).catch(() => 0))
      return ok(`Approved ${plural(changed.length, 'company', 'companies')}${detect.length ? `; ${detecting} of ${detect.length} with no source are being detected` : ''}${skipped(changed.length)}`)
    }
    case 'reject': {
      const candidates = await updateIn(ids, (part) =>
        db.from('companies').update({ status: 'rejected', review_reason: 'Rejected by admin' }).in('id', part).eq('status', 'candidate').select('id'),
      )
      const live = await updateIn(ids, (part) =>
        db.from('companies').update({ status: 'rejected', review_reason: 'Rejected by admin' }).in('id', part).in('status', ['active', 'paused']).select('id'),
      )
      if (!candidates.length && !live.length) return fail('Nothing to reject.')
      const closed = live.length ? await closeJobsOf(db, live, 'company_rejected') : 0
      return ok(`Rejected ${plural(candidates.length + live.length, 'company', 'companies')}${closed ? `; closed ${plural(closed, 'job')}` : ''}`)
    }
    case 'requeue':
    case 'evaluate_first': {
      const first = action === 'evaluate_first'
      const changed = await updateIn(ids, (part) =>
        db
          .from('companies')
          .update({ status: 'candidate', evaluated_at: null, evaluation_claimed_at: null, evaluate_first: first })
          .in('id', part)
          .in('status', ['candidate', 'rejected'])
          .select('id'),
      )
      if (!changed.length) return fail('Nothing to queue: only candidates and rejected companies are evaluated.')
      let started = false
      if (first && triggerReady()) started = await dispatchEvaluateNow().then(() => true).catch(() => false)
      return ok(
        first
          ? `${plural(changed.length, 'company', 'companies')} moved to the front of the evaluation queue${started ? '; a run is starting' : '; the next hourly run takes them first'}${skipped(changed.length)}`
          : `${plural(changed.length, 'company', 'companies')} back on the evaluation queue${skipped(changed.length)}`,
      )
    }
    case 'redetect': {
      if (!triggerReady()) return fail('TRIGGER_SECRET_KEY is not set on this deployment')
      let queued = 0
      for (const id of ids.slice(0, MAX_DISPATCH)) queued += await dispatchDetect(id).then(() => 1).catch(() => 0)
      return ok(`Source detection queued for ${plural(queued, 'company', 'companies')}${ids.length > MAX_DISPATCH ? `; pick at most ${MAX_DISPATCH} at a time (${ids.length - MAX_DISPATCH} not queued)` : ''}`)
    }
    case 'scrape_now': {
      const changed = await updateIn(ids, (part) =>
        db.from('companies').update({ next_scrape_at: FRONT_OF_QUEUE }).in('id', part).eq('status', 'active').neq('health', 'paused').select('id'),
      )
      if (!changed.length) return fail('Nothing to scrape: only active companies that are not paused can be scraped (reset a paused one first).')
      if (!triggerReady()) return ok(`${plural(changed.length, 'company', 'companies')} moved to the front of the scrape queue; they run on the next scheduled tick`)
      if (changed.length <= MAX_DISPATCH) {
        const sources = await selectIn<{ company_id: string; method: string }>(changed, (part) => db.from('company_sources').select('company_id, method').in('company_id', part))
        const method = new Map(sources.map((s) => [s.company_id, s.method]))
        let queued = 0
        for (const id of changed) queued += await dispatchScrape(id, method.get(id) ?? null).then(() => 1).catch(() => 0)
        return ok(`Scrape started for ${plural(queued, 'company', 'companies')}`)
      }
      await dispatchScrapeNow({ markNeverScraped: false })
      return ok(`${plural(changed.length, 'company', 'companies')} moved to the front of the scrape queue and a scrape run is starting`)
    }
    case 'reactivate': {
      const changed = await updateIn(ids, (part) =>
        db
          .from('companies')
          .update({ status: 'active', health: 'healthy', consecutive_failures: 0, next_scrape_at: FRONT_OF_QUEUE })
          .in('id', part)
          .in('status', ['active', 'paused'])
          .select('id'),
      )
      if (!changed.length) return fail('Nothing to reactivate: only approved companies can be reset.')
      return ok(`${plural(changed.length, 'company', 'companies')} reset; they are scraped on the next run${skipped(changed.length)}`)
    }
    case 'pause': {
      const changed = await updateIn(ids, (part) => db.from('companies').update({ status: 'paused', health: 'paused' }).in('id', part).eq('status', 'active').select('id'))
      if (!changed.length) return fail('Nothing to pause: only active companies can be paused.')
      return ok(`Paused ${plural(changed.length, 'company', 'companies')}${skipped(changed.length)}`)
    }
    default:
      return fail('That action is for jobs.')
  }
}

async function runJobAction(db: ServiceClient, action: ActionId, ids: string[]): Promise<ActionResult> {
  switch (action) {
    case 'enrich_now':
    case 'retry_enrich': {
      let targets = ids
      if (action === 'retry_enrich') {
        targets = await updateIn(ids, (part) => db.from('jobs').update({ enriched_at: null, enrich_error: null }).in('id', part).not('enrich_error', 'is', null).select('id'))
        if (!targets.length) return fail('Nothing to retry: none of these jobs has an enrichment error.')
      }
      if (!triggerReady()) return ok(`${plural(targets.length, 'job')} queued; enrichment picks them up on its next run (every 15 minutes)`)
      let runs = 0
      for (const part of chunk(targets, ENRICH_RUN)) runs += await dispatchEnrichJobs(part).then(() => 1).catch(() => 0)
      return ok(`Enriching ${plural(targets.length, 'job')} now${runs ? '' : '; could not start a run, so they wait for the next scheduled one'}`)
    }
    case 'close': {
      let closed = 0
      for (const part of chunk(ids, 500)) {
        const { data, error } = await db.rpc('close_jobs', { p_ids: part, p_reason: 'admin' })
        if (error) throw new Error(error.message)
        closed += data ?? 0
      }
      return closed ? ok(`Closed ${plural(closed, 'job')}`) : fail('Those jobs are already closed.')
    }
    case 'keep_open': {
      const changed = await updateIn(ids, (part) =>
        db.from('jobs').update({ status: 'active', missing_count: 0, verified_at: new Date().toISOString() }).in('id', part).eq('status', 'pending_delist').select('id'),
      )
      if (!changed.length) return fail('Nothing to keep open: only jobs waiting to close can be kept.')
      return ok(`${plural(changed.length, 'job')} marked active again`)
    }
    default:
      return fail('That action is for companies.')
  }
}

/**
 * One action for the pipeline lists, for the row whose button was pressed, the rows ticked, or everything matching the
 * filter (capped). Each action only changes the rows it fits and says how many that was.
 */
export async function pipelineAction(_: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requireAdmin()
  const entity = field(fd, 'entity') as Entity
  const action = field(fd, 'action') as ActionId
  if (!ENTITIES.includes(entity) || !ACTIONS[action] || ACTIONS[action].entity !== entity) return fail('Pick an action')
  const db = createServiceClient()
  try {
    const { ids, matching } = await targetIds(db, entity, fd)
    if (!ids.length) return fail('Nothing selected')
    const result = await (entity === 'companies' ? runCompanyAction(db, action, ids) : runJobAction(db, action, ids))
    const capped = matching != null && matching > ids.length ? ` ${(matching - ids.length).toLocaleString()} more match; run it again for the next ${MAX_ROWS}.` : ''
    refresh()
    return { ok: result.ok, message: result.message + (result.ok ? capped : '') }
  } catch (err) {
    return fail(String((err as Error).message ?? err).slice(0, 300))
  }
}
