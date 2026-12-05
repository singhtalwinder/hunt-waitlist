/**
 * Reads job postings with the model and stores the result in `job_facts`, which matching joins in: the languages a
 * posting requires, the time zone a remote role is tied to, whether it sponsors visas, and a level and kind of work
 * read from the text (for titles the rules could not place, which is most titles in other languages).
 *
 * Each job is read once, newest first. A posting that gets edited keeps its first reading, since required languages
 * and visa stance almost never change with an edit; `npm run facts -- jobs --write` re-reads a sample by hand.
 *
 * Before the model runs, a stub row is written so two workers (the 10-minute schedule and a backfill) cannot bill
 * twice for the same posting. A stub older than 30 minutes is treated as abandoned and tried again.
 */
import { fastModelId } from '@/lib/ai/models'
import type { ServiceClient } from '@/lib/supabase/service'
import { mapLimit } from '../http'
import { descriptionHash, extractJobFacts } from './job-facts'

export const PENDING = 'pending'

export interface FactsRunStats {
  picked: number
  claimed: number
  saved: number
  failed: number
  tokens: { input: number; output: number }
  lastError?: string
}

export const STUB = {
  role_family: 'other',
  seniority: null,
  years_min: null,
  years_max: null,
  manages_people: null,
  required_skills: [] as string[],
  nice_skills: [] as string[],
  education: null,
  visa_sponsorship: 'unknown' as const,
  visa_evidence: null,
  clearance: 'unknown' as const,
  languages: [] as string[],
  travel: 'unknown' as const,
  on_call: null,
  timezone_limit: null,
  domain: null,
  summary: '',
  confidence: 'low' as const,
  description_hash: PENDING,
  model: PENDING,
}

type FactsRow = { id: string; title: string; description: string | null; location_raw: string | null; department: string | null; company_name: string | null }

/** Claims the rows (so two workers never read the same posting) and reads each with the model. */
async function readRows(db: ServiceClient, rows: FactsRow[], options: { concurrency?: number; deadlineMs?: number }, stats: FactsRunStats) {
  const { data: claimedRows, error: claimError } = await db
    .from('job_facts')
    .upsert(
      rows.map((row) => ({ job_id: row.id, ...STUB, extracted_at: new Date().toISOString() })),
      { onConflict: 'job_id', ignoreDuplicates: true },
    )
    .select('job_id')
  if (claimError) throw claimError
  const claimed = new Set((claimedRows ?? []).map((r) => r.job_id))
  const mine = rows.filter((r) => claimed.has(r.id))
  stats.claimed = mine.length
  const stopAt = options.deadlineMs ? Date.now() + options.deadlineMs : Infinity
  const model = fastModelId()

  await mapLimit(mine, options.concurrency ?? 8, async (row) => {
    if (Date.now() > stopAt) {
      await db.from('job_facts').delete().eq('job_id', row.id).eq('model', PENDING)
      return
    }
    try {
      const input = { title: row.title, company: row.company_name ?? 'Unknown', location: row.location_raw, department: row.department, description: row.description ?? '' }
      const { facts, usage } = await extractJobFacts(input)
      stats.tokens.input += usage.input
      stats.tokens.output += usage.output
      const { error: saveError } = await db
        .from('job_facts')
        .upsert({ job_id: row.id, ...facts, description_hash: descriptionHash(input), model, extracted_at: new Date().toISOString() }, { onConflict: 'job_id' })
      if (saveError) throw saveError
      stats.saved += 1
    } catch (err) {
      stats.failed += 1
      stats.lastError = String((err as { message?: string }).message ?? err).slice(0, 300)
      await db.from('job_facts').delete().eq('job_id', row.id).eq('model', PENDING)
    }
  })
}

export async function extractPendingJobFacts(
  db: ServiceClient,
  options: { limit: number; concurrency?: number; deadlineMs?: number },
): Promise<FactsRunStats> {
  const stats: FactsRunStats = { picked: 0, claimed: 0, saved: 0, failed: 0, tokens: { input: 0, output: 0 } }
  const stale = new Date(Date.now() - 30 * 60_000).toISOString()
  await db.from('job_facts').delete().eq('model', PENDING).lt('extracted_at', stale)

  const { data, error } = await db.rpc('jobs_needing_facts', { p_limit: options.limit })
  if (error) throw error
  const rows = data ?? []
  stats.picked = rows.length
  if (!rows.length) return stats
  await readRows(db, rows, options, stats)
  return stats
}

/** The shortest posting worth reading, the same bar `jobs_needing_facts` uses. */
const MIN_DESCRIPTION = 300

/**
 * Reads these particular postings now (the ones a candidate's shortlist turned up) instead of waiting for the
 * newest-first queue. Postings that already have facts, or are being read by another worker, are left alone. The
 * caller reloads `job_facts` afterwards.
 */
export async function extractFactsForJobs(
  db: ServiceClient,
  jobs: Array<{ id: string; title: string; description: string | null; location_raw: string | null; company: string | null }>,
  options: { concurrency?: number; deadlineMs?: number } = {},
): Promise<FactsRunStats> {
  const stats: FactsRunStats = { picked: 0, claimed: 0, saved: 0, failed: 0, tokens: { input: 0, output: 0 } }
  const readable = jobs.filter((j) => (j.description ?? '').length >= MIN_DESCRIPTION)
  stats.picked = readable.length
  if (!readable.length) return stats
  const stale = new Date(Date.now() - 30 * 60_000).toISOString()
  await db.from('job_facts').delete().eq('model', PENDING).lt('extracted_at', stale)
  await readRows(
    db,
    readable.map((j) => ({ id: j.id, title: j.title, description: j.description, location_raw: j.location_raw, department: null, company_name: j.company })),
    options,
    stats,
  )
  return stats
}
