/**
 * Builds the initial company list: gathers candidates from public sources, proves each one by
 * actually fetching its jobs, keeps companies with openings anywhere, and inserts them.
 *
 *   npm run seed                  gather + validate (resumable) + insert up to 2,000
 *   npm run seed -- --dry         validate and report, insert nothing
 *   npm run seed -- --target 500  insert at most 500
 *
 * Validation results are cached in scripts/.seed-cache so a rerun after a network drop resumes.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { chunk } from '@/lib/db/paginate'
import { findAtsFingerprints, recipeFromFingerprint } from '@/lib/engine/ats/fingerprint'
import { parseWorkdayPage, type WorkdayConfig } from '@/lib/engine/ats/workday'
import { detectSource } from '@/lib/engine/detect'
import { runExtractor } from '@/lib/engine/extract'
import { fetchJson, mapLimit } from '@/lib/engine/http'
import { parseA16zPortfolio, ycRegion } from '@/lib/engine/discovery/sources'
import { parseLocation, type MarketRegion } from '@/lib/engine/location'
import { rootDomain } from '@/lib/engine/text'
import type { RawJob, Recipe } from '@/lib/engine/types'
import { validateJobs } from '@/lib/engine/validate'
import { createServiceClient } from '@/lib/supabase/service'

const args = process.argv.slice(2)
const DRY = args.includes('--dry')
const TARGET = Number(args[args.indexOf('--target') + 1]) || 2000
/** Workday boards are where large non-software employers live; keep most of them. */
const CACHE_DIR = join(import.meta.dirname, '.seed-cache')
const DATA_DIR = join(import.meta.dirname, 'seed-data')
mkdirSync(CACHE_DIR, { recursive: true })

type Source = 'legacy' | 'curated' | 'yc' | 'a16z' | 'simplify'

interface Candidate {
  key: string
  name: string
  source: Source
  domain?: string | null
  website?: string | null
  recipe?: Recipe
  regionHint?: MarketRegion | null
}

interface Validation {
  ok: boolean
  error?: string
  recipe?: Recipe
  confidence?: number
  careersUrl?: string | null
  domain?: string | null
  jobs: number
  inRegionJobs: number
  regionCounts: Record<MarketRegion, number>
  techShare: number
}

function loadJson<T>(file: string, fallback: T): T {
  return existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as T) : fallback
}

const cacheFile = join(CACHE_DIR, 'validations.json')
const cache = new Map<string, Validation>(Object.entries(loadJson<Record<string, Validation>>(cacheFile, {})))
const domainCacheFile = join(CACHE_DIR, 'domains.json')
const domainCache = new Map<string, string | null>(Object.entries(loadJson<Record<string, string | null>>(domainCacheFile, {})))
function saveCaches() {
  writeFileSync(cacheFile, JSON.stringify(Object.fromEntries(cache)))
  writeFileSync(domainCacheFile, JSON.stringify(Object.fromEntries(domainCache)))
}

async function download<T>(url: string, file: string): Promise<T> {
  const path = join(CACHE_DIR, file)
  if (!existsSync(path)) {
    const res = await fetch(url)
    if (!res.ok) throw new Error(`Download failed ${url}: ${res.status}`)
    writeFileSync(path, await res.text())
  }
  return JSON.parse(readFileSync(path, 'utf8')) as T
}

function boardKey(recipe: Recipe): string {
  if (recipe.method === 'workday' || recipe.method === 'oracle') {
    const c = recipe.config as unknown as WorkdayConfig
    return `${recipe.method}:${c.host}/${c.site}`.toLowerCase()
  }
  return `${recipe.method}:${recipe.atsSlug}`.toLowerCase()
}

// ---------------------------------------------------------------------------
// 1. Gather candidates
// ---------------------------------------------------------------------------

