import { randomUUID } from 'node:crypto'
import { chunk, selectAll } from '@/lib/db/paginate'
import type { CompanySource, Insert, Update } from '@/lib/db/types'
import type { ServiceClient } from '@/lib/supabase/service'
import { jobRow, planDiff, resultHash, type DiffPlan, type ExistingJob } from './diff'
import { ScrapeError, toScrapeError, type ErrorClass } from './errors'
import { runExtractor } from './extract'
import { nextHealth, quietIntervalHours, scrapeIntervalHours, type Health, type Outcome } from './health'
import { bodyUnchanged, etagToSend, listKey, nextListState, readListState, withListState, withoutListState, type ListState } from './list-state'
import {
  agedJobs,
  buildScrapeEvents,
  lineageKey,
  recordJobEvents,
  recordLineage,
  staleJobIds,
  syncLongListed,
  tracksPostingDates,
} from './history'
import { uploadSnapshot } from './snapshot'
import { isAtsMethod, needsBrowser, type ExtractedJob, type ExtractResult, type Recipe, type SourceMethod } from './types'
import { isFreshJob, STALE_CLOSE_REASON, validateJobs } from './validate'

const EXTRACT_TIMEOUT_MS = 10 * 60_000
const MAX_QUARANTINE_PER_RUN = 25

export type RunStatus = 'success' | 'unchanged' | 'suspect_empty' | 'sanity_drop' | 'error' | 'dry_run'

export interface ScrapeOptions {
  dryRun?: boolean
  batchId?: string | null
  triggerRunId?: string | null
}

export interface ScrapeOutcome {
  companyId: string
  runId: string
  method: SourceMethod | null
  status: RunStatus
  /** The status a dry run would have recorded. */
  wouldBe: Exclude<RunStatus, 'dry_run'>
  errorClass: ErrorClass | null
  error: string | null
  jobsFound: number
  jobsNew: number
  jobsUpdated: number
  jobsMissing: number
  quarantined: number
  health: Health
  needsRedetect: boolean
  durationMs: number
}

export function recipeFromSource(source: Pick<CompanySource, 'method' | 'ats_slug' | 'url' | 'config'>): Recipe {
  return {
    method: source.method as SourceMethod,
    atsSlug: source.ats_slug,
    url: source.url,
    // The stored read state (`list-state.ts`) is bookkeeping, not part of the recipe.
    config: withoutListState((source.config as Record<string, unknown> | null) ?? {}),
  }
}

async function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: NodeJS.Timeout | undefined
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new ScrapeError('network', `Extraction exceeded ${ms / 1000}s`)), ms)
  })
  try {
    return await Promise.race([promise, timeout])
  } finally {
    clearTimeout(timer)
  }
}

/** Two earlier sanity drops at about the same size mean the company really shrank. */
async function dropIsConsistent(db: ServiceClient, companyId: string, found: number): Promise<boolean> {
  const { data } = await db
    .from('scrape_runs')
    .select('status, jobs_found')
    .eq('company_id', companyId)
    .eq('dry_run', false)
    .order('started_at', { ascending: false })
    .limit(2)
  if (!data || data.length < 2) return false
  return data.every((r) => r.status === 'sanity_drop' && Math.abs(r.jobs_found - found) <= Math.max(2, found * 0.1))
}

/** A database failure during a scrape. Thrown through so the task retries, unlike site errors. */
export class InfraError extends Error {
  constructor(cause: unknown) {
    const e = cause as { message?: string; code?: string }
    super(`Database error${e?.code ? ` ${e.code}` : ''}: ${e?.message ?? String(cause)}`, { cause })
    this.name = 'InfraError'
  }
}

function must<T extends { error: unknown }>(result: T): T {
  if (result.error) throw new InfraError(result.error)
  return result
}

interface Applied {
  jobsNew: number
  jobsUpdated: number
}

