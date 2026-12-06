/**
 * Dry run of AI-guided detection over a spread of stuck companies. Reads only; nothing is written.
 *   npm run agent-batch -- --n 50 --concurrency 4 --out /tmp/agent-batch.json
 *
 * Picks companies from each way discovery got stuck, runs the real `detectSource` with the agent on, then
 * applies the same placement and approval rules as `evaluateCandidate` to say what each would become.
 */
import fs from 'node:fs'
import { closeBrowser } from '../src/lib/engine/browser'
import { detectSource } from '../src/lib/engine/detect'
import { AUTO_APPROVE_CONFIDENCE } from '../src/lib/engine/discover'
import { sampleJobRegion } from '../src/lib/engine/discovery/agent'
import { runExtractor } from '../src/lib/engine/extract'
import { mapLimit } from '../src/lib/engine/http'
import { companyMarketRegion, parseLocation } from '../src/lib/engine/location'
import { evaluationPlacement, qualifyJobs } from '../src/lib/engine/qualify'
import { validateJobs } from '../src/lib/engine/validate'
import { verifyJobUrl } from '../src/lib/engine/verify'
import { createServiceClient } from '../src/lib/supabase/service'

const args = process.argv.slice(2)
const opt = (name: string, fallback: string) => {
  const i = args.indexOf(name)
  return i >= 0 ? args[i + 1] : fallback
}
const N = Number(opt('--n', '50'))
const CONCURRENCY = Number(opt('--concurrency', '4'))
const OUT = opt('--out', '/tmp/agent-batch.json')
const RESUME = args.includes('--resume')
const EXCLUDE = new Set([
  'cam.ac.uk',
  'massgeneralbrigham.org',
  'qiagen.com',
  'leo-pharma.com',
  'tryterra.co',
])
const PER_COMPANY_MS = 5 * 60_000
const isPlaceholder = (domain: string) => domain.endsWith('.invalid')

const db = createServiceClient()

type Row = { name: string; domain: string; website: string | null; careers_url: string | null; status: string; review_reason: string | null; region: string | null; hq_country: string | null; country: string | null }
const COLUMNS = 'name, domain, website, careers_url, status, review_reason, region, hq_country, country'

/** Each way discovery got stuck, and how many of the batch to take from it. */
const CATEGORIES: { label: string; share: number; query: () => PromiseLike<{ data: Row[] | null }> }[] = [
  { label: 'rejected: no usable location', share: 0.24, query: () => db.from('companies').select(COLUMNS).eq('status', 'rejected').ilike('review_reason', 'None of the % roles has a usable location').limit(400) },
  { label: 'candidate: no readable source', share: 0.36, query: () => db.from('companies').select(COLUMNS).eq('status', 'candidate').ilike('review_reason', 'No readable job source%').not('careers_url', 'is', null).limit(700) },
  { label: 'rejected: no job source on site', share: 0.12, query: () => db.from('companies').select(COLUMNS).eq('status', 'rejected').eq('review_reason', 'No job source found on the site').limit(400) },
  { label: 'candidate: unsupported ATS page', share: 0.12, query: () => db.from('companies').select(COLUMNS).eq('status', 'candidate').ilike('review_reason', 'Careers page uses%').limit(100) },
  { label: 'candidate: never evaluated', share: 0.16, query: () => db.from('companies').select(COLUMNS).eq('status', 'candidate').is('evaluated_at', null).not('careers_url', 'is', null).limit(400) },
]

const shuffle = <T,>(xs: T[]) => xs.map((x) => [Math.random(), x] as const).sort((a, b) => a[0] - b[0]).map((p) => p[1])

interface Result {
  category: string
  name: string
  domain: string
  before: string
  after: string
  verdict: string
  recipe: string
  confidence: number | null
  jobs: number
  agentUsd: number
  secs: number
  evidence: string
  error?: string
  linksOpen?: string
}

