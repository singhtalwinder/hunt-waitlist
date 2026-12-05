/**
 * Reading postings through the Batch API: half the price of reading them one at a time, for work nobody is waiting on.
 *
 * Two halves, run by separate schedules:
 *
 * - `submitJobFactsBatch` takes the next unread postings, claims them, and sends them to Google as one batch.
 * - `collectJobFactsBatches` asks Google about each batch still out and stores the answers of those that finished.
 *
 * A claim is a `job_facts` row whose `model` says where the posting is: `batching` for the moment between claiming and
 * sending, then `batch:<name>` once Google has the batch. That is the whole bookkeeping (no extra table), and a claimed
 * posting is never picked up again by `jobs_needing_facts` or by the synchronous reader. A claim that never resolves is
 * released: after 30 minutes if the batch was never created, after 49 hours (Google drops a batch at 48) if it never
 * finished, and at once if Google reports it failed. Released postings go back in the queue.
 *
 * Matching still reads shortlisted postings straight away (`extractFactsForJobs`), because a candidate is waiting then.
 */
import { createBatch, getBatch, isOutOfCredit, structuredRequest } from '@/lib/ai/batch'
import { fastModelId, tokenCostUsd } from '@/lib/ai/models'
import { chunk, selectAll, selectIn } from '@/lib/db/paginate'
import type { ServiceClient } from '@/lib/supabase/service'
import { descriptionHash, JOB_FACTS_MAX_OUTPUT_TOKENS, jobFactsPrompt, jobFactsSchema, normalizeJobFacts } from './job-facts'
import { STUB } from './run'

export const BATCHING = 'batching'
export const BATCH_PREFIX = 'batch:'
/** A posting no model answer could be read for (malformed or off-schema). Kept so it is not paid for again and again. */
export const UNREADABLE = 'unreadable'

/** Google drops a batch still unfinished after 48 hours; this leaves a margin for clock and polling. */
const MAX_BATCH_AGE_MS = 49 * 3_600_000
const STALE_CLAIM_MS = 30 * 60_000
/** A batch is sent inline, which Google caps at 20 MB. A posting request is about 13 KB, so this stays well under. */
export const MAX_BATCH_SIZE = 1000

export interface SubmitStats {
  /** Postings still allowed today under the daily cap. */
  budget: number
  picked: number
  submitted: number
  batch: string | null
}

export async function submitJobFactsBatch(
  db: ServiceClient,
  options: { limit: number; dailyCap: number; countries?: readonly string[] | null },
): Promise<SubmitStats> {
  const stats: SubmitStats = { budget: 0, picked: 0, submitted: 0, batch: null }
  await db.from('job_facts').delete().eq('model', BATCHING).lt('extracted_at', new Date(Date.now() - STALE_CLAIM_MS).toISOString())

  // The cap counts everything claimed or read in the last day, so a run that picks nothing new costs nothing.
  const since = new Date(Date.now() - 24 * 3_600_000).toISOString()
  const { count, error: countError } = await db.from('job_facts').select('job_id', { count: 'exact', head: true }).gte('extracted_at', since)
  if (countError) throw countError
  stats.budget = Math.max(0, options.dailyCap - (count ?? 0))
  const take = Math.min(options.limit, MAX_BATCH_SIZE, stats.budget)
  if (take <= 0 || (options.countries && !options.countries.length)) return stats

  const { data, error } = await db.rpc('jobs_needing_facts', { p_limit: take, ...(options.countries ? { p_countries: [...options.countries] } : {}) })
  if (error) throw error
  const rows = data ?? []
  stats.picked = rows.length
  if (!rows.length) return stats

  const { data: claimedRows, error: claimError } = await db
    .from('job_facts')
    .upsert(
      rows.map((row) => ({ job_id: row.id, ...STUB, model: BATCHING, extracted_at: new Date().toISOString() })),
      { onConflict: 'job_id', ignoreDuplicates: true },
    )
    .select('job_id')
  if (claimError) throw claimError
  const claimed = new Set((claimedRows ?? []).map((r) => r.job_id))
  const mine = rows.filter((r) => claimed.has(r.id))
  if (!mine.length) return stats

  const release = async () => {
    for (const part of chunk([...claimed], 100)) await db.from('job_facts').delete().in('job_id', part).eq('model', BATCHING)
  }
  const model = fastModelId()
  let name: string
  try {
    name = await createBatch(
      model,
      `job-facts ${new Date().toISOString().slice(0, 16)}`,
      mine.map((row) => ({
        key: row.id,
        request: structuredRequest(
          jobFactsPrompt({ title: row.title, company: row.company_name ?? 'Unknown', location: row.location_raw, department: row.department, description: row.description ?? '' }),
          { schema: jobFactsSchema, maxOutputTokens: JOB_FACTS_MAX_OUTPUT_TOKENS, thinkingLevel: /^gemini-(3|4)/.test(model) ? 'minimal' : null },
        ),
      })),
    )
  } catch (err) {
    await release()
    throw err
  }

  // The batch exists now, so the claim must name it. If this fails the claims go stale and the postings are re-sent.
  for (const part of chunk([...claimed], 100)) {
    const { error: markError } = await db.from('job_facts').update({ model: `${BATCH_PREFIX}${name}` }).in('job_id', part).eq('model', BATCHING)
    if (markError) throw markError
  }
  stats.submitted = mine.length
  stats.batch = name
  return stats
}

