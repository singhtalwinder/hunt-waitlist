/**
 * What a company does. Matching works on roles, but discovery needs to know which industries are
 * covered so it can go and find the rest. Classification is cheap rules first (company text plus
 * the mix of roles it hires for); a small model settles the ambiguous ones when a key is configured.
 */
import { generateText, Output } from 'ai'
import { z } from 'zod'
import { aiConfigured, fastModel } from '@/lib/ai/models'
import { noteAiError, recordUsage } from '@/lib/ai/telemetry'
import { roleFamilyFromTitle, type RoleFamily } from './classify'

export const INDUSTRIES = [
  'software_internet',
  'hardware_semiconductors',
  'telecom',
  'financial_services',
  'insurance',
  'healthcare_providers',
  'pharma_biotech',
  'medical_devices',
  'education',
  'retail_ecommerce',
  'consumer_goods',
  'food_beverage',
  'hospitality_travel',
  'media_entertainment',
  'advertising_marketing',
  'professional_services',
  'staffing',
  'real_estate_construction',
  'manufacturing_industrial',
  'automotive',
  'aerospace_defense',
  'energy_utilities',
  'transportation_logistics',
  'agriculture_environment',
  'nonprofit_government',
  'other',
] as const
export type Industry = (typeof INDUSTRIES)[number]

export const INDUSTRY_LABELS: Record<Industry, string> = {
  software_internet: 'Software & internet',
  hardware_semiconductors: 'Hardware & semiconductors',
  telecom: 'Telecom',
  financial_services: 'Banking & financial services',
  insurance: 'Insurance',
  healthcare_providers: 'Healthcare providers',
  pharma_biotech: 'Pharma & biotech',
  medical_devices: 'Medical devices',
  education: 'Education',
  retail_ecommerce: 'Retail & e-commerce',
  consumer_goods: 'Consumer goods',
  food_beverage: 'Food & beverage',
  hospitality_travel: 'Hospitality & travel',
  media_entertainment: 'Media & entertainment',
  advertising_marketing: 'Advertising & marketing',
  professional_services: 'Professional services',
  staffing: 'Staffing & recruitment',
  real_estate_construction: 'Real estate & construction',
  manufacturing_industrial: 'Manufacturing & industrial',
  automotive: 'Automotive',
  aerospace_defense: 'Aerospace & defense',
  energy_utilities: 'Energy & utilities',
  transportation_logistics: 'Transportation & logistics',
  agriculture_environment: 'Agriculture & environment',
  nonprofit_government: 'Non-profit & government',
  other: 'Other',
}

export function isIndustry(value: unknown): value is Industry {
  return typeof value === 'string' && (INDUSTRIES as readonly string[]).includes(value)
}