async function applyPlan(db: ServiceClient, companyId: string, plan: DiffPlan): Promise<Applied> {
  let jobsNew = 0
  let jobsUpdated = 0

  for (const rows of chunk(plan.inserts, 200)) {
    const { data } = must(
      await db
        .from('jobs')
        .upsert(
          rows.map((j) => jobRow(companyId, j)),
          { onConflict: 'url', ignoreDuplicates: true },
        )
        .select('id, url'),
    )
    jobsNew += data?.length ?? 0
    // Link each new job to earlier listings of the same role (same company, title and location).
    const byUrl = new Map(rows.map((j) => [j.url, j]))
    await recordLineage(
      db,
      (data ?? []).flatMap((row) => {
        const job = byUrl.get(row.url)
        return job ? [{ job_id: row.id, lineage_key: lineageKey(companyId, job.title, job.location) }] : []
      }),
    )
  }

  for (const rows of chunk(plan.updates, 200)) {
    const payload: Insert<'jobs'>[] = rows.map(({ id, job }) => ({ id, ...jobRow(companyId, job) }))
    const { error } = await db.from('jobs').upsert(payload, { onConflict: 'id' })
    if (!error) {
      jobsUpdated += rows.length
      continue
    }
    // One row (usually a URL now owned by another job) can sink a batch; fall back to row-by-row.
    for (const row of payload) {
      const { id, ...fields } = row
      const { error: rowError } = await db.from('jobs').update(fields).eq('id', id!)
      if (!rowError) jobsUpdated += 1
    }
  }

  // A re-dated job whose content did not change was not rewritten above, so write only its new employer date. Never
  // touches the enrichment fields, so the job is not re-read or re-embedded.
  const rewritten = new Set(plan.updates.map((u) => u.id))
  const redated = plan.dateChanges.filter((d) => !rewritten.has(d.id))
  for (const part of chunk(redated, 20)) {
    await Promise.all(
      part.map(async (d) => {
        const { error } = await db.from('jobs').update({ posted_at: d.to }).eq('id', d.id)
        if (error) throw new InfraError(error)
      }),
    )
  }

  for (const ids of chunk(plan.seenIds, 1000)) {
    must(await db.rpc('mark_jobs_seen', { p_ids: ids }))
  }
  for (const ids of chunk(plan.missingIds, 1000)) {
    must(await db.rpc('mark_jobs_missing', { p_ids: ids }))
  }
  return { jobsNew, jobsUpdated }
}

/**
 * Scrapes one company end to end. Site failures are recorded as data (a scrape_runs row and a health
 * transition) and never thrown; only database failures throw, so the task runner can retry them.
 */
