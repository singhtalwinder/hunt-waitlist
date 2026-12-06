/**
 * Looks up companies our crawl found nothing for ("No job source found on the site") on the web, reads what the search
 * finds, and activates the ones whose postings read as the company's own.
 *
 *   npm run search:careers -- --limit 30 [--from wikidata]
 *
 * Each company gets one lookup (companies.search_attempted_at), and --limit is also the cap on lookups. Writes the
 * evaluation the same way the evaluation queue does, so what it activates is live.
 */
import { closeBrowser } from '../src/lib/engine/browser'
import { evaluateCandidate } from '../src/lib/engine/discover'
import { mapLimit } from '../src/lib/engine/http'
import { createServiceClient } from '../src/lib/supabase/service'

const args = process.argv.slice(2)
const limit = Number(args[args.indexOf('--limit') + 1]) || 30
const from = args.includes('--from') ? args[args.indexOf('--from') + 1] : null
const db = createServiceClient()

let q = db
  .from('companies')
  .select('id, name, domain')
  .eq('status', 'rejected')
  .like('review_reason', 'No job source found%')
  .is('search_attempted_at', null)
  .limit(2000)
if (from) q = q.eq('discovered_from', from)
const { data, error } = await q
if (error) throw error
const batch = (data ?? []).sort(() => Math.random() - 0.5).slice(0, limit)
console.log(`${data?.length ?? 0} companies eligible; looking up ${batch.length}`)

const budget = { left: limit }
const rows: { domain: string; status: string; reason: string }[] = []
await mapLimit(batch, 3, async (c) => {
  try {
    const r = await evaluateCandidate(db, c.id, { allowBrowser: true, allowLlm: true, allowAgent: true, search: budget })
    rows.push({ domain: c.domain, status: r.status, reason: r.reason })
  } catch (e) {
    rows.push({ domain: c.domain, status: 'error', reason: (e as Error).message.slice(0, 100) })
  }
})
await closeBrowser()

const tally: Record<string, number> = {}
for (const r of rows) tally[r.status] = (tally[r.status] ?? 0) + 1
console.log('results', tally, `lookups used ${limit - budget.left}`)
for (const r of rows.sort((a, b) => a.status.localeCompare(b.status))) console.log(`${r.status.padEnd(9)} ${r.domain.padEnd(28)} ${r.reason.slice(0, 190)}`)