/** Keyword patterns per industry. Specific industries come before generic ones: ties go to the earlier entry. */
const TEXT_RULES: [Industry, RegExp][] = [
  ['healthcare_providers', /\b(hospitals?|health ?systems?|clinics?|medical cent(er|re)s?|healthcare (provider|system|services)|nursing|senior living|home health|behavioral health|dental|primary care|urgent care|physicians?|nhs|care homes?)\b/gi],
  ['pharma_biotech', /\b(pharma(ceuticals?)?|biotech(nology)?|biopharma|therapeutics|clinical[- ]stage|drug (discovery|development)|life sciences?|genomics|vaccines?|diagnostics)\b/gi],
  ['medical_devices', /\b(medical devices?|medtech|surgical|implants?|orthop(a)?edics?)\b/gi],
  ['insurance', /\b(insur(ance|er|ers)|reinsurance|underwriting|assurance|annuities)\b/gi],
  ['financial_services', /\b(bank(s|ing)?|credit unions?|wealth management|asset management|investment (bank|firm|management)|brokerage|payments?|lending|mortgages?|fintech|capital markets|financial services?|private equity|hedge fund|venture capital)\b/gi],
  ['education', /\b(universit(y|ies)|colleges?|schools?|education(al)?|academy|edtech|students?|k-?12|campus|learning (platform|provider))\b/gi],
  ['staffing', /\b(staffing|recruit(ment|ing) (agency|firm|services)|talent acquisition|workforce solutions|employment agency|executive search|temp(orary)? agency|headhunt\w*)\b/gi],
  ['advertising_marketing', /\b(advertising|marketing agency|public relations|creative agency|adtech|media buying|brand agency|digital agency)\b/gi],
  ['professional_services', /\b(consulting|consultancy|advisory|law firm|legal services|accounting firm|audit|professional services|engineering services|management consultants?)\b/gi],
  ['aerospace_defense', /\b(aerospace|defen[cs]e|aircraft|satellites?|missiles?|military|naval|shipbuilding|space (systems|exploration|launch))\b/gi],
  ['automotive', /\b(automotive|vehicles?|car (maker|dealer|rental)|dealerships?|electric vehicles?|auto parts|tyres?|tires?|motors?)\b/gi],
  ['energy_utilities', /\b(energy|utilit(y|ies)|oil|natural gas|solar|wind (power|farm|energy)|renewables?|electricity|nuclear|petroleum|mining|power (generation|plant|grid))\b/gi],
  ['transportation_logistics', /\b(logistics|freight|shipping|trucking|supply chain|airlines?|railways?|couriers?|delivery|transportation|warehous\w*|3pl|maritime|parcel)\b/gi],
  ['agriculture_environment', /\b(agricultur(e|al)|farm(s|ing)?|crops?|forestry|environmental (services|consulting)|waste (management|services)|recycling|sustainability)\b/gi],
  ['nonprofit_government', /\b(non-?profits?|charit(y|ies)|foundations?|government|city of|county of|municipal(ity)?|public sector|federal|state of|ngo|council|department of|ministry)\b/gi],
  ['real_estate_construction', /\b(real estate|propert(y|ies)|construction|builders?|homebuilders?|architect(s|ure)?|contractors?|civil engineering|reit)\b/gi],
  ['hospitality_travel', /\b(hotels?|resorts?|hospitality|travel|cruises?|restaurants?|casinos?|tourism|vacations?|lodging)\b/gi],
  ['food_beverage', /\b(food|beverages?|coffee|brewery|bakery|snacks?|dairy|meat|foodservice|catering|drinks)\b/gi],
  ['retail_ecommerce', /\b(retail(er|ers)?|e-?commerce|stores?|shopping|marketplace|fashion|apparel|grocery|supermarkets?|department stores?|home improvement|furniture)\b/gi],
  ['consumer_goods', /\b(consumer (goods|products|brands?)|cpg|beauty|cosmetics|personal care|household|toys?|footwear)\b/gi],
  ['media_entertainment', /\b(media|entertainment|films?|studios?|broadcast(ing|er)?|publishing|news|music|games?|gaming|streaming|sports)\b/gi],
  ['telecom', /\b(telecom(munications)?|wireless|broadband|mobile network|5g|fib(re|er) (network|broadband))\b/gi],
  ['hardware_semiconductors', /\b(semiconductors?|chips?|hardware|electronics|sensors?|robotics|photonics|lasers?)\b/gi],
  ['manufacturing_industrial', /\b(manufactur(ing|ers?)|industrial|machinery|equipment|fabrication|chemicals?|packaging|materials|steel|plastics|tooling)\b/gi],
  ['software_internet', /\b(software|saas|cloud|developers?|open[- ]source|cyber ?security|devops|internet|artificial intelligence|machine learning|apis?|data platform|startup)\b/gi],
]

/** What the mix of roles a company hires for says about its industry. Shares are of all classified jobs. */
const FAMILY_VOTES: [RoleFamily[], Industry, number][] = [
  [['healthcare'], 'healthcare_providers', 0.35],
  [['education'], 'education', 0.35],
  [['retail_hospitality'], 'retail_ecommerce', 0.4],
  [['logistics'], 'transportation_logistics', 0.4],
  [['skilled_trades', 'hardware'], 'manufacturing_industrial', 0.4],
  [['science'], 'pharma_biotech', 0.4],
  [['social_services'], 'nonprofit_government', 0.35],
  [['media'], 'media_entertainment', 0.4],
  [['engineering', 'data', 'ml_ai', 'infrastructure', 'product', 'design', 'security'], 'software_internet', 0.55],
]

export interface IndustryInput {
  name?: string | null
  domain?: string | null
  /** Meta description, tagline or any short text about the company. */
  description?: string | null
  /** Job titles and departments the company is hiring for. */
  titles?: string[]
  departments?: string[]
}

export interface IndustryGuess {
  industry: Industry
  /** Roughly how many independent signals agreed. Below 3 is worth a second opinion. */
  score: number
}