async function evaluate(c: Row, category: string): Promise<Result> {
  const t0 = Date.now()
  const base = { category, name: c.name, domain: c.domain, before: c.status }
  try {
    const run = async (): Promise<Result> => {
      const report = await detectSource({ name: c.name, domain: c.domain, website: c.website, careersUrl: c.careers_url }, { allowBrowser: true, allowAgent: true, allowSlugProbe: true })
      const d = report.detection
      const usd = report.attempts.reduce((sum, a) => sum + (Number(/^agent \w+: .*\(\$([\d.]+)\)$/.exec(a)?.[1]) || 0), 0)
      if (!d) return { ...base, after: 'rejected', verdict: 'no source found', recipe: '-', confidence: null, jobs: 0, agentUsd: usd, secs: Math.round((Date.now() - t0) / 1000), evidence: report.attempts.filter((a) => a.startsWith('agent ') && !a.startsWith('agent  ')).join(' | ').slice(0, 200) }

      const result = await runExtractor(d.recipe).catch(() => null)
      const valid = result ? validateJobs(result.jobs).valid : []
      const q = qualifyJobs(valid)
      const known = valid.filter((j) => parseLocation(j.location, { countryCodes: j.countryCodes, workplace: j.workplace }).inRegion !== null).length
      const unlocated = valid.length > 0 && known / valid.length < 0.5
      const home = companyMarketRegion(c)
      const early = evaluationPlacement(q, home)
      const sampled = unlocated && !early.placed ? d.region ?? (await sampleJobRegion(valid.map((j) => j.url), { useLlm: true }).catch(() => null))?.region ?? null : null
      const place = evaluationPlacement(q, home, sampled)

      let after: string
      let verdict: string
      if (q.jobs === 0) [after, verdict] = ['candidate', 'source found but no open roles right now']
      else if (!place.placed) [after, verdict] = ['rejected', `none of ${q.jobs} roles has a usable location`]
      else if (d.confidence < AUTO_APPROVE_CONFIDENCE) [after, verdict] = ['candidate', `source is a guess (${d.recipe.method} ${d.confidence})`]
      else [after, verdict] = ['active', `${q.jobs} jobs, region ${place.region ?? '?'}${place.how === 'samples' ? ' (from sampled pages)' : place.how === 'company' ? ' (from company)' : ''}`]

      let linksOpen: string | undefined
      if (after === 'active' && valid.length) {
        const verdicts = await Promise.all(valid.slice(0, 3).map((j) => verifyJobUrl(j.url)))
        linksOpen = `${verdicts.filter((v) => v.state === 'open').length}/${verdicts.length}`
      }
      return { ...base, after, verdict, recipe: d.recipe.method, confidence: d.confidence, jobs: valid.length, agentUsd: usd, secs: Math.round((Date.now() - t0) / 1000), evidence: d.evidence.slice(0, 160), linksOpen }
    }
    return await Promise.race([run(), new Promise<Result>((_, reject) => setTimeout(() => reject(new Error('timed out')), PER_COMPANY_MS))])
  } catch (err) {
    return { ...base, after: base.before, verdict: 'error', recipe: '-', confidence: null, jobs: 0, agentUsd: 0, secs: Math.round((Date.now() - t0) / 1000), evidence: '', error: (err as Error).message.slice(0, 160) }
  }
}

const prior: Result[] = RESUME && fs.existsSync(OUT) ? (JSON.parse(fs.readFileSync(OUT, 'utf8')) as Result[]) : []
const picked: { row: Row; category: string }[] = []
const seen = new Set([...EXCLUDE, ...prior.map((r) => r.domain)])
const buckets: { row: Row; category: string }[][] = []
// --only "no readable" runs one category (its whole share becomes N); --regions us,uk keeps companies of those regions.
const ONLY = opt('--only', '').toLowerCase()
const REGIONS = opt('--regions', '').split(',').filter(Boolean)
for (const cat of ONLY ? CATEGORIES.filter((c) => c.label.toLowerCase().includes(ONLY)) : CATEGORIES) {
  const { data } = await cat.query()
  const take = ONLY ? N : Math.round(N * cat.share)
  const rows = shuffle((data ?? []).filter((r) => !seen.has(r.domain) && !isPlaceholder(r.domain) && (!REGIONS.length || REGIONS.includes(r.region ?? '')))).slice(0, take)
  for (const row of rows) seen.add(row.domain)
  buckets.push(rows.map((row) => ({ row, category: cat.label })))
}
// Interleave categories so a stall in one bucket still samples the others.
for (let i = 0; i < Math.max(0, ...buckets.map((b) => b.length)); i++) {
  for (const b of buckets) if (b[i]) picked.push(b[i])
}
console.log(`${prior.length ? `Resuming with ${prior.length} already done. ` : ''}Trying ${picked.length} more companies, ${CONCURRENCY} at a time\n`)

const results: Result[] = [...prior]
await mapLimit(picked, CONCURRENCY, async ({ row, category }) => {
  const r = await evaluate(row, category)
  results.push(r)
  console.log(`[${results.length}/${picked.length}] ${r.name} (${r.domain}) ${r.before} → ${r.after}  ${r.verdict}  ${r.recipe}${r.error ? `  ERROR ${r.error}` : ''}  ${r.secs}s`)
  fs.writeFileSync(OUT, JSON.stringify(results, null, 1))
})

const count = (xs: Result[], key: (r: Result) => string) => xs.reduce<Record<string, number>>((a, r) => ((a[key(r)] = (a[key(r)] ?? 0) + 1), a), {})
console.log('\n=== BY OUTCOME ===', count(results, (r) => `${r.before} → ${r.after}`))
console.log('=== BY CATEGORY ===')
for (const cat of CATEGORIES) {
  const rs = results.filter((r) => r.category === cat.label)
  if (rs.length) console.log(cat.label.padEnd(36), `n=${rs.length}`, count(rs, (r) => r.after))
}
console.log('=== RECIPES USED ===', count(results.filter((r) => r.after === 'active'), (r) => r.recipe))
console.log(`total agent cost $${results.reduce((s, r) => s + r.agentUsd, 0).toFixed(4)}  ·  active jobs ${results.filter((r) => r.after === 'active').reduce((s, r) => s + r.jobs, 0)}  ·  errors ${results.filter((r) => r.error).length}`)
await closeBrowser()
