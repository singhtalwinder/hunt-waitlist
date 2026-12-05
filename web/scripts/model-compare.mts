/**
 * Compares models on the job-facts task before switching `AI_MODEL_FAST`.
 *
 * Takes postings already read by the current model (their stored facts are the baseline), re-reads a sample with each
 * model given, and reports per-field agreement, token use and cost. The current model is re-run too: its agreement
 * with its own stored answers is the noise floor, so a cheaper model is judged against that and not against 100%.
 *
 *   npm run models:compare -- gemini-3.5-flash-lite gemini-3.1-flash-lite gemini-2.5-flash-lite [--n 120]
 *
 * A model within a few points of the noise floor on every field is safe to switch to. The fields that matter most
 * are the ones matching uses to drop jobs: languages, visa, years, family, seniority.
 */
import { MODEL_PRICES, tokenCostUsd } from '../src/lib/ai/models'
import { extractJobFacts } from '../src/lib/engine/facts/job-facts'
import { mapLimit } from '../src/lib/engine/http'
import { createServiceClient } from '../src/lib/supabase/service'

const args = process.argv.slice(2)
const nIndex = args.indexOf('--n')
const N = nIndex >= 0 ? Number(args[nIndex + 1]) : 120
const models = args.filter((a, i) => !a.startsWith('--') && args[i - 1] !== '--n')
if (!models.length) models.push(...Object.keys(MODEL_PRICES))

type Stored = Record<string, unknown>
const FIELDS = ['role_family', 'seniority', 'years_min', 'years_max', 'manages_people', 'education', 'visa_sponsorship', 'clearance', 'travel', 'on_call'] as const

const same = (a: unknown, b: unknown) => (a ?? null) === (b ?? null)
const setSame = (a: unknown, b: unknown) => {
  const x = [...((a as string[]) ?? [])].sort().join('|')
  const y = [...((b as string[]) ?? [])].sort().join('|')
  return x === y
}
const jaccard = (a: unknown, b: unknown) => {
  const x = new Set(((a as string[]) ?? []).map((s) => s.toLowerCase()))
  const y = new Set(((b as string[]) ?? []).map((s) => s.toLowerCase()))
  if (!x.size && !y.size) return 1
  let both = 0
  for (const v of x) if (y.has(v)) both += 1
  return both / (x.size + y.size - both)
}

const db = createServiceClient()
const { data, error } = await db
  .from('job_facts')
  .select('job_id, role_family, seniority, years_min, years_max, manages_people, education, visa_sponsorship, clearance, travel, on_call, languages, required_skills, timezone_limit, jobs(title, description, location_raw, department, companies(name))')
  .neq('model', 'pending')
  .order('extracted_at', { ascending: false })
  .range(2000, 2000 + N * 4)
if (error) throw error
const rows = (data ?? []).filter((r) => (r.jobs as { description?: string } | null)?.description).sort(() => Math.random() - 0.5).slice(0, N)
console.log(`${rows.length} postings · models: ${models.join(', ')}\n`)

for (const model of models) {
  const agree: Record<string, number> = Object.fromEntries([...FIELDS, 'languages', 'timezone_limit(set?)'].map((f) => [f, 0]))
  let skills = 0
  let ok = 0
  let failed = 0
  const tokens = { input: 0, output: 0 }
  await mapLimit(rows, 8, async (row) => {
    const j = row.jobs as unknown as { title: string; description: string; location_raw: string | null; department: string | null; companies: { name: string } | null }
    try {
      const { facts, usage } = await extractJobFacts(
        { title: j.title, company: j.companies?.name ?? 'Unknown', location: j.location_raw, department: j.department, description: j.description },
        model,
      )
      const got = facts as unknown as Stored
      const base = row as unknown as Stored
      ok += 1
      tokens.input += usage.input
      tokens.output += usage.output
      for (const f of FIELDS) if (same(got[f], base[f])) agree[f] += 1
      if (setSame(got.languages, base.languages)) agree.languages += 1
      if (!!got.timezone_limit === !!base.timezone_limit) agree['timezone_limit(set?)'] += 1
      skills += jaccard(got.required_skills, base.required_skills)
    } catch (err) {
      failed += 1
      if (failed <= 2) console.log(`  ${model} error: ${String((err as Error).message).slice(0, 160)}`)
    }
  })
  const pct = (n: number) => `${((100 * n) / Math.max(ok, 1)).toFixed(0)}%`
  const std = tokenCostUsd(model, tokens)
  console.log(`== ${model}  (${ok} ok, ${failed} failed)`)
  console.log('  agreement with stored answers:', Object.entries(agree).map(([f, n]) => `${f} ${pct(n)}`).join(' · '), `· skills overlap ${pct(skills)}`)
  console.log(`  tokens per posting: ${Math.round(tokens.input / Math.max(ok, 1))} in / ${Math.round(tokens.output / Math.max(ok, 1))} out`)
  console.log(`  cost per 1,000 postings: $${((std / Math.max(ok, 1)) * 1000).toFixed(3)} standard · $${((std / Math.max(ok, 1)) * 500).toFixed(3)} batch\n`)
}
