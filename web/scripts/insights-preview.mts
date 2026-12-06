/**
 * Builds a hiring-insights report from production data and prints it, without saving or emailing anything.
 *
 *   npm run insights:preview -- weekly            latest complete week
 *   npm run insights:preview -- monthly 2026-11
 *   npm run insights:preview -- daily 2026-12-05 --png
 *
 * `--png` also writes every card (1600x900 and 1200x630) to .insights-preview/<kind>-<period>/.
 * `--candidates` lists every finding the data supported, not just the ones the ranker picked.
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { renderCard } from '@/lib/insights/cards/render'
import { loadExcludedCompanyIds, loadRates } from '@/lib/insights/data'
import { isInsightKind, latestComplete, parsePeriodKey } from '@/lib/insights/periods'
import { buildReport } from '@/lib/insights/report'
import { recentFindings } from '@/lib/insights/store'
import { postLength } from '@/lib/social/job-tweet'
import { createServiceClient } from '@/lib/supabase/service'

const args = process.argv.slice(2).filter((a) => !a.startsWith('--'))
const flags = new Set(process.argv.slice(2).filter((a) => a.startsWith('--')))
const kind = args[0] ?? 'weekly'
if (!isInsightKind(kind)) throw new Error(`Unknown kind "${kind}". Use daily, weekly, monthly, quarterly or yearly.`)
const period = args[1] ? parsePeriodKey(kind, args[1]) : latestComplete(kind, new Date())
if (!period) throw new Error(`"${args[1]}" is not a valid ${kind} period key`)

const db = createServiceClient()
const started = Date.now()
const [rates, exclude, recent] = await Promise.all([loadRates(), loadExcludedCompanyIds(db), recentFindings(db, kind, period.key)])
const { payload, candidates } = await buildReport({ db, period, rates, exclude, recent, siteUrl: process.env.NEXT_PUBLIC_SITE_URL ?? 'https://hunt.careers' })

console.log(`\n${payload.title}  (${((Date.now() - started) / 1000).toFixed(1)}s, ${exclude.length} recruiters excluded)`)
console.log(`${payload.coverage.roles.toLocaleString()} roles, ${payload.coverage.employers.toLocaleString()} employers, compared with ${payload.coverage.baselineLabel}`)
if (payload.theme) console.log(`Theme: ${payload.theme}`)
console.log(`\nTL;DR\n${payload.tldr}\n`)
console.log('Findings')
for (const f of payload.findings) console.log(`  [${f.score.toFixed(1)}] ${f.id}\n      ${f.headline}`)
if (flags.has('--candidates')) {
  console.log('\nAll candidates')
  for (const f of [...candidates].sort((a, b) => b.score - a.score)) console.log(`  [${f.score.toFixed(1)}] ${f.id}  (n=${f.sample})`)
}
console.log(`\nX post (${postLength(payload.x.post)} characters)\n${'-'.repeat(60)}\n${payload.x.post}\n${'-'.repeat(60)}`)
console.log(`\nThread: ${payload.x.thread.length} posts, longest ${Math.max(...payload.x.thread.map(postLength))} characters`)
if (payload.dataset) console.log(`Dataset: ${payload.dataset.map((t) => `${t.name} (${t.rows.length})`).join(', ')}`)

if (flags.has('--png')) {
  const dir = join('.insights-preview', `${kind}-${period.key}`)
  mkdirSync(dir, { recursive: true })
  for (const card of payload.cards) {
    for (const variant of ['x', 'og'] as const) {
      const res = await renderCard(card, payload.frame, { variant })
      writeFileSync(join(dir, `${card.id}-${variant}.png`), Buffer.from(await res.arrayBuffer()))
    }
  }
  console.log(`\nWrote ${payload.cards.length * 2} images to web/${dir}`)
}