export async function scrapeCompany(db: ServiceClient, companyId: string, options: ScrapeOptions = {}): Promise<ScrapeOutcome> {
  const started = Date.now()
  const runId = randomUUID()
  const dryRun = !!options.dryRun

  const { data: company } = must(
    await db
      .from('companies')
      .select('id, health, consecutive_failures, scrape_interval_hours, in_demand, last_good_job_count, last_scraped_at, last_content_hash')
      .eq('id', companyId)
      .single(),
  )
  if (!company) throw new InfraError(`Company ${companyId} not found`)
  const { data: source } = must(
    await db
      .from('company_sources')
      .select('id, method, ats_slug, url, config, failures')
      .eq('company_id', companyId)
      .maybeSingle(),
  )

  const method = (source?.method as SourceMethod | undefined) ?? null
  let status: Exclude<RunStatus, 'dry_run'> = 'error'
  let failure: ScrapeError | null = null
  let extracted: ExtractResult | null = null
  let plan: DiffPlan | null = null
  let applied: Applied = { jobsNew: 0, jobsUpdated: 0 }
  let quarantined = 0
  let quarantineRows: Insert<'quarantine'>[] = []
  let jobsFound = 0
  let aged: ExtractedJob[] = []
  let contentHash: string | null = null
  // What the last full read looked like, and whether this scrape took the shortcut (the server said "not modified",
  // or the body is the one already diffed). Rendered pages (`browser`, `llm`) have their own page hash instead.
  let previousListState: ListState | null = null
  let stateKey = ''
  let skipped = false

  try {
    if (!source) throw new ScrapeError('config', 'Company has no scrape recipe')
    const recipe = recipeFromSource(source)
    const tracksState = !needsBrowser(method)
    if (tracksState) {
      stateKey = listKey(recipe)
      previousListState = readListState(source.config, stateKey)
    }
    extracted = await withTimeout(runExtractor(recipe, { etag: etagToSend(method, previousListState, Date.now()) }), EXTRACT_TIMEOUT_MS)
    if (tracksState) {
      if (!extracted.pageUnchanged && bodyUnchanged(method, previousListState, extracted, Date.now())) {
        extracted = { ...extracted, jobs: [], pageUnchanged: true }
      }
      skipped = !!extracted.pageUnchanged
    }
    const { valid, invalid } = validateJobs(extracted.jobs)
    const scrapedAt = Date.now()
    const fresh = valid.filter((job) => isFreshJob(job.postedAt, scrapedAt))
    jobsFound = fresh.length

    quarantineRows = invalid.slice(0, MAX_QUARANTINE_PER_RUN).map(({ payload, reason }) => ({
      company_id: companyId,
      scrape_run_id: runId,
      payload: JSON.parse(JSON.stringify(payload)),
      reason,
    }))
    quarantined = invalid.length
    if (valid.length === 0 && invalid.length > 0) {
      throw new ScrapeError('schema_invalid', `All ${invalid.length} extracted rows failed validation: ${invalid[0].reason}`)
    }

    const existing = await selectAll<ExistingJob>((from, to) =>
      db
        .from('jobs')
        .select(
          'id, external_id, url, content_hash, status, posted_at, title, location_raw, workplace, employment_type, salary_min, salary_max, salary_currency, closed_at, close_reason',
        )
        .eq('company_id', companyId)
        .order('id')
        .range(from, to),
    ).catch((err) => {
      throw new InfraError(err)
    })
    aged = agedJobs(valid, scrapedAt)
    const staleIds = staleJobIds(existing, fresh, scrapedAt)
    const stale = new Set(staleIds)
    for (const job of existing) if (stale.has(job.id)) job.status = 'closed'
    if (extracted.pageUnchanged) {
      // Same page the model read last time, or a board that answered "not modified" or sent the body already diffed:
      // what was found then is still the list. The jobs are only marked seen; nothing is struck, written or reopened.
      const live = existing.filter((job) => job.status !== 'closed')
      plan = {
        status: 'unchanged',
        guard: null,
        inserts: [],
        updates: [],
        seenIds: live.map((job) => job.id),
        missingIds: [],
        reopenedIds: [],
        dateChanges: [],
      }
      jobsFound = live.length
      contentHash = company.last_content_hash
    } else {
      const diffInput = {
        existing,
        incoming: fresh,
        complete: extracted.complete,
        authoritative: isAtsMethod(method),
        lastGoodCount:
          company.last_good_job_count == null ? null : Math.max(0, company.last_good_job_count - staleIds.length),
        trackDates: tracksPostingDates(method),
      }
      plan = planDiff(diffInput)
      if (plan.status === 'sanity_drop' && (await dropIsConsistent(db, companyId, fresh.length))) {
        plan = planDiff({ ...diffInput, acceptDrop: true })
      }
      contentHash = resultHash(fresh)
    }
    status = plan.status
    if (!dryRun) {
      for (const ids of chunk(staleIds, 1000)) {
        must(await db.rpc('close_jobs', { p_ids: ids, p_reason: STALE_CLOSE_REASON }))
      }
      applied = await applyPlan(db, companyId, plan)
      // History is best effort: it is written after the jobs are, and a failure never fails the scrape.
      await recordJobEvents(db, buildScrapeEvents(companyId, plan, existing, method, scrapedAt))
      // Postings past the age cap are not stored as jobs, but are kept (lightly) to measure how long roles stay listed.
      // Only a clean read counts: a partial, empty or sharply smaller list says nothing about what is still up.
      if (!extracted.pageUnchanged && (plan.status === 'success' || plan.status === 'unchanged') && !plan.guard) {
        await syncLongListed(db, companyId, aged, { authoritative: isAtsMethod(method), complete: extracted.complete })
      }
    }
  } catch (err) {
    // Database errors are infrastructure problems, not site problems: let the runner retry.
    if (err instanceof InfraError) throw err
    failure = toScrapeError(err)
    status = 'error'
  }

  const outcome: Outcome =
    status === 'error'
      ? {
          kind: 'error',
          errorClass: failure?.errorClass ?? 'unknown',
          retryAfterMs: failure?.retryAfterMs,
          hostWide: isAtsMethod(method),
        }
      : status === 'suspect_empty' || status === 'sanity_drop'
        ? { kind: 'soft', reason: status }
        : { kind: 'ok' }
  // The new read state, only after a scrape that went well (a soft or failed one keeps the old state, so the next one
  // reads the board in full). Its streak of unchanged scrapes stretches the interval of a board that never changes.
  const newListState: ListState | null =
    source && extracted && !needsBrowser(method) && (status === 'success' || status === 'unchanged')
      ? nextListState({
          key: stateKey,
          previous: previousListState,
          method,
          skipped,
          unchanged: status === 'unchanged',
          read: skipped ? null : extracted,
          now: Date.now(),
        })
      : null
  const transition = nextHealth(
    {
      health: company.health as Health,
      consecutiveFailures: company.consecutive_failures,
      intervalHours: quietIntervalHours(
        scrapeIntervalHours(company.scrape_interval_hours, company.in_demand, needsBrowser(method)),
        newListState?.streak ?? 0,
        { stored: company.scrape_interval_hours, inDemand: company.in_demand },
      ),
    },
    outcome,
  )

  const wantsSnapshot = status !== 'success' && status !== 'unchanged' ? true : !company.last_scraped_at || quarantined > 0
  const snapshotPath =
    wantsSnapshot && extracted ? await uploadSnapshot(db, companyId, runId, extracted.snapshot, extracted.snapshotType) : null

  const now = new Date()
  const ok = outcome.kind === 'ok'
  const companyUpdate: Update<'companies'> = {
    last_scraped_at: now.toISOString(),
    health: transition.health,
    consecutive_failures: transition.consecutiveFailures,
    next_scrape_at: new Date(now.getTime() + transition.nextScrapeInHours * 3600_000).toISOString(),
  }
  if (ok && !dryRun) {
    companyUpdate.last_success_at = now.toISOString()
    companyUpdate.last_content_hash = contentHash
    if (extracted?.complete) companyUpdate.last_good_job_count = jobsFound
    const { count } = await db
      .from('jobs')
      .select('id', { count: 'exact', head: true })
      .eq('company_id', companyId)
      .neq('status', 'closed')
    companyUpdate.active_job_count = count ?? jobsFound
  }
  if (!dryRun) must(await db.from('companies').update(companyUpdate).eq('id', companyId))

  const hostBlocked = outcome.kind === 'error' && outcome.errorClass === 'blocked' && !!outcome.hostWide
  if (source && !dryRun && !hostBlocked) {
    // After a good model read: switch to the rule that reproduces it, else remember the page so an unchanged one is skipped.
    const learned: Update<'company_sources'> = !ok
      ? {}
      : extracted?.learned
        ? { method: extracted.learned.method, url: extracted.learned.url, config: JSON.parse(JSON.stringify(extracted.learned.config ?? {})) }
        : extracted?.pageHash
          ? { config: { ...((source.config as Record<string, unknown> | null) ?? {}), pageHash: extracted.pageHash } }
          : newListState
            ? { config: JSON.parse(JSON.stringify(withListState(source.config, newListState))) }
            : {}
    await db
      .from('company_sources')
      .update(ok ? { last_success_at: now.toISOString(), failures: 0, ...learned } : { failures: source.failures + 1 })
      .eq('id', source.id)
  }

  const durationMs = Date.now() - started
  const recorded: RunStatus = dryRun ? 'dry_run' : status
  const runInsert = await db.from('scrape_runs').insert({
    id: runId,
    company_id: companyId,
    batch_id: options.batchId ?? null,
    trigger_run_id: options.triggerRunId ?? null,
    method,
    status: recorded,
    error_class: failure?.errorClass ?? (status === 'sanity_drop' ? 'sanity_drop' : status === 'suspect_empty' ? 'parse_empty' : null),
    error: failure?.message.slice(0, 2000) ?? null,
    jobs_found: jobsFound,
    jobs_new: applied.jobsNew,
    jobs_updated: applied.jobsUpdated,
    jobs_missing: plan?.missingIds.length ?? 0,
    quarantined,
    content_hash: contentHash,
    snapshot_path: snapshotPath,
    duration_ms: durationMs,
    dry_run: dryRun,
    started_at: new Date(started).toISOString(),
    finished_at: now.toISOString(),
  })
  must(runInsert)
  if (quarantineRows.length && !dryRun) must(await db.from('quarantine').insert(quarantineRows))

  return {
    companyId,
    runId,
    method,
    status: recorded,
    wouldBe: status,
    errorClass: failure?.errorClass ?? null,
    error: failure?.message ?? null,
    jobsFound,
    jobsNew: applied.jobsNew,
    jobsUpdated: applied.jobsUpdated,
    jobsMissing: plan?.missingIds.length ?? 0,
    quarantined,
    health: transition.health,
    needsRedetect: transition.needsRedetect,
    durationMs,
  }
}
