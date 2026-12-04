/**
 * Dry run of the real detection path with the agent switched on, plus what evaluation would decide.
 *   npm run agent-detect -- cam.ac.uk leo-pharma.com
 * Reads only; nothing is written.
 */
import { closeBrowser } from '../src/lib/engine/browser'
import { AUTO_APPROVE_CONFIDENCE } from '../src/lib/engine/discover'
import { detectSource } from '../src/lib/engine/detect'
import { sampleJobRegion } from '../src/lib/engine/discovery/agent'
import { runExtractor } from '../src/lib/engine/extract'
import { companyMarketRegion, parseLocation } from '../src/lib/engine/location'
import { evaluationPlacement, qualifyJobs } from '../src/lib/engine/qualify'
import { validateJobs } from '../src/lib/engine/validate'
import { createServiceClient } from '../src/lib/supabase/service'

const db = createServiceClient()
const rows: Record<string, unknown>[] = []
for (const domain of process.argv.slice(2)) {
  const { data: c } = await db.from('companies').select('name, domain, website, careers_url, status, review_reason, region, hq_country, country').eq('domain', domain).maybeSingle()
  if (!c) continue
  console.log(`\n## ${c.name}  (today: ${c.status} — ${(c.review_reason ?? '').slice(0, 70)})`)
  const t0 = Date.now()
  const report = await detectSource({ name: c.name, domain: c.domain, website: c.website, careersUrl: c.careers_url }, { allowBrowser: true, allowAgent: true, allowSlugProbe: true })
  const d = report.detection
  const agentLines = report.attempts.filter((a) => a.startsWith('agent ') && !a.startsWith('agent  ')).join(' | ')
  console.log(`  detection: ${d ? `${d.recipe.method} conf ${d.confidence} jobs ${d.jobsFound} region ${d.region ?? '-'}` : 'none'}\n  evidence: ${d?.evidence ?? '-'}\n  ${agentLines}`)
  let verdict = 'rejected: no source'
  if (d) {
    const result = await runExtractor(d.recipe).catch((e: Error) => {
      console.log(`  scrape failed: ${e.message}`)
      return null
    })
    const valid = result ? validateJobs(result.jobs).valid : []
    const q = qualifyJobs(valid)
    const known = valid.filter((j) => parseLocation(j.location, { countryCodes: j.countryCodes, workplace: j.workplace }).inRegion !== null).length
    const unlocated = valid.length > 0 && known / valid.length < 0.5
    const home = companyMarketRegion(c)
    const early = evaluationPlacement(q, home)
    const sampled = unlocated && !early.placed ? d.region ?? (await sampleJobRegion(valid.map((j) => j.url), { useLlm: true })).region : null
    const place = evaluationPlacement(q, home, sampled)
    if (q.jobs === 0) verdict = 'candidate: source found but no open roles right now'
    else if (!place.placed) verdict = `rejected: none of ${q.jobs} roles has a usable location`
    else if (d.confidence < AUTO_APPROVE_CONFIDENCE) verdict = `candidate: source is a guess (${d.evidence.slice(0, 60)})`
    else verdict = `ACTIVE (${q.jobs} jobs, region ${place.region}${place.how === 'samples' ? ' from sampled job pages' : place.how === 'company' ? ' from company' : ''})`
  }
  console.log(`  evaluation would be: ${verdict}`)
  rows.push({ company: c.name, before: c.status, after: verdict.split(':')[0].split(' ')[0], recipe: d?.recipe.method ?? '-', conf: d?.confidence ?? '-', secs: Math.round((Date.now() - t0) / 1000) })
}
console.table(rows)
await closeBrowser()
