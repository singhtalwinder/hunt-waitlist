/**
 * Embedding jobs through the Batch API: half the price of embedding them one request at a time, for work nobody is waiting
 * on (a job only needs its vector by the time a candidate's next match run looks for it).
 *
 * Two halves, run by separate schedules:
 *
 * - `submitEmbeddingBatches` takes the next jobs worth embedding (see `embed-filter.ts`), claims them, and sends them to
 *   Google as a batch.
 * - `collectEmbeddingBatches` asks Google about each batch still out and stores the vectors of those that finished.
 *
 * A claim is a `job_embedding_claims` row: `batch` is `claiming` between claiming and sending, then the batch's name, and
 * `text_hash` is a hash of the text that was sent. A claimed job is never picked again by `jobs_needing_embedding`. The
 * claim is deleted when the vector is stored (the hash goes next to it, so enrichment can tell later whether the text moved
 * on), when the batch failed, or when it never finished: after 30 minutes if the batch was never created, after 49 hours
 * (Google drops a batch at 48) if it never finished. Released jobs go back in the queue.
 *
 * If a job is re-enriched while its batch is out, enrichment deletes the claim, so a vector built from the old text is
 * thrown away instead of stored.
 */
import { createEmbeddingBatch, getEmbeddingBatch, isOutOfCredit } from '@/lib/ai/batch'
import { aiConfigured, EMBEDDING_DIMENSIONS, embeddingCostUsd, embeddingModelId, embedTexts, normalize, toPgVector } from '@/lib/ai/models'
import { chunk, selectAll } from '@/lib/db/paginate'
import type { Json } from '@/lib/db/database.types'
import type { ServiceClient } from '@/lib/supabase/service'
import { loadEmbedFilters, type EmbedFilter } from './embed-filter'
import { embeddingText, embeddingTextHash } from './embedding-text'
import { mapLimit } from './http'

/** Most jobs that may be sent for embedding in a rolling day. A spend dial (`EMBED_DAILY_CAP`): raise it for a one-off catch-up. */
export function embedDailyCap(): number {
  const n = Number(process.env.EMBED_DAILY_CAP)
  return Number.isFinite(n) && n >= 0 ? n : 25_000
}

export const CLAIMING = 'claiming'
export const BATCH_PREFIX = 'batches/'

const STALE_CLAIM_MS = 30 * 60_000
/** Google drops a batch still unfinished after 48 hours; this leaves a margin for clock and polling. */
const MAX_BATCH_AGE_MS = 49 * 3_600_000
/** Sent inline, which Google caps at 20 MB. A job's text is about 3 KB and its answer about 8 KB, so this stays well under. */
export const EMBED_BATCH_SIZE = 1000
/** The API caps one response at this many rows. */
const ROW_CAP = 1000
const KEEP_BATCH_LOG_MS = 3 * 24 * 3_600_000

export interface EmbedSubmitStats {
  /** Jobs still allowed in the rolling day under the cap, when the run started. */
  budget: number
  picked: number
  submitted: number
  batches: string[]
}

/**
 * `filters` is what `loadEmbedFilters` returned; null embeds every job (a manual backfill). `limit` is the most jobs this
 * run may send, in batches of up to `EMBED_BATCH_SIZE`. `dailyCap` bounds what may be sent in any rolling 24 hours.
 */
export async function submitEmbeddingBatches(
  db: ServiceClient,
  options: { limit: number; dailyCap: number; filters: readonly EmbedFilter[] | null },
): Promise<EmbedSubmitStats> {
  const stats: EmbedSubmitStats = { budget: 0, picked: 0, submitted: 0, batches: [] }
  // A claim that never became a batch (the run died between claiming and sending) goes back in the queue.
  await db.from('job_embedding_claims').delete().eq('batch', CLAIMING).lt('claimed_at', new Date(Date.now() - STALE_CLAIM_MS).toISOString())

  const since = new Date(Date.now() - 24 * 3_600_000).toISOString()
  const { data: recent, error: recentError } = await db.from('embedding_batches').select('size').gte('created_at', since)
  if (recentError) throw recentError
  stats.budget = Math.max(0, options.dailyCap - (recent ?? []).reduce((sum, b) => sum + b.size, 0))
  if (options.filters && !options.filters.length) return stats

  let remaining = Math.min(options.limit, stats.budget)
  while (remaining > 0) {
    const take = Math.min(remaining, EMBED_BATCH_SIZE, ROW_CAP)
    const submitted = await submitOne(db, take, options.filters, stats)
    if (submitted === 0) break
    remaining -= submitted
    // A short round means the queue is empty.
    if (submitted < take) break
  }
  return stats
}

