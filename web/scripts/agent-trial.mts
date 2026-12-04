/**
 * Dry-run trial of AI-guided job discovery. Reads companies, never writes.
 *   npm run agent-trial -- cam.ac.uk massgeneralbrigham.org qiagen.com leo-pharma.com tryterra.co
 *
 * For each domain: the agent finds the jobs list; the recipe it produced is then run by the normal
 * scraper with no AI; a few stored links are re-checked with the delist verifier.
 */
import { closeBrowser } from '../src/lib/engine/browser'
import { discoverJobsWithAgent } from '../src/lib/engine/discovery/agent'
import { runExtractor } from '../src/lib/engine/extract'
import { parseLocation } from '../src/lib/engine/location'
import { qualifyJobs, isInMarket } from '../src/lib/engine/qualify'
import { verifyJobUrl } from '../src/lib/engine/verify'
import { validateJobs } from '../src/lib/engine/validate'
import { createServiceClient } from '../src/lib/supabase/service'

const domains = process.argv.slice(2)
const db = createServiceClient()
let totalCost = 0
const summary: Record<string, unknown>[] = []

for (const domain of domains) {
  const { data: c } = await db.from('companies').select('name, domain, website, careers_url').eq('domain', domain).maybeSingle()
  if (!c) {
    console.log(`\n## ${domain}: not in database`)
    continue
  }
  const startUrl = c.careers_url ?? c.website ?? `https://${c.domain}`
  console.log(`\n## ${c.name} (${c.domain}) start ${startUrl}`)
  const t0 = Date.now()
  const out = await discoverJobsWithAgent({ name: c.name, domain: c.domain, startUrl, allowBrowser: true })
  totalCost += out.usage.costUsd
  for (const s of out.trail) console.log(`  [${s.kind}${s.rendered ? ' render' : ''}] ${s.url}\n      ${s.detail}`)
  console.log(`  => ${out.status}: ${out.reason}`)

  const row: Record<string, unknown> = { company: c.name, status: out.status, agentJobs: out.jobs.length, by: out.extractedBy, calls: out.usage.calls, tokens: `${out.usage.inputTokens}/${out.usage.outputTokens}`, usd: +out.usage.costUsd.toFixed(4), secs: Math.round((Date.now() - t0) / 1000) }

  if (out.recipe) {
    row.noise = out.sampleNoise
    row.recipe = `${out.recipeKind}${out.recipeCheck ? ` p${out.recipeCheck.precision.toFixed(2)}/r${out.recipeCheck.recall.toFixed(2)}` : ''}`
    row.region = out.region
    console.log(`  recipe ${out.recipeKind} ${JSON.stringify(out.recipe)} check=${JSON.stringify(out.recipeCheck)} region=${out.region} paginated=${out.paginated}${out.nextPageUrl ? ` next=${out.nextPageUrl}` : ''}${out.approxTotal ? ` total=${out.approxTotal}` : ''}`)
    // Part 2 proof: the stored recipe, run with no AI.
    try {
      const run = await runExtractor(out.recipe)
      const { valid } = validateJobs(run.jobs)
      const q = qualifyJobs(valid)
      const withLoc = valid.filter((j) => j.location).length
      const sampleRegions = out.samples.map((s) => parseLocation(s.location, { countryCodes: s.countryCode ? [s.countryCode] : [] }).regions.join('/') || '?')
      console.log(`  scraper (no AI): ${valid.length} valid jobs, ${withLoc} with location, in-market(as-is)=${isInMarket(q)}; sample regions ${sampleRegions.join(', ')}`)
      row.scraperJobs = valid.length
      row.withLocation = withLoc
      row.inMarketAsIs = isInMarket(q)
      row.sampleRegions = sampleRegions.join(',')
      // Re-checkable links: the delist verifier must call live jobs "open".
      const check = valid.slice(0, 5).map((j) => j.url)
      const verdicts = await Promise.all(check.map((u) => verifyJobUrl(u)))
      console.log(`  verify links: ${verdicts.map((v) => v.state + ('reason' in v ? `(${v.reason})` : '')).join(', ')}`)
      row.linksOpen = `${verdicts.filter((v) => v.state === 'open').length}/${verdicts.length}`
      console.log(`  first jobs: ${valid.slice(0, 3).map((j) => `${j.title} | ${j.location ?? '-'}`).join(' ;; ')}`)
    } catch (err) {
      console.log(`  scraper failed: ${(err as Error).message}`)
      row.scraperError = (err as Error).message.slice(0, 80)
    }
  }
  summary.push(row)
}
console.log('\n=== SUMMARY ===')
console.table(summary)
console.log(`total AI cost $${totalCost.toFixed(4)}`)
await closeBrowser()
