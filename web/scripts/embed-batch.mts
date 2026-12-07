/**
 * Runs the embedding batch flow by hand, the same code the 15-minute and ten-minute schedules run.
 *
 *   npm run embed:batch -- submit [--limit 5] [--all]   claim the next jobs worth embedding and send them as a batch
 *   npm run embed:batch -- collect                      store the vectors of any batch that has finished
 *   npm run embed:batch -- status                       jobs waiting in each batch, what was sent in the last day, the backlog
 *   npm run embed:batch -- count                        how many jobs the candidates' filters let through right now
 *
 * `submit` embeds only jobs some onboarded candidate could be shown. `--all` skips that and takes any job (a deliberate
 * backfill: it costs money for vectors nobody may ever search).
 */
import { loadEmbedFilters } from '../src/lib/engine/embed-filter'
import { collectEmbeddingBatches, embedDailyCap, submitEmbeddingBatches } from '../src/lib/engine/embeddings'
import { createServiceClient } from '../src/lib/supabase/service'
import type { Json } from '../src/lib/db/database.types'

const args = process.argv.slice(2)
const command = args[0]
const flag = (name: string) => {
  const i = args.indexOf(`--${name}`)
  return i >= 0 ? args[i + 1] : undefined
}
const db = createServiceClient()

if (command === 'submit') {
  const filters = args.includes('--all') ? null : await loadEmbedFilters(db)
  if (!args.includes('--all') && !filters) throw new Error('Could not read the candidates; nothing sent')
  console.log(await submitEmbeddingBatches(db, { limit: Number(flag('limit') ?? 5), dailyCap: Number(flag('cap') ?? embedDailyCap()), filters }))
} else if (command === 'collect') {
  console.log(await collectEmbeddingBatches(db))
} else if (command === 'status') {
  const { data, error } = await db.from('job_embedding_claims').select('batch').limit(20_000)
  if (error) throw error
  const byBatch: Record<string, number> = {}
  for (const row of data ?? []) byBatch[row.batch] = (byBatch[row.batch] ?? 0) + 1
  console.log('claimed jobs by batch:', byBatch)
  const since = new Date(Date.now() - 24 * 3_600_000).toISOString()
  const { data: recent, error: recentError } = await db.from('embedding_batches').select('size').gte('created_at', since)
  if (recentError) throw recentError
  console.log(`sent in the last 24h: ${(recent ?? []).reduce((sum, b) => sum + b.size, 0)} of ${embedDailyCap()} allowed`)
} else if (command === 'count') {
  const filters = await loadEmbedFilters(db)
  if (!filters) throw new Error('Could not read the candidates')
  console.log(`${filters.length} distinct candidate filters`)
  const { data, error } = await db.rpc('jobs_needing_embedding', { p_limit: 1000, p_candidates: filters as unknown as Json })
  if (error) throw error
  console.log(`jobs waiting to be embedded (first page, up to 1000): ${data?.length ?? 0}`)
} else {
  console.log('usage: embed:batch submit|collect|status|count')
}