async function submitOne(db: ServiceClient, take: number, filters: readonly EmbedFilter[] | null, stats: EmbedSubmitStats): Promise<number> {
  const { data, error } = await db.rpc('jobs_needing_embedding', { p_limit: take, ...(filters ? { p_candidates: filters as unknown as Json } : {}) })
  if (error) throw error
  const rows = data ?? []
  stats.picked += rows.length
  if (!rows.length) return 0

  const texts = new Map(rows.map((row) => [row.id, embeddingText({ ...row, skills: row.skills ?? [] }, row.company_name ?? '')]))
  const { data: claimedRows, error: claimError } = await db
    .from('job_embedding_claims')
    .upsert(
      rows.map((row) => ({ job_id: row.id, batch: CLAIMING, text_hash: embeddingTextHash(texts.get(row.id) ?? ''), claimed_at: new Date().toISOString() })),
      { onConflict: 'job_id', ignoreDuplicates: true },
    )
    .select('job_id')
  if (claimError) throw claimError
  const claimed = new Set((claimedRows ?? []).map((r) => r.job_id))
  const mine = rows.filter((r) => claimed.has(r.id))
  if (!mine.length) return 0

  const release = async () => {
    for (const part of chunk([...claimed], 100)) await db.from('job_embedding_claims').delete().in('job_id', part).eq('batch', CLAIMING)
  }
  let name: string
  try {
    name = await createEmbeddingBatch(
      embeddingModelId(),
      `job-embeddings ${new Date().toISOString().slice(0, 16)}`,
      mine.map((row) => ({ key: row.id, text: texts.get(row.id) ?? '' })),
      { taskType: 'RETRIEVAL_DOCUMENT', dimensions: EMBEDDING_DIMENSIONS },
    )
  } catch (err) {
    await release()
    throw err
  }

  // The batch exists now. Log it first (the cap counts it), then make the claims name it. If marking fails the claims go
  // stale and the jobs are sent again; the batch already out is simply never collected.
  const { error: logError } = await db.from('embedding_batches').insert({ name, size: mine.length })
  if (logError) throw logError
  for (const part of chunk([...claimed], 100)) {
    const { error: markError } = await db.from('job_embedding_claims').update({ batch: name }).in('job_id', part).eq('batch', CLAIMING)
    if (markError) throw markError
  }
  stats.submitted += mine.length
  stats.batches.push(name)
  return mine.length
}

export interface EmbedCollectStats {
  /** Batches looked at, and how many of them are still being worked on. */
  checked: number
  stillRunning: number
  finished: number
  stored: number
  /** Jobs released back to the queue (batch failed, expired, or left one out). */
  released: number
  /** Jobs whose vector is not stored yet because the run ran out of time; the next run finishes them. */
  deferred: number
  tokens: number
  /** What the answers cost at the batch rate. */
  costUsd: number
  lastError?: string
  outOfCredit?: boolean
}

