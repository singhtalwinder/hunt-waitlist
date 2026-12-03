/**
 * What kind of organisation a company is: type, size, age, ownership, where it is based. Job postings almost never
 * say these things, so they are classified once per company (a few thousand rows) and joined onto every job.
 *
 * The company types use the same ids as the candidate's "organisations I like" preference (`COMPANY_TYPES` in
 * candidate/profile.ts), plus `smb` for the many local employers (clinics, restaurants, regional firms) that are
 * neither startups nor enterprises, so a preference can be matched directly.
 *
 * Sizes are bands and founding years are a year, never an exact headcount: models know roughly, not precisely, and a
 * band is honest about that. The model may answer null for anything it doesn't know, and says how sure it is.
 */
import { generateText, Output } from 'ai'
import { z } from 'zod'
import { fastModel } from '@/lib/ai/models'
import { INDUSTRIES } from '../industry'
import { SIZE_BAND_MAX, SIZE_BANDS, sizeBandFor, type OrgData, type SizeBand } from './company-evidence'
import type { TokenUsage } from './job-facts'

export const COMPANY_TYPE_IDS = ['startup', 'scaleup', 'enterprise', 'smb', 'agency', 'research', 'nonprofit'] as const
export { SIZE_BANDS }
export const OWNERSHIP = ['public', 'private', 'nonprofit', 'government'] as const
export const BUSINESS_MODELS = ['b2b', 'b2c', 'both'] as const
export const CONFIDENCE = ['high', 'medium', 'low'] as const

export const companyFactsSchema = z.object({
  industry: z.enum(INDUSTRIES).describe('What the company sells or does, not what the jobs it hires for are.'),
  companyType: z
    .enum(COMPANY_TYPE_IDS)
    .nullable()
    .describe(
      'startup = early stage, still finding product-market fit or under ~5 years and under ~200 people; scaleup = proven product, growing fast, roughly 200-2000 people; enterprise = large established company or multinational; smb = established small or mid-sized business, often local or family owned; agency = agency or consultancy selling services to clients; research = lab, university or research institute; nonprofit = non-profit, charity, public sector or government body.',
    ),
  sizeBand: z.enum(SIZE_BANDS).nullable().describe('Approximate total employees worldwide. null if you do not know.'),
  foundedYear: z.number().int().nullable().describe('Year founded. null if you do not know.'),
  ownership: z.enum(OWNERSHIP).nullable().describe('public = listed on a stock exchange; private = privately held, including VC-backed; nonprofit; government.'),
  businessModel: z.enum(BUSINESS_MODELS).nullable().describe('Who the company mainly sells to. null for non-profits, government or when unclear.'),
  hqCountry: z.string().nullable().describe('ISO 3166-1 alpha-2 code of the headquarters country, e.g. "US". null if unknown.'),
  hqCity: z.string().nullable().describe('Headquarters city in English. null if unknown.'),
  confidence: z.enum(CONFIDENCE).describe('How sure you are overall. low if you are mostly inferring from the name and job titles.'),
})
export type RawCompanyFacts = z.infer<typeof companyFactsSchema>

/** A `companies` row's fact columns. */
export interface CompanyFacts {
  industry: string
  company_type: string | null
  size_band: string | null
  founded_year: number | null
  ownership: string | null
  business_model: string | null
  hq_country: string | null
  hq_city: string | null
  facts_confidence: 'high' | 'medium' | 'low'
}

/** Keeps only what is plausible: a founding year in the future or a malformed country code is dropped, not stored. */
export function normalizeCompanyFacts(raw: RawCompanyFacts, now = new Date()): CompanyFacts {
  const year = raw.foundedYear !== null && Number.isFinite(raw.foundedYear) && raw.foundedYear >= 1500 && raw.foundedYear <= now.getUTCFullYear() ? raw.foundedYear : null
  const country = raw.hqCountry?.trim().toUpperCase() ?? null
  const city = raw.hqCity?.replace(/\s+/g, ' ').trim() ?? null
  // The one contradiction cheap to check: a company more than 15 years old with over 1,000 people is not a startup.
  let type = raw.companyType
  if (type === 'startup' && year !== null && year < now.getUTCFullYear() - 15 && (raw.sizeBand === '1001-10000' || raw.sizeBand === '10000+')) type = 'enterprise'
  return {
    industry: raw.industry,
    company_type: type,
    size_band: raw.sizeBand,
    founded_year: year,
    ownership: raw.ownership,
    business_model: raw.businessModel,
    hq_country: country && /^[A-Z]{2}$/.test(country) ? country : null,
    hq_city: city ? city.slice(0, 80) : null,
    facts_confidence: raw.confidence,
  }
}

