/**
 * Re-checks companies parked as "Source is a guess (Guessed slug …)" against the board-ownership evidence in
 * `confirmBoardOwner` (postings that link to, or name, the company's own site).
 *
 *   npm run guesses:confirm -- --dry [--limit 200]    list what would be confirmed, write nothing
 *   npm run guesses:confirm -- --apply [--limit 200]  evaluate the confirmed ones now (plain HTTP, no model, no browser)
 *
 * Only companies whose guess is confirmed are touched. The rest stay parked for a person to look at.
 */
import { confirmBoardOwner } from '../src/lib/engine/discovery/board-evidence'
import { evaluateCandidate } from '../src/lib/engine/discover'
import { runExtractor } from '../src/lib/engine/extract'
import { mapLimit } from '../src/lib/engine/http'
import { validateJobs } from '../src/lib/engine/validate'
import { createServiceClient } from '../src/lib/supabase/service'

const args = process.argv.slice(2)
const apply = args.includes('--apply')
const limit = Number(args[args.indexOf('--limit') + 1]) || 200
const db = createServiceClient()

type Row = { company_id: string; method: string; ats_slug: string | null; url: string | null; config: unknown; companies: { name: string; domain: string; review_reason: string | null } }

const rows: Row[] = []
for (let from = 0; rows.length < limit * 3; from += 1000) {
  const { data, error } = await db
    .from('company_sources')
    .select('company_id, method, ats_slug, url, config, companies!inner(name, domain, review_reason, status)')
    .eq('companies.status', 'candidate')
    .like('companies.review_reason', 'Source is a guess (Guessed slug%')
    .order('company_id')
    .range(from, from + 999)
  if (error) throw error
  rows.push(...((data ?? []) as unknown as Row[]))
  if ((data ?? []).length < 1000) break
}
const batch = rows.sort(() => Math.random() - 0.5).slice(0, limit)
console.log(`${rows.length} guessed-slug companies; checking ${batch.length}`)

const confirmed: { row: Row; how: string; jobs: number }[] = []
const unconfirmed: { row: Row; jobs: number }[] = []
const failed: Row[] = []
await mapLimit(batch, 4, async (row) => {
  const recipe = { method: row.method as never, atsSlug: row.ats_slug ?? undefined, url: row.url ?? undefined, config: (row.config ?? {}) as Record<string, unknown> }
  try {
    const result = await runExtractor(recipe)
    const jobs = validateJobs(result.jobs).valid
    const how = await confirmBoardOwner(recipe, { domain: row.companies.domain }, jobs)
    if (how) confirmed.push({ row, how, jobs: jobs.length })
    else unconfirmed.push({ row, jobs: jobs.length })
  } catch {
    failed.push(row)
  }
})

console.log(`confirmed ${confirmed.length}, unconfirmed ${unconfirmed.length}, failed to read ${failed.length}`)
const byMethod: Record<string, number> = {}
for (const c of confirmed) byMethod[c.row.method] = (byMethod[c.row.method] ?? 0) + 1
console.log('confirmed by method', byMethod)
for (const c of confirmed.slice(0, 40)) console.log(`  OK   ${c.row.companies.domain.padEnd(30)} ${c.row.method}:${c.row.ats_slug} (${c.jobs} jobs) — ${c.how}`)
for (const u of unconfirmed.slice(0, 10)) console.log(`  ???  ${u.row.companies.domain.padEnd(30)} ${u.row.method}:${u.row.ats_slug} (${u.jobs} jobs)`)

if (apply) {
  const out: Record<string, number> = {}
  await mapLimit(confirmed, 4, async ({ row }) => {
    const r = await evaluateCandidate(db, row.company_id, { allowBrowser: false, allowLlm: false, allowAgent: false }).catch((e: Error) => ({ status: 'error', reason: e.message }))
    out[r.status] = (out[r.status] ?? 0) + 1
  })
  console.log('evaluated', out)
}