export async function collectEmbeddingBatches(db: ServiceClient, options: { maxBatches?: number; deadlineMs?: number } = {}): Promise<EmbedCollectStats> {
  const stats: EmbedCollectStats = { checked: 0, stillRunning: 0, finished: 0, stored: 0, released: 0, deferred: 0, tokens: 0, costUsd: 0 }
  const stopAt = Date.now() + (options.deadlineMs ?? 480_000)
  // Whatever is still claimed after Google would have dropped the batch (or kept failing to store) goes back in the queue.
  const { count: expired, error: expiredError } = await db
    .from('job_embedding_claims')
    .delete({ count: 'exact' })
    .like('batch', `${BATCH_PREFIX}%`)
    .lt('claimed_at', new Date(Date.now() - MAX_BATCH_AGE_MS).toISOString())
  if (expiredError) throw expiredError
  stats.released += expired ?? 0
  const skip: string[] = []
  for (let i = 0; i < (options.maxBatches ?? 10) && Date.now() < stopAt; i += 1) {
    let query = db.from('job_embedding_claims').select('batch, claimed_at').like('batch', `${BATCH_PREFIX}%`).order('claimed_at', { ascending: true }).limit(1)
    for (const name of skip) query = query.neq('batch', name)
    const { data, error } = await query
    if (error) throw error
    const next = data?.[0]
    if (!next) break

    const name = next.batch
    stats.checked += 1
    let status: Awaited<ReturnType<typeof getEmbeddingBatch>>
    try {
      status = await getEmbeddingBatch(name)
    } catch (err) {
      stats.lastError = String((err as Error).message ?? err).slice(0, 300)
      if (isOutOfCredit(err)) {
        stats.outOfCredit = true
        break
      }
      skip.push(name)
      continue
    }

    if (status.state === 'pending' || status.state === 'running') {
      // Oldest claim first, so `claimed_at` is when this batch was sent.
      if (Date.now() - new Date(next.claimed_at).getTime() < MAX_BATCH_AGE_MS) {
        stats.stillRunning += 1
        skip.push(name)
        continue
      }
      stats.released += await releaseBatch(db, name)
      continue
    }

    stats.finished += 1
    if (status.state !== 'succeeded') {
      stats.lastError = `batch ${name} ${status.state}`
      stats.released += await releaseBatch(db, name)
      continue
    }
    const finishedAll = await storeAnswers(db, name, status.answers, stats, stopAt)
    if (!finishedAll) break
  }
  stats.costUsd = embeddingCostUsd(stats.tokens) / 2
  await db.from('embedding_batches').delete().lt('created_at', new Date(Date.now() - KEEP_BATCH_LOG_MS).toISOString())
  return stats
}

/** Frees every job claimed by this batch so the next submit picks them up again. */
async function releaseBatch(db: ServiceClient, name: string): Promise<number> {
  const { count, error } = await db.from('job_embedding_claims').delete({ count: 'exact' }).eq('batch', name)
  if (error) throw error
  return count ?? 0
}

/**
 * Stores the vectors of one finished batch. Writing a vector is slow (the vector index), so this stops at `stopAt` and
 * leaves the rest claimed: the next run reads the same batch again and carries on. Returns false when it ran out of time.
 */
async function storeAnswers(db: ServiceClient, name: string, answers: Awaited<ReturnType<typeof getEmbeddingBatch>>['answers'], stats: EmbedCollectStats, stopAt: number): Promise<boolean> {
  const claims = await selectAll<{ job_id: string; text_hash: string }>((from, to) => db.from('job_embedding_claims').select('job_id, text_hash').eq('batch', name).order('job_id').range(from, to))
  const hashByJob = new Map(claims.map((c) => [c.job_id, c.text_hash]))
  const vectors = new Map<string, number[]>()
  for (const answer of answers) {
    stats.tokens += answer.tokens
    // A job whose claim is gone was re-enriched since this was sent; its text moved on, so this vector is not stored.
    if (answer.values && hashByJob.has(answer.key)) vectors.set(answer.key, answer.values)
  }

  // Anything this batch claimed and did not answer goes back in the queue.
  const missing = claims.map((c) => c.job_id).filter((id) => !vectors.has(id))
  for (const part of chunk(missing, 100)) await db.from('job_embedding_claims').delete().in('job_id', part).eq('batch', name)
  stats.released += missing.length

  const pending = [...vectors.entries()]
  let storedHere = 0
  for (const part of chunk(pending, 100)) {
    if (Date.now() >= stopAt) break
    const stored: string[] = []
    await mapLimit(part, 10, async ([jobId, values]) => {
      const { error } = await db.from('jobs').update({ embedding: toPgVector(normalize(values)), embedding_hash: hashByJob.get(jobId) }).eq('id', jobId)
      if (error) throw error
      stored.push(jobId)
    })
    if (stored.length) {
      const { error } = await db.from('job_embedding_claims').delete().in('job_id', stored).eq('batch', name)
      if (error) throw error
    }
    storedHere += stored.length
    // A write that failed leaves its job claimed; the next run retries it, until the claim is old enough to be released.
  }
  stats.stored += storedHere
  stats.deferred += pending.length - storedHere
  return storedHere >= pending.length
}