export interface CollectStats {
  /** Batches looked at, and how many of them are still being worked on. */
  checked: number
  stillRunning: number
  finished: number
  saved: number
  unreadable: number
  /** Postings released back to the queue (batch failed, expired, or left one out). */
  released: number
  tokens: { input: number; output: number }
  /** What the answers cost at the batch rate. */
  costUsd: number
  lastError?: string
  outOfCredit?: boolean
}

type JobText = { id: string; title: string; description: string | null }

export async function collectJobFactsBatches(db: ServiceClient, options: { maxBatches?: number } = {}): Promise<CollectStats> {
  const stats: CollectStats = { checked: 0, stillRunning: 0, finished: 0, saved: 0, unreadable: 0, released: 0, tokens: { input: 0, output: 0 }, costUsd: 0 }
  const skip: string[] = []
  for (let i = 0; i < (options.maxBatches ?? 10); i += 1) {
    let query = db.from('job_facts').select('model, extracted_at').like('model', `${BATCH_PREFIX}%`).order('extracted_at', { ascending: true }).limit(1)
    for (const model of skip) query = query.neq('model', model)
    const { data, error } = await query
    if (error) throw error
    const next = data?.[0]
    if (!next) break

    const claimModel = next.model
    const name = claimModel.slice(BATCH_PREFIX.length)
    stats.checked += 1
    let status: Awaited<ReturnType<typeof getBatch>>
    try {
      status = await getBatch(name)
    } catch (err) {
      stats.lastError = String((err as Error).message ?? err).slice(0, 300)
      if (isOutOfCredit(err)) {
        stats.outOfCredit = true
        break
      }
      skip.push(claimModel)
      continue
    }

    if (status.state === 'pending' || status.state === 'running') {
      // Oldest claim first, so `extracted_at` is when this batch was sent.
      if (Date.now() - new Date(next.extracted_at).getTime() < MAX_BATCH_AGE_MS) {
        stats.stillRunning += 1
        skip.push(claimModel)
        continue
      }
      stats.released += await releaseBatch(db, claimModel)
      continue
    }

    stats.finished += 1
    if (status.state !== 'succeeded') {
      stats.lastError = `batch ${name} ${status.state}`
      stats.released += await releaseBatch(db, claimModel)
      continue
    }
    await storeAnswers(db, claimModel, status.answers, stats)
  }
  stats.costUsd = tokenCostUsd(fastModelId(), stats.tokens) / 2
  return stats
}

/** Frees every posting claimed by this batch so the next submit picks them up again. */
async function releaseBatch(db: ServiceClient, claimModel: string): Promise<number> {
  const { count, error } = await db.from('job_facts').delete({ count: 'exact' }).eq('model', claimModel)
  if (error) throw error
  return count ?? 0
}

async function storeAnswers(db: ServiceClient, claimModel: string, answers: Awaited<ReturnType<typeof getBatch>>['answers'], stats: CollectStats): Promise<void> {
  const claimed = await selectAll<{ job_id: string }>((from, to) => db.from('job_facts').select('job_id').eq('model', claimModel).order('job_id').range(from, to))
  const claimedIds = new Set(claimed.map((r) => r.job_id))
  const texts = await selectIn<JobText>([...claimedIds], (part) => db.from('jobs').select('id, title, description').in('id', part))
  const byId = new Map(texts.map((t) => [t.id, t]))
  const model = fastModelId()
  const answered = new Set<string>()
  const rows: Array<Record<string, unknown>> = []
  const now = new Date().toISOString()

  for (const answer of answers) {
    stats.tokens.input += answer.tokens.input
    stats.tokens.output += answer.tokens.output
    const job = byId.get(answer.key)
    if (!claimedIds.has(answer.key) || !job) continue
    // Provider error or no text: leave it unanswered so it is released and read again.
    if (answer.text === null) continue
    answered.add(answer.key)
    const description = job.description ?? ''
    const hash = descriptionHash({ title: job.title, description })
    const parsed = jobFactsSchema.safeParse(safeJson(answer.text))
    if (parsed.success) {
      rows.push({ job_id: job.id, ...normalizeJobFacts(parsed.data, description), description_hash: hash, model, extracted_at: now })
      stats.saved += 1
    } else {
      rows.push({ job_id: job.id, ...STUB, description_hash: hash, model: UNREADABLE, extracted_at: now })
      stats.unreadable += 1
    }
  }

  for (const part of chunk(rows, 200)) {
    const { error } = await db.from('job_facts').upsert(part as never, { onConflict: 'job_id' })
    if (error) throw error
  }
  // Anything this batch claimed and did not answer goes back in the queue.
  const missing = [...claimedIds].filter((id) => !answered.has(id))
  for (const part of chunk(missing, 100)) await db.from('job_facts').delete().in('job_id', part).eq('model', claimModel)
  stats.released += missing.length
}

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return null
  }
}