async function gather(): Promise<Candidate[]> {
  const out = new Map<string, Candidate>()
  const add = (c: Candidate) => {
    if (!out.has(c.key)) out.set(c.key, c)
  }

  for (const c of loadJson<{ name: string; domain: string; method?: string; slug?: string }[]>(join(DATA_DIR, 'legacy.json'), [])) {
    const recipe = c.method && c.slug ? ({ method: c.method, atsSlug: c.slug } as Recipe) : undefined
    add({ key: `domain:${c.domain}`, name: c.name, source: 'legacy', domain: c.domain, recipe })
  }
  for (const c of loadJson<{ name: string; domain: string; region: MarketRegion }[]>(join(DATA_DIR, 'europe.json'), [])) {
    add({ key: `domain:${c.domain}`, name: c.name, source: 'curated', domain: c.domain, regionHint: c.region })
  }

  type Yc = { name: string; website: string; status: string; isHiring: boolean; regions: string[]; team_size: number | null }
  const yc = await download<Yc[]>('https://yc-oss.github.io/api/companies/all.json', 'yc.json')
  for (const c of yc) {
    if (c.status !== 'Active' || !c.website) continue
    const region = ycRegion(c.regions)
    if (!region) continue
    if (!c.isHiring && (c.team_size ?? 0) < 25) continue
    const domain = rootDomain(c.website)
    if (!domain) continue
    add({ key: `domain:${domain}`, name: c.name, source: 'yc', domain, website: c.website, regionHint: region })
  }

  {
    const path = join(CACHE_DIR, 'a16z-portfolio.html')
    if (!existsSync(path)) {
      const res = await fetch('https://a16z.com/portfolio/')
      if (!res.ok) throw new Error(`Download failed https://a16z.com/portfolio/: ${res.status}`)
      writeFileSync(path, await res.text())
    }
    for (const c of parseA16zPortfolio(readFileSync(path, 'utf8'))) {
      if (!c.domain) continue
      add({ key: `domain:${c.domain}`, name: c.name, source: 'a16z', domain: c.domain, website: c.website })
    }
  }

  type Listing = { company_name: string; url: string; active: boolean }
  for (const [repo, file] of [
    ['New-Grad-Positions', 'simplify-newgrad.json'],
    ['Summer2026-Internships', 'simplify-intern.json'],
  ]) {
    const listings = await download<Listing[]>(`https://raw.githubusercontent.com/SimplifyJobs/${repo}/dev/.github/scripts/listings.json`, file)
    for (const l of listings) {
      const [fp] = findAtsFingerprints(l.url ?? '')
      if (!fp || !l.company_name) continue
      const recipe = recipeFromFingerprint(fp)
      add({ key: boardKey(recipe), name: l.company_name, source: 'simplify', recipe })
    }
  }
  return [...out.values()]
}

// ---------------------------------------------------------------------------
// 2. Validate
// ---------------------------------------------------------------------------

const TECH_TITLE = /\b(engineer|engineering|developer|software|data|machine learning|ml|ai|devops|sre|security|product|design(er)?|ux|frontend|backend|full[- ]?stack|platform|infrastructure|cloud|analyst|scientist|architect|qa|mobile|ios|android)\b/i

function summarise(jobs: RawJob[]): Omit<Validation, 'ok'> {
  const { valid } = validateJobs(jobs)
  const regionCounts: Record<MarketRegion, number> = { us: 0, uk: 0, eu: 0, other: 0 }
  let inRegionJobs = 0
  let tech = 0
  for (const j of valid) {
    const loc = parseLocation(j.location, { countryCodes: j.countryCodes, workplace: j.workplace })
    if (loc.inRegion) inRegionJobs += 1
    for (const r of loc.regions) regionCounts[r] += 1
    if (TECH_TITLE.test(j.title)) tech += 1
  }
  return { jobs: valid.length, inRegionJobs, regionCounts, techShare: valid.length ? tech / valid.length : 0 }
}