const EMBED_BATCH = 100

type JobToEmbed = { id: string; title: string; description: string | null; location_raw: string | null; skills: string[] | null; seniority: string | null; role_family: string | null; company_name: string | null }

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

/**
 * Embeds one batch. Transient failures (rate limits, timeouts) retry with backoff; a batch that keeps
 * failing is split so a single bad row can't block the others, and a row that still fails is skipped.
 */
async function embedBatch(db: ServiceClient, batch: JobToEmbed[], onError?: (message: string) => void): Promise<number> {
  const texts = batch.map((j) => embeddingText({ ...j, skills: j.skills ?? [] }, j.company_name ?? ''))
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      const vectors = await embedTexts(texts)
      let embedded = 0
      await mapLimit(batch, 10, async (job, i) => {
        const { error } = await db.from('jobs').update({ embedding: toPgVector(vectors[i]), embedding_hash: embeddingTextHash(texts[i]) }).eq('id', job.id)
        if (!error) embedded += 1
      })
      return embedded
    } catch (err) {
      if (attempt < 2) await sleep(2000 * 3 ** attempt)
      else onError?.(`embed batch of ${batch.length} failed: ${String((err as Error).message ?? err).slice(0, 200)}`)
    }
  }
  if (batch.length === 1) return 0
  const mid = Math.ceil(batch.length / 2)
  return (await embedBatch(db, batch.slice(0, mid), onError)) + (await embedBatch(db, batch.slice(mid), onError))
}

/** The API returns at most this many rows per request. */
const EMBED_PAGE = 1000

/**
 * Embeds jobs one request at a time, at full price. The scheduled path is `submitEmbeddingBatches` (half price, answers
 * within minutes to hours); this is for a manual run from the ops scripts, where someone is waiting.
 *
 * Only jobs a candidate could be shown are embedded (see `embed-filter.ts`). `filters` replaces that: `null` embeds every
 * job. If the candidates cannot be read, nothing is embedded rather than everything. Never throws on a provider failure.
 */
export async function embedPending(
  db: ServiceClient,
  limit = 1000,
  options: { concurrency?: number; onError?: (message: string) => void; filters?: readonly EmbedFilter[] | null } = {},
): Promise<number> {
  if (!aiConfigured()) return 0
  let filters: readonly EmbedFilter[] | null
  if (options.filters !== undefined) filters = options.filters
  else {
    const loaded = await loadEmbedFilters(db)
    if (!loaded) return 0
    filters = loaded
  }
  if (filters && !filters.length) return 0

  let embedded = 0
  while (embedded < limit) {
    const { data, error } = await db.rpc('jobs_needing_embedding', {
      p_limit: Math.min(EMBED_PAGE, limit - embedded),
      ...(filters ? { p_candidates: filters as unknown as Json } : {}),
    })
    if (error) throw error
    const rows = (data ?? []) as JobToEmbed[]
    if (!rows.length) break
    const results = await mapLimit(chunk(rows, EMBED_BATCH), options.concurrency ?? 3, (batch) => embedBatch(db, batch, options.onError))
    const done = results.reduce((sum, r) => sum + (r.status === 'fulfilled' ? r.value : 0), 0)
    embedded += done
    // Rows that would not embed come back on the next page; stop rather than loop on them.
    if (done === 0 || rows.length < EMBED_PAGE) break
  }
  return embedded
}