/** Rules-based guess, or null when nothing in the input says what the company does. */
export function guessIndustry(input: IndustryInput): IndustryGuess | null {
  const scores = new Map<Industry, number>()
  const bump = (industry: Industry, by: number) => scores.set(industry, (scores.get(industry) ?? 0) + by)

  const text = [input.name, input.description, input.domain?.split('.')[0]].filter(Boolean).join(' . ')
  for (const [industry, re] of TEXT_RULES) {
    const hits = new Set([...text.matchAll(re)].map((m) => m[0].toLowerCase()))
    // Generic software words appear in every company's pitch; they count for less.
    if (hits.size) bump(industry, Math.min(hits.size, 3) * (industry === 'software_internet' ? 1 : 2))
  }

  const titles = (input.titles ?? []).filter(Boolean)
  if (titles.length >= 5) {
    const counts = new Map<RoleFamily, number>()
    for (const t of titles) {
      const family = roleFamilyFromTitle(t)
      counts.set(family, (counts.get(family) ?? 0) + 1)
    }
    for (const [families, industry, minShare] of FAMILY_VOTES) {
      const share = families.reduce((n, f) => n + (counts.get(f) ?? 0), 0) / titles.length
      if (share >= minShare) bump(industry, 3)
    }
  }

  let best: IndustryGuess | null = null
  // Map order is insertion order, which follows TEXT_RULES: ties keep the more specific industry.
  for (const [industry, score] of scores) if (!best || score > best.score) best = { industry, score }
  return best && best.score >= 2 ? best : null
}

/** Maps an external industry label (Wikidata, a directory) onto ours. */
export function industryFromLabel(label: string | null | undefined): Industry | null {
  if (!label) return null
  return guessIndustry({ description: label })?.industry ?? null
}

const llmSchema = z.object({ industry: z.enum(INDUSTRIES) })

/** Asks a small model to pick one industry. Returns null on any failure so callers fall back to rules. */
export async function classifyIndustryWithLlm(input: IndustryInput): Promise<Industry | null> {
  if (!aiConfigured()) return null
  const titles = (input.titles ?? []).slice(0, 25).join('; ')
  const departments = [...new Set(input.departments ?? [])].slice(0, 15).join('; ')
  try {
    const { output, usage } = await generateText({
      model: fastModel(),
      output: Output.object({ schema: llmSchema }),
      temperature: 0,
      prompt: [
        'Pick the single industry that best describes what this company does. Judge by what the company sells or does, not by the jobs it hires for (a bank hires engineers; it is still a bank).',
        `Industries: ${INDUSTRIES.join(', ')}.`,
        '',
        `Company: ${input.name ?? 'unknown'} (${input.domain ?? 'unknown'})`,
        input.description ? `About: ${input.description.slice(0, 600)}` : '',
        titles ? `Example job titles: ${titles}` : '',
        departments ? `Departments: ${departments}` : '',
      ]
        .filter(Boolean)
        .join('\n'),
    })
    recordUsage('industry', { input: usage?.inputTokens, output: usage?.outputTokens })
    return output.industry
  } catch (err) {
    noteAiError(err)
    return null
  }
}

/** Rules first; a model only when the rules are unsure and one is configured. */
export async function classifyIndustry(input: IndustryInput, options: { useLlm?: boolean } = {}): Promise<Industry | null> {
  const guess = guessIndustry(input)
  if (guess && guess.score >= 4) return guess.industry
  if (options.useLlm !== false && aiConfigured()) {
    const viaModel = await classifyIndustryWithLlm(input)
    if (viaModel) return viaModel
  }
  return guess?.industry ?? null
}

// ---------------------------------------------------------------------------
// Coverage: steering discovery toward industries we have too few companies in
// ---------------------------------------------------------------------------

export type IndustryCounts = Partial<Record<string, number>>

/**
 * Extra evaluation priority for a candidate whose industry is under-represented among the companies
 * we already track. Software is never boosted. Unknown industries get a small nudge so they get
 * classified rather than starve.
 */
export function industryBoost(industry: string | null | undefined, active: IndustryCounts): number {
  if (!industry) return 1
  if (industry === 'software_internet') return 0
  const total = Object.values(active).reduce<number>((n, v) => n + (v ?? 0), 0)
  if (total < 50) return 2
  const share = (active[industry] ?? 0) / total
  if (share < 0.02) return 4
  if (share < 0.05) return 3
  if (share < 0.1) return 1
  return 0
}
