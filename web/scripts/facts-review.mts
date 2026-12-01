/**
 * The hand-labelled answer key for job and company facts: export rows to a CSV, fill in the answer columns, score.
 * Everything else about the facts (prompt wording, which source wins) is tuned against this, so it is worth an hour.
 *
 *   npm run facts:review -- export-jobs [--limit 150]   jobs where the rules and the model disagree -> scripts/gold/jobs.csv
 *   npm run facts:review -- export-companies [--per-tier 35]   companies across confidence tiers -> scripts/gold/companies.csv
 *   npm run facts:review -- score                        reads both files and reports accuracy
 *
 * Answering jobs (family_answer, seniority_answer):  r = the rules were right · m = the model was right ·
 *   or type the correct value (e.g. "senior", "sales") · x or blank = skip / can't tell.
 * Answering jobs (years_answer): ok = the stated years are right · wrong · blank = skip.
 * Answering companies (type_answer, size_answer, founded_answer, hq_answer): ok = right · or type the correct value ·
 *   x or blank = skip. Check the company's own website (the link is in the file), not what you remember.
 */
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs'
import { ROLE_FAMILIES, SENIORITIES } from '../src/lib/engine/classify'
import { COMPANY_TYPE_IDS, SIZE_BANDS } from '../src/lib/engine/facts/company-facts'
import { mergeRoleFamily, mergeSeniority, type Policy } from '../src/lib/engine/facts/merge'
import { createServiceClient } from '../src/lib/supabase/service'

const DIR = new URL('./gold/', import.meta.url).pathname
const JOBS = `${DIR}jobs.csv`
const COMPANIES = `${DIR}companies.csv`
const args = process.argv.slice(2)
const command = args[0]
const num = (name: string, fallback: number) => {
  const i = args.indexOf(`--${name}`)
  return i >= 0 && args[i + 1] ? Number(args[i + 1]) : fallback
}

// --- CSV (small and dependency-free: the files are for a person to edit in a spreadsheet) ---

const cell = (v: unknown) => {
  const s = v === null || v === undefined ? '' : String(v)
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}
const toCsv = (header: string[], rows: Record<string, unknown>[]) => [header.join(','), ...rows.map((r) => header.map((h) => cell(r[h])).join(','))].join('\n') + '\n'

function parseCsv(text: string): Record<string, string>[] {
  const rows: string[][] = []
  let row: string[] = []
  let field = ''
  let quoted = false
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i]
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') {
        field += '"'
        i += 1
      } else if (ch === '"') quoted = false
      else field += ch
    } else if (ch === '"') quoted = true
    else if (ch === ',') {
      row.push(field)
      field = ''
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i += 1
      row.push(field)
      field = ''
      if (row.some((c) => c !== '')) rows.push(row)
      row = []
    } else field += ch
  }
  if (field || row.length) {
    row.push(field)
    rows.push(row)
  }
  const [header, ...body] = rows
  return body.map((r) => Object.fromEntries(header.map((h, i) => [h, (r[i] ?? '').trim()])))
}

const shuffle = <T,>(items: T[]) => items.map((v) => [Math.random(), v] as const).sort((a, b) => a[0] - b[0]).map(([, v]) => v)

async function page<T>(build: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown }>): Promise<T[]> {
  const out: T[] = []
  for (let from = 0; ; from += 1000) {
    const { data, error } = await build(from, from + 999)
    if (error) throw error
    out.push(...(data ?? []))
    if ((data?.length ?? 0) < 1000) return out
  }
}

// --- export ---