export interface CompanyFactsInput {
  name: string
  domain: string
  region?: string | null
  /** A sample of the titles it is hiring for: a weak signal for size and type, a strong one when nothing else is known. */
  titles?: string[]
  activeJobs?: number
  /** What the company's own site says about itself (see `fetchEvidence`). Pins down which company the domain is. */
  about?: string | null
  /** Where we found it. Only Y Combinator tells us anything about the company itself. */
  discoveredFrom?: string | null
}

export function companyFactsPrompt(c: CompanyFactsInput): string {
  const titles = (c.titles ?? []).slice(0, 20).join('; ')
  return [
    'You classify one employer so job seekers can be matched to the right kind of organisation.',
    'Answer from what you reliably know about this company and from the text of its own website below. Many are small and unknown to you.',
    'The website text and domain identify which company this is. Several companies share a name; if what you remember about a similarly named company conflicts with the website, trust the website.',
    'If you do not know a field, answer null. A wrong answer is worse than a missing one. Do not guess a size or founding year from the name.',
    'Set confidence to low unless you recognise this specific company or the website text states the facts. Never answer high for a company you are inferring from its name.',
    '',
    `Company: ${c.name}`,
    `Website: ${c.domain}`,
    c.about ? `Their website says:\n${c.about}` : 'Their website could not be read.',
    c.discoveredFrom === 'yc' ? 'Backed by Y Combinator, so a venture-backed private company (usually a startup or scale-up).' : '',
    c.discoveredFrom === 'a16z' ? 'Backed by Andreessen Horowitz (a16z), so a venture-backed private company (usually a startup or scale-up).' : '',
    c.region && c.region !== 'unknown' ? `Hiring region: ${c.region}` : '',
    c.activeJobs ? `Open roles: ${c.activeJobs}` : '',
    titles ? `Example job titles: ${titles}` : '',
  ]
    .filter(Boolean)
    .join('\n')
}

/** The value most samples gave, if at least `need` of them agree. Nulls count as a vote for "unknown". */
function majority<T extends string | number>(values: (T | null)[], need: number): { value: T | null; unanimous: boolean } {
  const counts = new Map<T, number>()
  for (const v of values) if (v !== null) counts.set(v, (counts.get(v) ?? 0) + 1)
  const [top, n] = [...counts.entries()].sort((a, b) => b[1] - a[1])[0] ?? [null, 0]
  return n >= need ? { value: top, unanimous: n === values.length } : { value: null, unanimous: false }
}

/**
 * Combines several independent answers into one, keeping only what most of them agree on. A model asked about a
 * company it half-remembers invents different specifics each time but repeats what it really knows, and it reports
 * high confidence either way, so agreement is a better signal than the confidence it states. Confidence here is
 * computed: high when at least four of the five hard facts (size, founding year, ownership, HQ country and city)
 * were given identically every time and none survived on a bare majority, medium when at least two survived, low otherwise.
 */
export interface AggregateContext {
  /** Open roles we have scraped: a company cannot have more open roles than employees. */
  activeJobs?: number
  /** First-party structured data from the company's site. Overrides the model where present. */
  org?: OrgData | null
}

