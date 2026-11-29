/**
 * Runs every active company's stored recipe without writing jobs or health, and reports how many
 * would succeed. Exits non-zero below the target success rate.
 *
 *   npm run dry-run                       all active companies
 *   npm run dry-run -- --limit 200        a random sample
 *   npm run dry-run -- --method workday   one method only
 *   npm run dry-run -- --target 0.9       success-rate threshold (default 0.9)
 */
import { selectAll } from '@/lib/db/paginate'
import { closeBrowser } from '@/lib/engine/browser'
import { mapLimit } from '@/lib/engine/http'
import { scrapeCompany, type ScrapeOutcome } from '@/lib/engine/scrape'
import { needsBrowser } from '@/lib/engine/types'
import { createServiceClient } from '@/lib/supabase/service'

const args = process.argv.slice(2)
const option = (name: string) => {
  const i = args.indexOf(name)
  return i >= 0 ? args[i + 1] : undefined
}
const LIMIT = Number(option('--limit')) || Infinity
const METHOD = option('--method')
const TARGET = Number(option('--target')) || 0.9

interface Target {
  id: string
  domain: string
  method: string | null
}

const isSuccess = (o: ScrapeOutcome) => o.wouldBe === 'success' || o.wouldBe === 'unchanged'

async function main() {
  const db = createServiceClient()
  const companies = await selectAll<{ id: string; domain: string; company_sources: { method: string } | null }>((from, to) =>
    db.from('companies').select('id, domain, company_sources(method)').eq('status', 'active').order('id').range(from, to),
  )
  let targets: Target[] = companies
    .map((c) => ({ id: c.id, domain: c.domain, method: c.company_sources?.method ?? null }))
    .filter((t) => !METHOD || t.method === METHOD)
  if (Number.isFinite(LIMIT)) targets = targets.sort(() => Math.random() - 0.5).slice(0, LIMIT)

  const batchId = `dry-run:${new Date().toISOString()}`
  const fetchTargets = targets.filter((t) => !needsBrowser(t.method))
  const browserTargets = targets.filter((t) => needsBrowser(t.method))
  console.log(`Dry run over ${targets.length} companies (${browserTargets.length} need a browser)`)

  const outcomes: { target: Target; outcome: ScrapeOutcome | null; crash?: string }[] = []
  let done = 0
  const run = async (t: Target) => {
    try {
      outcomes.push({ target: t, outcome: await scrapeCompany(db, t.id, { dryRun: true, batchId }) })
    } catch (err) {
      outcomes.push({ target: t, outcome: null, crash: (err as Error).message })
    }
    done += 1
    if (done % 100 === 0) console.log(`  ${done}/${targets.length}`)
  }
  await Promise.all([mapLimit(fetchTargets, 12, run), mapLimit(browserTargets, 2, run)])

  const byMethod = new Map<string, { total: number; ok: number }>()
  const failures = new Map<string, { domain: string; method: string | null; error: string }[]>()
  for (const { target, outcome, crash } of outcomes) {
    const m = target.method ?? 'none'
    const stats = byMethod.get(m) ?? { total: 0, ok: 0 }
    stats.total += 1
    if (outcome && isSuccess(outcome)) {
      stats.ok += 1
    } else {
      const key = crash ? 'infra' : outcome!.wouldBe === 'error' ? (outcome!.errorClass ?? 'unknown') : outcome!.wouldBe
      const list = failures.get(key) ?? []
      list.push({ domain: target.domain, method: target.method, error: crash ?? outcome!.error ?? `${outcome!.jobsFound} jobs` })
      failures.set(key, list)
    }
    byMethod.set(m, stats)
  }

  const ok = outcomes.filter((o) => o.outcome && isSuccess(o.outcome)).length
  const rate = outcomes.length ? ok / outcomes.length : 0
  console.log('\nBy method:')
  for (const [m, s] of [...byMethod].sort((a, b) => b[1].total - a[1].total)) {
    console.log(`  ${m.padEnd(16)} ${String(s.ok).padStart(5)}/${String(s.total).padEnd(5)} ${((s.ok / s.total) * 100).toFixed(1)}%`)
  }
  console.log('\nFailures:')
  for (const [key, list] of [...failures].sort((a, b) => b[1].length - a[1].length)) {
    console.log(`  ${key}: ${list.length}`)
    for (const f of list.slice(0, 8)) console.log(`    ${f.domain} (${f.method}) ${f.error.slice(0, 140)}`)
  }
  console.log(`\nSuccess rate: ${(rate * 100).toFixed(1)}% (${ok}/${outcomes.length}), target ${(TARGET * 100).toFixed(0)}%`)
  if (rate < TARGET) process.exitCode = 1
}

main()
  .catch((err) => {
    console.error(err)
    process.exitCode = 1
  })
  .finally(() => closeBrowser())