async function exportJobs() {
  const db = createServiceClient()
  const facts = await page<{ job_id: string; role_family: string | null; seniority: string | null; years_min: number | null; years_max: number | null }>((from, to) =>
    db.from('job_facts').select('job_id, role_family, seniority, years_min, years_max').order('job_id').range(from, to),
  )
  const ids = facts.map((f) => f.job_id)
  const jobs = new Map<string, { id: string; title: string; url: string; description: string | null; role_family: string | null; seniority: string | null; companies: { name: string } | null }>()
  for (let i = 0; i < ids.length; i += 100) {
    const { data, error } = await db.from('jobs').select('id, title, url, description, role_family, seniority, companies(name)').in('id', ids.slice(i, i + 100))
    if (error) throw error
    for (const j of (data ?? []) as unknown as { id: string; title: string; url: string; description: string | null; role_family: string | null; seniority: string | null; companies: { name: string } | null }[]) jobs.set(j.id, j)
  }
  const rows = facts.flatMap((f) => {
    const j = jobs.get(f.job_id)
    if (!j) return []
    const familyDiffers = j.role_family !== f.role_family
    const levelDiffers = j.seniority !== f.seniority
    if (!familyDiffers && !levelDiffers) return []
    return [
      {
        job_id: j.id,
        url: j.url,
        title: j.title,
        company: j.companies?.name ?? '',
        snippet: (j.description ?? '').replace(/\s+/g, ' ').slice(0, 400),
        rules_family: j.role_family ?? '',
        model_family: f.role_family ?? '',
        family_answer: familyDiffers ? '' : 'r',
        rules_seniority: j.seniority ?? '',
        model_seniority: f.seniority ?? '',
        seniority_answer: levelDiffers ? '' : 'r',
        years_stated: f.years_min === null ? '' : `${f.years_min}${f.years_max ? `-${f.years_max}` : '+'}`,
        years_answer: '',
      },
    ]
  })
  const picked = shuffle(rows).slice(0, num('limit', 150))
  mkdirSync(DIR, { recursive: true })
  if (existsSync(JOBS) && !args.includes('--force')) throw new Error(`${JOBS} already exists and may hold your answers. Pass --force to overwrite.`)
  writeFileSync(JOBS, toCsv(Object.keys(picked[0] ?? { job_id: '' }), picked))
  console.log(`wrote ${picked.length} of ${rows.length} disagreeing jobs (from ${facts.length} extracted) to ${JOBS}`)
  console.log(`families: ${ROLE_FAMILIES.join(', ')}\nlevels: ${SENIORITIES.join(', ')}`)
}

async function exportCompanies() {
  const db = createServiceClient()
  const perTier = num('per-tier', 35)
  const all = await page<{ name: string; domain: string; industry: string | null; company_type: string | null; size_band: string | null; founded_year: number | null; ownership: string | null; hq_country: string | null; hq_city: string | null; facts_confidence: string | null }>((from, to) =>
    db
      .from('companies')
      .select('name, domain, industry, company_type, size_band, founded_year, ownership, hq_country, hq_city, facts_confidence')
      .eq('status', 'active')
      .not('facts_at', 'is', null)
      .order('id')
      .range(from, to),
  )
  const rows = ['high', 'medium', 'low'].flatMap((tier) =>
    shuffle(all.filter((c) => c.facts_confidence === tier))
      .slice(0, perTier)
      .map((c) => ({
        domain: c.domain,
        website: `https://${c.domain}`,
        name: c.name,
        tier,
        industry: c.industry ?? '',
        company_type: c.company_type ?? '',
        type_answer: '',
        size_band: c.size_band ?? '',
        size_answer: '',
        founded_year: c.founded_year ?? '',
        founded_answer: '',
        hq: [c.hq_city, c.hq_country].filter(Boolean).join(', '),
        hq_answer: '',
      })),
  )
  mkdirSync(DIR, { recursive: true })
  if (existsSync(COMPANIES) && !args.includes('--force')) throw new Error(`${COMPANIES} already exists and may hold your answers. Pass --force to overwrite.`)
  writeFileSync(COMPANIES, toCsv(Object.keys(rows[0] ?? { domain: '' }), rows))
  console.log(`wrote ${rows.length} companies (${perTier} per confidence tier) to ${COMPANIES}`)
  console.log(`types: ${COMPANY_TYPE_IDS.join(', ')}\nsizes: ${SIZE_BANDS.join(', ')}`)
}

