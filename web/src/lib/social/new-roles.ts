import { LATEST_MAX_AGE_MS } from '@/lib/live/latest-roles'
import { isRecruitmentFirm } from '@/lib/live/recruiters'
import { createServiceClient } from '@/lib/supabase/service'
import { placeLabel, usStateFromLocation } from './places'
import type { PoolRole } from './segments'

type Db = ReturnType<typeof createServiceClient>

const PAGE = 1000
const MAX_PAGES = 5

interface JobRow {
  title: string
  location_raw: string | null
  countries: string[]
  workplace: string
  posted_at: string | null
  first_seen_at: string
  company_id: string
  salary_min: number | null
  salary_max: number | null
  salary_currency: string | null
}

interface CompanyRow {
  id: string
  name: string
  domain: string
  status: string
  industry: string | null
}

const SYMBOLS: Record<string, string> = {
  USD: '$', GBP: '£', EUR: '€', JPY: '¥', CNY: 'CN¥', INR: '₹', KRW: '₩', ILS: '₪', CAD: 'C$', AUD: 'A$', NZD: 'NZ$', SGD: 'S$', HKD: 'HK$',
  BRL: 'R$', MXN: 'MX$', ZAR: 'R', PHP: '₱', NGN: '₦', VND: '₫', TRY: '₺', UAH: '₴', PLN: 'zł', CHF: 'CHF ', SEK: 'kr ', NOK: 'kr ', DKK: 'kr ',
}

function money(n: number, currency: string): string {
  const sym = SYMBOLS[currency] ?? `${currency} `
  // 1,250,000 reads better as 1.25m than 1250k.
  return n >= 1_000_000 ? `${sym}${Math.round(n / 10_000) / 100}m` : `${sym}${Math.round(n / 1000)}k`
}

/**
 * "$120k–$150k" when the job lists a pay range in a known currency, else null. Hourly or monthly figures and
 * placeholder values (anything under 10,000 or over 10 million a year) are left out rather than shown wrong.
 */
export function salaryLabel(min: number | null, max: number | null, currency: string | null): string | null {
  if (!currency || !/^[A-Za-z]{3}$/.test(currency)) return null
  const top = max ?? min
  if (!top || top < 10_000 || top > 10_000_000 || (min && min < 10_000)) return null
  const cur = currency.toUpperCase()
  return min && max && min !== max ? `${money(min, cur)}–${money(max, cur)}` : money(top, cur)
}

/** Turns scraped rows into pool roles, dropping anything that should never be on a public post. */
export function toPoolRoles(rows: JobRow[], companies: Map<string, CompanyRow>, now: number): PoolRole[] {
  const out: PoolRole[] = []
  for (const j of rows) {
    const c = companies.get(j.company_id)
    if (!c || c.status !== 'active' || c.industry === 'staffing' || isRecruitmentFirm(c)) continue
    const ms = Date.parse(j.posted_at ?? j.first_seen_at)
    // Same rules as the homepage list: nothing future-dated and nothing that is really an old posting.
    if (!Number.isFinite(ms) || ms > now || now - ms > LATEST_MAX_AGE_MS || j.title.length > 90) continue
    out.push({
      title: j.title,
      company: c.name.trim(),
      where: placeLabel(j.location_raw, j.countries, j.workplace),
      salary: salaryLabel(j.salary_min, j.salary_max, j.salary_currency),
      companyId: c.id,
      domain: c.domain,
      countries: j.countries,
      state: usStateFromLocation(j.location_raw, j.countries),
      industry: c.industry,
    })
  }
  return out
}

/**
 * Roles Hunt first saw in [since, until): the exact count, and a pool of up to 5,000 of them (newest first) to build
 * posts from. Pages by offset on the `first_seen_at` index; filtering on `posted_at` or joining companies times out
 * on the full jobs table, so companies are looked up separately for the ids we actually saw.
 */
export async function getNewRoles(db: Db, since: Date, until: Date): Promise<{ total: number; scanned: number; pool: PoolRole[] }> {
  const sinceIso = since.toISOString()
  const untilIso = until.toISOString()
  const { count, error: countError } = await db
    .from('jobs')
    .select('id', { count: 'exact', head: true })
    .eq('status', 'active')
    .gte('first_seen_at', sinceIso)
    .lt('first_seen_at', untilIso)
  if (countError) throw countError

  const rows: JobRow[] = []
  for (let page = 0; page < MAX_PAGES; page++) {
    const { data, error } = await db
      .from('jobs')
      .select('title, location_raw, countries, workplace, posted_at, first_seen_at, company_id, salary_min, salary_max, salary_currency')
      .eq('status', 'active')
      .gte('first_seen_at', sinceIso)
      .lt('first_seen_at', untilIso)
      .order('first_seen_at', { ascending: false })
      .order('id')
      .range(page * PAGE, page * PAGE + PAGE - 1)
    if (error) throw error
    rows.push(...(data ?? []))
    if ((data?.length ?? 0) < PAGE) break
  }

  const companies = new Map<string, CompanyRow>()
  const ids = [...new Set(rows.map((r) => r.company_id))]
  for (let i = 0; i < ids.length; i += 100) {
    // `industry` is a real column, but the generated types in git predate it, so the row type is stated here.
    const { data, error } = await db
      .from('companies')
      .select('id, name, domain, status, industry' as string)
      .in('id', ids.slice(i, i + 100))
      .overrideTypes<CompanyRow[], { merge: false }>()
    if (error) throw error
    for (const c of data ?? []) companies.set(c.id, c)
  }

  return { total: count ?? 0, scanned: rows.length, pool: toPoolRoles(rows, companies, Date.now()) }
}