/** Workday boards can hold thousands of jobs; one page is enough to prove the board and sample regions. */
async function workdayFirstPage(recipe: Recipe): Promise<{ jobs: RawJob[]; total: number }> {
  const cfg = recipe.config as unknown as WorkdayConfig
  const { data } = await fetchJson<{ total?: number }>(`https://${cfg.host}/wday/cxs/${cfg.tenant}/${cfg.site}/jobs`, {
    body: { appliedFacets: {}, limit: 20, offset: 0, searchText: '' },
    retries: 1,
    timeoutMs: 20_000,
  })
  return { jobs: parseWorkdayPage(cfg, data), total: Number(data.total ?? 0) }
}

async function validateRecipe(recipe: Recipe): Promise<Omit<Validation, 'ok'>> {
  if (recipe.method === 'workday') {
    const { jobs, total } = await workdayFirstPage(recipe)
    const s = summarise(jobs)
    const scale = jobs.length ? total / jobs.length : 0
    return { ...s, jobs: total, inRegionJobs: Math.round(s.inRegionJobs * scale) }
  }
  return summarise((await runExtractor(recipe)).jobs)
}

async function resolveDomain(name: string): Promise<string | null> {
  if (domainCache.has(name)) return domainCache.get(name) ?? null
  let domain: string | null = null
  try {
    const { data } = await fetchJson<{ name: string; domain: string }[]>(
      `https://autocomplete.clearbit.com/v1/companies/suggest?query=${encodeURIComponent(name)}`,
      { retries: 1, timeoutMs: 10_000 },
    )
    const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '')
    // Exact names only: prefix matches pick unrelated companies (Indeed Flex → ineedamortgage.net).
    const match = data.find((d) => norm(d.name) === norm(name))
    domain = match?.domain ? rootDomain(match.domain) : null
  } catch {
    domain = null
  }
  domainCache.set(name, domain)
  return domain
}

async function validate(c: Candidate): Promise<Validation> {
  const empty = { jobs: 0, inRegionJobs: 0, regionCounts: { us: 0, uk: 0, eu: 0, other: 0 }, techShare: 0 }
  try {
    if (c.recipe) {
      const summary = await validateRecipe(c.recipe)
      const domain = c.domain ?? (summary.inRegionJobs > 0 ? await resolveDomain(c.name) : null)
      return { ok: summary.jobs > 0, recipe: c.recipe, confidence: c.source === 'simplify' ? 0.85 : 0.9, domain, ...summary }
    }
    const report = await detectSource({ name: c.name, domain: c.domain!, website: c.website }, { allowBrowser: false, allowLlm: false, allowSlugProbe: true })
    const d = report.detection
    if (!d) return { ok: false, error: 'not detected', ...empty }
    const summary = await validateRecipe(d.recipe)
    return { ok: summary.jobs > 0, recipe: d.recipe, confidence: d.confidence, careersUrl: d.careersUrl, domain: c.domain, ...summary }
  } catch (err) {
    return { ok: false, error: (err as Error).message.slice(0, 200), ...empty }
  }
}

// ---------------------------------------------------------------------------
// 3. Select and insert
// ---------------------------------------------------------------------------

function pickRegion(v: Validation, hint?: MarketRegion | null): MarketRegion | 'other' {
  const entries = Object.entries(v.regionCounts) as [MarketRegion, number][]
  const [best] = entries.sort((a, b) => b[1] - a[1])
  if (best && best[1] > 0) return best[0]
  return hint ?? 'other'
}

function keep(c: Candidate, v: Validation): boolean {
  if (!v.ok || !v.domain) return false
  // Detected-by-guess sources need a stronger signal before they're trusted without review.
  if ((v.confidence ?? 0) < 0.7) return false
  const share = v.jobs ? v.inRegionJobs / v.jobs : 0
  const inMarket = v.inRegionJobs >= 3 || share >= 0.2 || (v.inRegionJobs > 0 && !!c.regionHint)
  if (!inMarket) return false
  return true
}

const PRIORITY: Record<Source, number> = { legacy: 0, curated: 1, yc: 2, a16z: 2, simplify: 3 }