export function aggregateCompanyFacts(raws: RawCompanyFacts[], now = new Date(), context: AggregateContext = {}): CompanyFacts {
  const need = Math.floor(raws.length / 2) + 1
  const pick = <K extends keyof RawCompanyFacts>(key: K) => majority(raws.map((r) => r[key] as string | number | null), need)
  const norm = (r: RawCompanyFacts) => normalizeCompanyFacts(r, now)
  const normed = raws.map(norm)
  const vote = <K extends keyof CompanyFacts>(key: K) => majority(normed.map((f) => f[key] as string | number | null), need)

  const industry = pick('industry')
  const type = vote('company_type')
  const model = vote('business_model')
  const hard = [vote('size_band'), vote('founded_year'), vote('ownership'), vote('hq_country'), vote('hq_city')]
  const kept = hard.filter((h) => h.value !== null).length
  const unanimous = hard.filter((h) => h.value !== null && h.unanimous).length
  const statedLow = raws.filter((r) => r.confidence === 'low').length >= need
  const confidence: CompanyFacts['facts_confidence'] = statedLow ? 'low' : unanimous >= 4 && unanimous === kept ? 'high' : kept >= 2 ? 'medium' : 'low'

  const facts: CompanyFacts = {
    industry: (industry.value as string | null) ?? 'other',
    company_type: type.value as string | null,
    size_band: hard[0].value as string | null,
    founded_year: hard[1].value as number | null,
    ownership: hard[2].value as string | null,
    business_model: model.value as string | null,
    hq_country: hard[3].value as string | null,
    hq_city: hard[4].value as string | null,
    facts_confidence: confidence,
  }
  return applyEvidence(facts, context)
}

/**
 * Checks the answer against what we can verify. The company's own structured data replaces the model's value, and a
 * size smaller than the number of roles it is hiring for is dropped (and confidence capped), since that can't be true.
 */
export function applyEvidence(facts: CompanyFacts, context: AggregateContext, now = new Date()): CompanyFacts {
  const out = { ...facts }
  const org = context.org
  let structured = 0
  if (org?.foundedYear && org.foundedYear <= now.getUTCFullYear()) {
    out.founded_year = org.foundedYear
    structured += 1
  }
  if (org?.employees) {
    out.size_band = sizeBandFor(org.employees)
    structured += 1
  }
  if (org?.country && /^[A-Z]{2}$/.test(org.country)) {
    out.hq_country = org.country
    structured += 1
  }
  // Site markup often gives a neighbourhood ("Soho") where the model says "London", so it only fills a missing city.
  if (org?.city && !out.hq_city) {
    out.hq_city = org.city
    structured += 1
  }
  // Several first-party facts is better evidence than any amount of model agreement.
  if (structured >= 3) out.facts_confidence = 'high'
  else if (structured >= 2 && out.facts_confidence === 'low') out.facts_confidence = 'medium'

  if (out.size_band && context.activeJobs && SIZE_BAND_MAX[out.size_band as SizeBand] < context.activeJobs) {
    out.size_band = null
    if (out.facts_confidence === 'high') out.facts_confidence = 'medium'
  }
  return out
}

/** Samples per company. Three is the smallest number where "most agree" means something; the cost is under $2 for every company. */
export const COMPANY_SAMPLES = 3

export async function extractCompanyFacts(c: CompanyFactsInput, context: AggregateContext = {}, samples = COMPANY_SAMPLES): Promise<{ facts: CompanyFacts; raws: RawCompanyFacts[]; usage: TokenUsage }> {
  const prompt = companyFactsPrompt(c)
  const runs = await Promise.all(
    Array.from({ length: samples }, () =>
      generateText({
        model: fastModel(),
        output: Output.object({ schema: companyFactsSchema }),
        // Deliberately not 0: identical samples would agree on a hallucination just as readily as on a fact.
        temperature: 1,
        providerOptions: { google: { thinkingConfig: { thinkingLevel: 'minimal' } } },
        prompt,
      }),
    ),
  )
  const raws = runs.map((r) => r.output)
  const usage = runs.reduce((u, r) => ({ input: u.input + (r.usage.inputTokens ?? 0), output: u.output + (r.usage.outputTokens ?? 0) }), { input: 0, output: 0 })
  return { facts: aggregateCompanyFacts(raws, new Date(), { activeJobs: c.activeJobs, ...context }), raws, usage }
}
