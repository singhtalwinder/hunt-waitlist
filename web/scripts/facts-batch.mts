/**
 * Runs the job-facts batch flow by hand, the same code the hourly and ten-minute schedules run.
 *
 *   npm run facts:batch -- submit [--limit 5] [--countries US,GB]   claim the next unread postings and send them as a batch
 *   npm run facts:batch -- collect                                  store the answers of any batch that has finished
 *   npm run facts:batch -- status                                   postings waiting in each batch, and how many were read in the last day
 *
 * `submit` without `--countries` reads any country (the schedule limits itself to countries candidates picked).
 */
import { collectJobFactsBatches, submitJobFactsBatch } from '../src/lib/engine/facts/batch'
import { createServiceClient } from '../src/lib/supabase/service'

const args = process.argv.slice(2)
const command = args[0]
const flag = (name: string) => {
  const i = args.indexOf(`--${name}`)
  return i >= 0 ? args[i + 1] : undefined
}
const db = createServiceClient()

if (command === 'submit') {
  const countries = flag('countries')?.split(',').map((c) => c.trim().toUpperCase()).filter(Boolean) ?? null
  console.log(await submitJobFactsBatch(db, { limit: Number(flag('limit') ?? 5), dailyCap: Number(flag('cap') ?? 100_000), countries }))
} else if (command === 'collect') {
  console.log(await collectJobFactsBatches(db))
} else if (command === 'status') {
  const { data, error } = await db.from('job_facts').select('model').or('model.like.batch:*,model.eq.batching,model.eq.unreadable').limit(5000)
  if (error) throw error
  const byModel: Record<string, number> = {}
  for (const row of data ?? []) byModel[row.model] = (byModel[row.model] ?? 0) + 1
  console.log(byModel)
  const since = new Date(Date.now() - 24 * 3_600_000).toISOString()
  const { count } = await db.from('job_facts').select('job_id', { count: 'exact', head: true }).gte('extracted_at', since)
  console.log(`claimed or read in the last 24h: ${count}`)
} else {
  console.log('usage: facts:batch submit|collect|status')
}