async function main() {
  const candidates = await gather()
  const counts = candidates.reduce<Record<string, number>>((acc, c) => ((acc[c.source] = (acc[c.source] ?? 0) + 1), acc), {})
  console.log(`Candidates: ${candidates.length}`, counts)

  const todo = candidates.filter((c) => !cache.has(c.key))
  console.log(`To validate: ${todo.length} (cached ${candidates.length - todo.length})`)
  let done = 0
  for (const part of chunk(todo, 200)) {
    await mapLimit(part, 12, async (c) => {
      cache.set(c.key, await validate(c))
      done += 1
    })
    saveCaches()
    const okSoFar = [...cache.values()].filter((v) => v.ok).length
    console.log(`  validated ${done}/${todo.length} · ok total ${okSoFar}`)
  }

  const kept = candidates
    .map((c) => ({ c, v: cache.get(c.key)! }))
    .filter(({ c, v }) => v && keep(c, v))
    .sort((a, b) => PRIORITY[a.c.source] - PRIORITY[b.c.source] || b.v.inRegionJobs - a.v.inRegionJobs)

  const byDomain = new Map<string, (typeof kept)[number]>()
  for (const item of kept) {
    if (byDomain.size >= TARGET) break
    if (byDomain.has(item.v.domain!)) continue
    byDomain.set(item.v.domain!, item)
  }
  const selected = [...byDomain.values()]
  const summary = selected.reduce<Record<string, number>>((acc, { c, v }) => {
    acc[`source:${c.source}`] = (acc[`source:${c.source}`] ?? 0) + 1
    acc[`method:${v.recipe!.method}`] = (acc[`method:${v.recipe!.method}`] ?? 0) + 1
    acc[`region:${pickRegion(v, c.regionHint)}`] = (acc[`region:${pickRegion(v, c.regionHint)}`] ?? 0) + 1
    return acc
  }, {})
  console.log(`Selected ${selected.length} companies`, summary)
  if (DRY) return

  const db = createServiceClient()
  let inserted = 0
  for (const part of chunk(selected, 200)) {
    const rows = part.map(({ c, v }) => {
      const interval = v.jobs >= 50 ? 12 : 24
      return {
        name: c.name,
        domain: v.domain!,
        website: c.website ?? `https://${v.domain}`,
        careers_url: v.careersUrl ?? null,
        region: pickRegion(v, c.regionHint),
        status: 'active',
        health: 'healthy',
        is_tech: v.techShare >= 0.3,
        discovered_from: c.source === 'yc' || c.source === 'a16z' ? c.source : 'seed',
        scrape_interval_hours: interval,
        // Spread first scrapes across the interval so the scheduler isn't hit by 2,000 companies at once.
        next_scrape_at: new Date(Date.now() + Math.random() * interval * 3600_000).toISOString(),
      }
    })
    const { data, error } = await db.from('companies').upsert(rows, { onConflict: 'domain', ignoreDuplicates: true }).select('id, domain')
    if (error) throw error
    const idByDomain = new Map((data ?? []).map((r) => [r.domain, r.id]))
    const sources = part
      .filter(({ v }) => idByDomain.has(v.domain!))
      .map(({ v }) => ({
        company_id: idByDomain.get(v.domain!)!,
        method: v.recipe!.method,
        ats_slug: v.recipe!.atsSlug ?? null,
        url: v.recipe!.url ?? null,
        config: (v.recipe!.config ?? {}) as never,
        confidence: v.confidence ?? 0.8,
      }))
    if (sources.length) {
      const { error: sourceError } = await db.from('company_sources').upsert(sources, { onConflict: 'company_id', ignoreDuplicates: true })
      if (sourceError) throw sourceError
    }
    inserted += sources.length
  }
  console.log(`Inserted ${inserted} new companies (existing domains were left untouched).`)
}

main()
  .catch((err) => {
    console.error(err)
    process.exitCode = 1
  })
  .finally(saveCaches)
