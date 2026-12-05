/**
 * Re-checks companies parked as "Source is a guess (Guessed slug …)" against the board-ownership evidence in
 * `confirmBoardOwner` (postings that link to, or name, the company's own site).
 *
 *   npm run guesses:confirm -- --dry [--limit 200]    list what would be confirmed, write nothing
 *   npm run guesses:confirm -- --apply [--limit 200]  evaluate the confirmed ones now (plain HTTP, no browser)
 *   add --model to also read the homepage and a few postings of the rest and let a model judge (a fraction of a cent each)
 *
 * Only companies whose guess is confirmed are touched. The rest stay parked for a person to look at.
 */
import { checkBoardBelongs, type BoardVerdict } from '../src/lib/engine/discovery/board-check'
import { confirmBoardOwner } from '../src/lib/engine/discovery/board-evidence'
import { evaluateCandidate } from '../src/lib/engine/discover'
import { runExtractor } from '../src/lib/engine/extract'
import { fetchHtml, mapLimit } from '../src/lib/engine/http'
import { validateJobs } from '../src/lib/engine/validate'
import { createServiceClient } from '../src/lib/supabase/service'

const args = process.argv.slice(2)
const apply = args.includes('--apply')
const useModel = args.includes('--model')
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
const unconfirmed: { row: Row; jobs: number; list: { title: string; url: string; location?: string | null; description?: string | null }[] }[] = []
const failed: Row[] = []
await mapLimit(batch, 4, async (row) => {
  const recipe = { method: row.method as never, atsSlug: row.ats_slug ?? undefined, url: row.url ?? undefined, config: (row.config ?? {}) as Record<string, unknown> }
  try {
    const result = await runExtractor(recipe)
    const jobs = validateJobs(result.jobs).valid
    const how = await confirmBoardOwner(recipe, { domain: row.companies.domain }, jobs)
    if (how) confirmed.push({ row, how, jobs: jobs.length })
    else unconfirmed.push({ row, jobs: jobs.length, list: jobs.map((j) => ({ title: j.title, url: j.url, location: j.location, description: j.description })) })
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

// Links and text couldn't settle these. Look at the company's homepage next to a few postings and ask a model.
const modelVerdicts: { row: Row; verdict: BoardVerdict; reason: string; jobs: number }[] = []
if (useModel) {
  await mapLimit(unconfirmed.filter((u) => u.jobs > 0), 6, async (u) => {
    const home = await fetchHtml(`https://${u.row.companies.domain}`, { retries: 0, timeoutMs: 10_000 }).then((r) => r.body).catch(() => null)
    const out = await checkBoardBelongs({ name: u.row.companies.name, domain: u.row.companies.domain }, home, u.list)
    modelVerdicts.push({ row: u.row, jobs: u.jobs, ...out })
  })
  const tally: Record<string, number> = {}
  for (const m of modelVerdicts) tally[m.verdict] = (tally[m.verdict] ?? 0) + 1
  console.log('model verdicts', tally)
  for (const verdict of ['same', 'different', 'unsure'] as const) {
    for (const m of modelVerdicts.filter((x) => x.verdict === verdict).slice(0, 14)) {
      console.log(`  ${verdict.toUpperCase().padEnd(9)} ${m.row.companies.domain.padEnd(28)} ${m.row.companies.name.slice(0, 24).padEnd(24)} ${m.row.method}:${m.row.ats_slug} (${m.jobs}) — ${m.reason}`)
    }
  }
}

if (apply) {
  const out: Record<string, number> = {}
  const approve = [...confirmed.map((c) => c.row), ...modelVerdicts.filter((m) => m.verdict === 'same').map((m) => m.row)]
  console.log(`evaluating ${approve.length}`)
  await mapLimit(approve, 4, async (row) => {
    const r = await evaluateCandidate(db, row.company_id, { allowBrowser: false, allowLlm: useModel, allowAgent: false }).catch((e: Error) => ({ status: 'error', reason: e.message }))
    out[r.status] = (out[r.status] ?? 0) + 1
  })
  console.log('evaluated', out)
}
