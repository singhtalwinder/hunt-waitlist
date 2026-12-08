/**
 * Fills `job_places` (the state or region each listing names) for jobs that were stored before the table existed.
 *
 *   npm run jobs:places             count what would be set, per country; changes nothing
 *   npm run jobs:places -- --apply  write it (after migration 20261208000056 is applied)
 *
 * Reads by id (keyset, not offset) a page at a time and writes each page as it goes, so it is cheap on a busy
 * database and safe to stop and re-run: rows that exist are left alone. It only writes to `job_places`, never to
 * `jobs`, whose vector index makes every row update slow.
 *
 * Then set JOB_PLACES=1 so new jobs are stamped on ingest and the shortlist searches by place.
 */
import { jobPlaces } from '../src/lib/match/place'
import { createServiceClient } from '../src/lib/supabase/service'

const apply = process.argv.includes('--apply')
const db = createServiceClient()

const PAGE = 1000
const CHUNK = 500
const PAUSE_MS = 100
const perCountry = new Map<string, { placed: number; total: number }>()
let seen = 0
let written = 0
let after = ''

const retry = async <T,>(label: string, run: () => PromiseLike<{ data: T; error: { message: string } | null }>): Promise<T> => {
  for (let attempt = 1; ; attempt++) {
    const { data, error } = await run()
    if (!error) return data
    if (attempt >= 5) throw new Error(`${label}: ${error.message}`)
    console.warn(`  ${label} failed (attempt ${attempt}): ${error.message}`)
    await new Promise((r) => setTimeout(r, 2000 * attempt))
  }
}

for (;;) {
  const page = await retry('read', () => {
    let q = db.from('jobs').select('id, location_raw, countries').eq('status', 'active').order('id').limit(PAGE)
    if (after) q = q.gt('id', after)
    return q
  })
  if (!page || page.length === 0) break
  after = page[page.length - 1].id
  seen += page.length

  const rows: { job_id: string; place: string }[] = []
  for (const job of page) {
    const countries = job.countries ?? []
    const places = jobPlaces(job.location_raw, countries)
    for (const c of countries) {
      const row = perCountry.get(c) ?? { placed: 0, total: 0 }
      row.total += 1
      if (places.some((p) => p.startsWith(`${c}-`))) row.placed += 1
      perCountry.set(c, row)
    }
    // A job that names no place we know gets no rows, which the shortlist treats as "never ruled out".
    for (const place of places) rows.push({ job_id: job.id, place })
  }
  if (apply) {
    for (let i = 0; i < rows.length; i += CHUNK) {
      await retry('write', () => db.from('job_places').upsert(rows.slice(i, i + CHUNK), { onConflict: 'job_id,place', ignoreDuplicates: true }))
    }
    written += rows.length
    await new Promise((r) => setTimeout(r, PAUSE_MS))
  }
  if ((seen / PAGE) % 20 === 0) console.log(`  ${seen} jobs read, ${written} place rows written`)
}

console.log(`${seen} active jobs`)
for (const [c, r] of [...perCountry].sort((a, b) => b[1].total - a[1].total).slice(0, 12)) console.log(`  ${c}  ${r.placed}/${r.total} name a place we know`)
console.log(apply ? `wrote ${written} place rows` : 'Dry run. Pass --apply to write.')
