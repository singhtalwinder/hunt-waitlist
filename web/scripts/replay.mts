/**
 * Debug a scrape locally without deploying anything.
 *
 *   npm run replay -- stripe.com             dry-run the stored recipe for a company
 *   npm run replay -- stripe.com --write     same, but write jobs and health like production
 *   npm run replay -- --recipe greenhouse:stripe
 *   npm run replay -- --recipe html:https://acme.com/careers
 *   npm run replay -- --detect acme.com [--browser]
 */
import { closeBrowser } from '@/lib/engine/browser'
import { detectSource } from '@/lib/engine/detect'
import { runExtractor } from '@/lib/engine/extract'
import { scrapeCompany } from '@/lib/engine/scrape'
import { SOURCE_METHODS, type Recipe, type SourceMethod } from '@/lib/engine/types'
import { validateJobs } from '@/lib/engine/validate'
import { createServiceClient } from '@/lib/supabase/service'

const args = process.argv.slice(2)
const flag = (name: string) => args.includes(name)
const option = (name: string) => {
  const i = args.indexOf(name)
  return i >= 0 ? args[i + 1] : undefined
}

function parseRecipe(spec: string): Recipe {
  const [method, ...rest] = spec.split(':')
  const value = rest.join(':')
  if (!(SOURCE_METHODS as readonly string[]).includes(method)) throw new Error(`Unknown method ${method}`)
  return /^https?:/.test(value) ? { method: method as SourceMethod, url: value } : { method: method as SourceMethod, atsSlug: value }
}

async function main() {
  const recipeSpec = option('--recipe')
  const detectDomain = option('--detect')

  if (recipeSpec) {
    const started = Date.now()
    const result = await runExtractor(parseRecipe(recipeSpec))
    const { valid, invalid } = validateJobs(result.jobs)
    console.log({ raw: result.jobs.length, valid: valid.length, invalid: invalid.length, complete: result.complete, ms: Date.now() - started })
    console.log(valid.slice(0, 3).map((j) => ({ ...j, description: j.description?.slice(0, 120) })))
    if (invalid.length) console.log('First invalid:', invalid[0])
    return
  }

  if (detectDomain) {
    const report = await detectSource({ name: detectDomain.split('.')[0], domain: detectDomain }, { allowBrowser: flag('--browser'), allowLlm: flag('--llm') })
    console.log(report.attempts.join('\n'))
    console.log(report.detection ?? 'No source found')
    console.log('Careers pages found:')
    console.table(report.discoveredPages)
    return
  }

  const target = args.find((a) => !a.startsWith('--'))
  if (!target) throw new Error('Pass a company domain or id, --recipe, or --detect')
  const db = createServiceClient()
  const column = /^[0-9a-f-]{36}$/.test(target) ? 'id' : 'domain'
  const { data: company, error } = await db.from('companies').select('id, name').eq(column, target).single()
  if (error) throw new Error(`Company ${target} not found: ${error.message}`)
  const outcome = await scrapeCompany(db, company.id, { dryRun: !flag('--write'), batchId: 'replay' })
  console.log(company.name, outcome)
}

main()
  .catch((err) => {
    console.error(err)
    process.exitCode = 1
  })
  .finally(() => closeBrowser())