// --- score ---

const pct = (n: number, d: number) => (d ? `${Math.round((100 * n) / d)}%` : 'n/a')

/** The true value a job answer stands for, or undefined when skipped. `r`/`m` pick a side; anything else is the value itself. */
function resolve(answer: string, rules: string, model: string): string | null | undefined {
  const a = answer.trim().toLowerCase()
  if (!a || a === 'x' || a === '?') return undefined
  if (a === 'r') return rules || null
  if (a === 'm') return model || null
  return a === 'none' || a === 'null' ? null : a
}

function scoreJobs() {
  if (!existsSync(JOBS)) return console.log(`no ${JOBS}; run export-jobs first`)
  const rows = parseCsv(readFileSync(JOBS, 'utf8'))
  for (const [label, rulesKey, modelKey, answerKey, merge] of [
    ['role family', 'rules_family', 'model_family', 'family_answer', mergeRoleFamily],
    ['seniority', 'rules_seniority', 'model_seniority', 'seniority_answer', mergeSeniority],
  ] as const) {
    const labelled = rows.flatMap((r) => {
      const truth = resolve(r[answerKey] ?? '', r[rulesKey] ?? '', r[modelKey] ?? '')
      return truth === undefined ? [] : [{ r, truth }]
    })
    const hits = (policy: Policy) => labelled.filter(({ r, truth }) => (merge(r[rulesKey] || null, r[modelKey] || null, policy) ?? null) === truth).length
    console.log(`\n${label}: ${labelled.length} labelled of ${rows.length} exported (only rows where rules and model differ)`)
    for (const policy of ['rules', 'model', 'merged'] as const) console.log(`  ${policy.padEnd(7)} right on ${pct(hits(policy), labelled.length)} (${hits(policy)})`)
    const bad = labelled.filter(({ truth }) => truth !== null && !(label === 'role family' ? ROLE_FAMILIES : SENIORITIES).includes(truth as never))
    if (bad.length) console.log(`  ! ${bad.length} answers are not a valid value, e.g. "${bad[0].truth}"`)
  }
  const years = rows.map((r) => r.years_answer?.toLowerCase()).filter((a) => a === 'ok' || a === 'wrong')
  console.log(`\nyears required: ${pct(years.filter((a) => a === 'ok').length, years.length)} right (${years.length} checked)`)
}

function scoreCompanies() {
  if (!existsSync(COMPANIES)) return console.log(`\nno ${COMPANIES}; run export-companies first`)
  const rows = parseCsv(readFileSync(COMPANIES, 'utf8'))
  console.log('\ncompanies (answered rows only):')
  for (const tier of ['high', 'medium', 'low']) {
    const inTier = rows.filter((r) => r.tier === tier)
    const parts = (
      [
        ['type', 'type_answer'],
        ['size', 'size_answer'],
        ['founded', 'founded_answer'],
        ['HQ', 'hq_answer'],
      ] as const
    ).map(([name, key]) => {
      const answered = inTier.filter((r) => r[key] && r[key].toLowerCase() !== 'x' && r[key] !== '?')
      return `${name} ${pct(answered.filter((r) => r[key].toLowerCase() === 'ok').length, answered.length)} (${answered.length})`
    })
    console.log(`  ${tier.padEnd(6)} ${parts.join(' · ')}`)
  }
  console.log('  Trust a tier for hard filters only if its accuracy is high enough for you (90%+ is a reasonable bar).')
}

if (command === 'export-jobs') await exportJobs()
else if (command === 'export-companies') await exportCompanies()
else if (command === 'score') {
  scoreJobs()
  scoreCompanies()
} else {
  console.log('usage: npm run facts:review -- export-jobs [--limit N] [--force] | export-companies [--per-tier N] [--force] | score')
  process.exit(1)
}
