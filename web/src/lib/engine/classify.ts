import { convertAmount, FALLBACK_RATES } from '../currency'
import { multilingualFamily, multilingualFamilyEarly } from './lang/families'
import { multilingualSeniority } from './lang/seniority'

export const SENIORITIES = ['intern', 'junior', 'mid', 'senior', 'staff', 'principal', 'manager', 'director', 'executive'] as const
export type Seniority = (typeof SENIORITIES)[number]

const SENIORITY_RULES: [RegExp, Seniority][] = [
  [/\b(intern(ship)?|werkstudent|working student|co-?op|placement|apprentice(ship)?|summer analyst)\b/i, 'intern'],
  [/\b(chief|cto|ceo|cfo|coo|cpo|ciso|cmo|founder|vp|vice president|svp|evp|general manager|managing director)\b/i, 'executive'],
  [/\b(director|head of)\b/i, 'director'],
  [/\bprincipal|distinguished|fellow\b/i, 'principal'],
  [/\bstaff\b/i, 'staff'],
  // People managers only: "Product Manager" and "Account Manager" are individual contributor roles in tech.
  [/\b(engineering|software|development|data science|design|people|team) manager\b|^manager,|\bmanager of\b|\bteam lead\b/i, 'manager'],
  [/\b(senior|sr\.?|snr|lead|expert|iii|iv)\b/i, 'senior'],
  [/\b(junior|jr\.?|graduate|grad|entry[- ]level|new grad|early career|associate|trainee|i)\b(?!\.)/i, 'junior'],
]

/**
 * Null when the title carries no level signal. Many companies (Stripe, for one) never put levels in
 * titles, and guessing "mid" would hide those jobs from senior candidates.
 */
/** "Manager" in a title that is an IC job (Product Manager, Account Manager), not people leadership. */
export const IC_MANAGER =
  /\b(product|account|accounts|program|project|community|campaign|customer success|success|property|office|brand|product marketing|relationship|portfolio|partner|partnership|content|social media|category) managers?\b/i

export function seniorityFromTitle(title: string): Seniority | null {
  for (const [re, level] of SENIORITY_RULES) if (re.test(title)) return level
  if (/\b(mid[- ]?(level|senior)?|intermediate|ii|level 2|l[34])\b/i.test(title)) return 'mid'
  const multi = multilingualSeniority(title)
  if (multi) return multi
  if (/\b(supervisor|superintendent)\b/i.test(title)) return 'manager'
  if (/\bmanagers?\b/i.test(title) && !IC_MANAGER.test(title)) return 'manager'
  return null
}

/**
 * Every kind of job we match, not just software. The first seven are the technical families; the
 * rest cover the departments and industries that make up most of the labour market.
 */
export const ROLE_FAMILIES = [
  'engineering',
  'data',
  'ml_ai',
  'infrastructure',
  'security',
  'product',
  'design',
  'sales',
  'marketing',
  'customer',
  'operations',
  'people',
  'finance',
  'legal',
  'hardware',
  'science',
  'healthcare',
  'social_services',
  'education',
  'logistics',
  'skilled_trades',
  'retail_hospitality',
  'media',
  'other',
] as const
export type RoleFamily = (typeof ROLE_FAMILIES)[number]

/**
 * First match wins, so order matters. The domain families (hardware through media) sit before
 * "engineering" so a "Mechanical Engineer" or "Nurse Practitioner" isn't read as software, but each
 * pattern avoids words that also appear in software titles ("driver", "server", "retail", "host").
 */
const FAMILY_RULES: [RegExp, RoleFamily][] = [
  [/\b(security|appsec|infosec|penetration|soc analyst|threat|detection and response|offensive|ciso|chief information security)\b/i, 'security'],
  [/\b(machine learning|ml|ai|artificial intelligence|deep learning|llm|nlp|computer vision|research scientist|applied scientist|ml ops|mlops)\b/i, 'ml_ai'],
  [/\b(data (engineer|scientist|analyst|architect|platform)|analytics|business intelligence|bi (developer|analyst)|statistician|quantitative|data science|database administrator|dba)\b/i, 'data'],
  [/\b(devops|sre|site reliability|infrastructure|platform engineer|cloud engineer|systems engineer|network engineer|kubernetes|reliability|sysadmin|systems? administrator|it (support|technician|administrator|specialist|analyst)|help ?desk|service desk|desktop support)\b/i, 'infrastructure'],
  [/\b(solutions? (engineer|architect|consultant)|sales engineer|pre-?sales|forward deployed)\b/i, 'sales'],
  [/\b(support engineer|technical support|customer (success|support|experience|service)|call cent(er|re)|contact cent(er|re)|client services|implementation (manager|specialist|consultant))\b/i, 'customer'],
  // Before engineering: "Product Manager, Mobile" and "Program Manager, Backend" are product roles.
  [/\b(product manager|product owner|product lead|head of product|product management|technical program manager|program manager|tpm)\b/i, 'product'],
  [
    /\b(mechanical|electrical|electronics?|civil|structural|chemical|process|manufacturing|industrial|hvac|aerospace|automotive|materials|biomedical|mechatronics?|optical|propulsion|nuclear|thermal|geotechnical|petroleum|environmental|controls?|facilities|power|avionics|field service)\s+(design\s+|systems\s+|quality\s+)?(engineer(ing)?|designer|drafter|technologist|architect)\b|\b(hardware|asic|vlsi|pcb|analog|rf)\b/i,
    'hardware',
  ],
  [/\b(scientist|research (associate|assistant|fellow|technician)|laborator(y|ies)|lab (technician|analyst|manager|assistant)|chemist|biologist|microbiolog\w*|geneticist|clinical (research|trials?)|bioinformatic\w*|biostatistic\w*|regulatory affairs|r&d|physicist|postdoc\w*|toxicolog\w*|pharmacolog\w*|geolog\w*|geoscien\w*|meteorolog\w*)\b/i, 'science'],
  [/\b(social worker|case ?(worker|manager)|counsel(l)?or|youth worker|community (health )?(worker|organi[sz]er|outreach)|support worker|care worker|probation|child(ren)?('s)? services|family (support|services)|housing (officer|advisor|specialist))\b/i, 'social_services'],
  [/\b(nurse|nursing|rn|lpn|cna|physician|doctor|surgeon|clinician|clinical (nurse|specialist|coordinator|care|supervisor)|therapist|pharmacist|pharmacy|dentist|dental|hygienist|medical (assistant|technologist|director|coder|biller|receptionist|laboratory)|phlebotomist|radiolog\w*|sonographer|paramedic|emt|caregiver|care assistant|health ?care (assistant|aide|worker)|patient (care|access|services)|physician assistant|psychiatr\w*|psycholog\w*|optometrist|veterinar\w*|vet tech|surgical tech\w*|respiratory|hospice|midwife|dietitian|nutritionist|anesthes\w*|oncolog\w*|cardiolog\w*)\b/i, 'healthcare'],
  [/\b(teacher|teaching|instructor|professor|lecturer|tutor|educator|faculty|school|curriculum|academic|adjunct|paraprofessional|early years|nursery|childcare|librarian|admissions|registrar|student (services|success|affairs|advis\w*)|instructional design\w*)\b/i, 'education'],
  [/\b(truck|delivery|bus|van|forklift|cdl|courier|route|tanker|coach|taxi|ambulance|linehaul|regional|owner[- ]operator)\s+drivers?\b|^drivers?\b(?!\s+(assist|develop|software|engineer))|\bchauffeur\b|\b(warehouse|forklift|picker|packer|order selector|material handler|dispatcher|fleet (manager|coordinator|technician)|freight|shipping|receiving|loader|courier|last mile|stocker|distribution (associate|center))\b/i, 'logistics'],
  [/\b(technician|mechanic|electrician|plumber|welder|machinist|assembler|assembly|fitter|millwright|carpenter|painter|mason|bricklayer|roofer|cnc|machine operator|production (worker|associate|lead|supervisor|operator)|maintenance|installer|lineman|boilermaker|pipefitter|tradesperson|foreman|superintendent|estimator|plant (operator|manager)|groundskeeper|janitor|custodian|cleaner|handyman|laborer|labourer|inspector|diesel|sheet metal|tool and die|press operator|glazier|surveyor|upholster\w*|tailor|butcher)\b/i, 'skilled_trades'],
  [/\b(cashier|barista|bartender|waiter|waitress|food server|restaurant server|hostess|restaurant host|busser|dishwasher|line cook|cook|chef|sous chef|kitchen|restaurant|store (manager|associate|clerk|team|leader|supervisor|operations)|retail (associate|sales|assistant|advisor|consultant|manager|supervisor|banker|specialist|team)|sales associate|sales assistant|shop assistant|stock (associate|clerk|room)|merchandis\w*|shift (lead|supervisor|manager)|team member|crew member|front desk|guest (service|experience|relations)|concierge|hotel|housekeep\w*|room attendant|bellhop|valet|lifeguard|fitness (instructor|trainer)|personal trainer|stylist|esthetician|cosmetolog\w*|barber|baker|pastry|food (service|runner|prep)|catering|flight attendant|gate agent|ticket agent|cabin crew|tour guide|casino dealer|checkout|grocery|deli)\b/i, 'retail_hospitality'],
  [/\b(journalist|reporter|editor|editorial|producer|videographer|photographer|film|cinematograph\w*|screenwriter|writer|broadcast\w*|presenter|podcast|audio engineer|sound (engineer|designer)|animator|illustrator|motion (designer|graphics)|art director|creative director|publisher|curator|translator|interpreter|vfx|game (designer|artist|writer)|narrative designer)\b/i, 'media'],
  // C-level and VP titles never contain "engineer", so they used to land in "other" and skip the family filter.
  [/\b(cto|chief technology officer|chief technical officer|vp of engineering|vice president of engineering|head of engineering)\b/i, 'engineering'],
  [/\b(cpo|chief product officer)\b/i, 'product'],
  [/\b(cio|chief information officer)\b/i, 'infrastructure'],
  [/\b(cmo|chief marketing officer)\b/i, 'marketing'],
  [/\b(cfo|chief financial officer)\b/i, 'finance'],
  [/\b(community manager|campaign manager|brand manager)\b/i, 'marketing'],
  [/\b(commercial|revenue) (director|manager|head|lead|vp|vice president)|head of (commercial|revenue)\b/i, 'sales'],
  [/\b(p\s*&\s*l|profit and loss|general management|business unit)\b/i, 'operations'],
  [/\b(software|engineer|engineering manager|developer|programmer|frontend|front-end|backend|back-end|full[- ]?stack|mobile|ios|android|qa|test automation|sdet|firmware|embedded)\b/i, 'engineering'],
  [/\b(product designer|ux|ui|user experience|user interface|visual designer|interaction designer|design(er)?|researcher, ux|brand designer)\b/i, 'design'],
  [/\b(account executive|sales|business development|bdr|sdr|account manager|partnerships|realtor|real estate agent|leasing (agent|consultant)|insurance agent)\b/i, 'sales'],
  [/\b(marketing|growth|seo|content|brand|communications|pr|social media|demand generation|copywriter)\b/i, 'marketing'],
  [/\b(recruit(er|ing)|talent|people|hr|human resources|people partner|learning (and|&) development|l&d|training (manager|specialist|coordinator))\b/i, 'people'],
  [/\b(financ\w*|accountant|accounting|controller|fp&a|treasury|tax|payroll|audit|banker|underwriter|actuar\w*|loan|lending|mortgage|claims|investment|portfolio|broker|teller|credit (analyst|manager|officer)|collections|bookkeeper|billing|accounts (payable|receivable)|wealth|trader)\b/i, 'finance'],
  [/\b(legal|counsel|attorney|lawyer|paralegal|compliance)\b/i, 'legal'],
  [/\b(operations|ops|logistics|supply chain|procurement|office manager|executive assistant|chief of staff|strategy|administrat\w*|receptionist|clerk|data entry|personal assistant|secretary|coordinator|property manager|facilities)\b/i, 'operations'],
]

export function roleFamilyFromTitle(title: string): RoleFamily {
  const early = multilingualFamilyEarly(title)
  if (early) return early
  for (const [re, family] of FAMILY_RULES) if (re.test(title)) return family
  return multilingualFamily(title) ?? 'other'
}

/** Distinct families from job or target titles, skipping "other". History we cannot place does not count. */
export function familiesFromTitles(titles: readonly string[], max = 3): RoleFamily[] {
  const seen = new Set<RoleFamily>()
  const out: RoleFamily[] = []
  for (const title of titles) {
    if (!title.trim()) continue
    const family = roleFamilyFromTitle(title)
    if (family === 'other' || seen.has(family)) continue
    seen.add(family)
    out.push(family)
    if (out.length >= max) break
  }
  return out
}

/** Canonical skill name → pattern. Patterns use explicit boundaries because of names like C++ and .NET. */
const SKILLS: [string, RegExp][] = [
  ['TypeScript', /\btypescript\b/i], ['JavaScript', /\bjavascript\b/i], ['Python', /\bpython\b/i], ['Java', /\bjava\b(?!script)/i],
  ['Kotlin', /\bkotlin\b/i], ['Swift', /\bswift\b(?!\s*code)/i], ['Go', /\b[Gg]olang\b|\bGo\b(?= ?(?:,|\/|and\b|or\b|developer|engineer|services|microservices|programming))/], ['Rust', /\brust\b/i],
  ['C++', /(^|[^a-z])c\+\+/i], ['C#', /(^|[^a-z])c#/i], ['.NET', /\.net\b/i], ['Ruby', /\bruby\b/i], ['Rails', /\brails\b/i],
  ['PHP', /\bphp\b/i], ['Scala', /\bscala\b/i], ['Elixir', /\belixir\b/i], ['Haskell', /\bhaskell\b/i], ['Clojure', /\bclojure\b/i],
  ['SQL', /\bsql\b/i], ['PostgreSQL', /\bpostgres(ql)?\b/i], ['MySQL', /\bmysql\b/i], ['MongoDB', /\bmongo(db)?\b/i], ['Redis', /\bredis\b/i],
  ['Elasticsearch', /\belasticsearch\b/i], ['Kafka', /\bkafka\b/i], ['RabbitMQ', /\brabbitmq\b/i], ['GraphQL', /\bgraphql\b/i], ['gRPC', /\bgrpc\b/i],
  ['React', /\breact(\.js|js)?\b(?! native)/i], ['React Native', /\breact native\b/i], ['Next.js', /\bnext\.?js\b/i], ['Vue', /\bvue(\.js|js)?\b/i],
  ['Angular', /\bangular\b/i], ['Svelte', /\bsvelte\b/i], ['Node.js', /\bnode(\.js|js)?\b/i], ['Django', /\bdjango\b/i], ['Flask', /\bflask\b/i],
  ['FastAPI', /\bfastapi\b/i], ['Spring', /\bspring( boot)?\b/i], ['Flutter', /\bflutter\b/i], ['iOS', /\bios\b/i], ['Android', /\bandroid\b/i],
  ['AWS', /\baws\b|amazon web services/i], ['GCP', /\bgcp\b|google cloud/i], ['Azure', /\bazure\b/i], ['Kubernetes', /\bkubernetes\b|\bk8s\b/i],
  ['Docker', /\bdocker\b/i], ['Terraform', /\bterraform\b/i], ['Ansible', /\bansible\b/i], ['Linux', /\blinux\b/i], ['CI/CD', /\bci\/cd\b/i],
  ['Spark', /\bspark\b/i], ['Airflow', /\bairflow\b/i], ['dbt', /\bdbt\b/i], ['Snowflake', /\bsnowflake\b/i], ['BigQuery', /\bbigquery\b/i],
  ['Databricks', /\bdatabricks\b/i], ['Pandas', /\bpandas\b/i], ['NumPy', /\bnumpy\b/i], ['PyTorch', /\bpytorch\b/i], ['TensorFlow', /\btensorflow\b/i],
  ['scikit-learn', /\bscikit|sklearn\b/i], ['LLMs', /\bllms?\b|large language model/i], ['RAG', /\brag\b|retrieval[- ]augmented/i],
  ['Machine Learning', /\bmachine learning\b/i], ['Computer Vision', /\bcomputer vision\b/i], ['NLP', /\bnlp\b|natural language processing/i],
  ['Tableau', /\btableau\b/i], ['Looker', /\blooker\b/i], ['Power BI', /\bpower ?bi\b/i], ['Excel', /\bexcel\b/i], ['Figma', /\bfigma\b/i],
  ['Salesforce', /\bsalesforce\b/i], ['HubSpot', /\bhubspot\b/i], ['Jira', /\bjira\b/i], ['Git', /\bgit\b(?!hub|lab)/i],
  ['Microservices', /\bmicroservices?\b/i], ['Distributed Systems', /\bdistributed systems?\b/i], ['REST APIs', /\brest(ful)? apis?\b/i],
  ['HTML/CSS', /\bhtml\b|\bcss\b/i], ['Tailwind', /\btailwind\b/i], ['Solidity', /\bsolidity\b/i], ['Unity', /\bunity\b(?= ?(3d|engine|developer|c#))/i],
  ['Unreal', /\bunreal\b/i], ['Embedded C', /\bembedded c\b/i], ['FPGA', /\bfpga\b/i], ['Verilog', /\bverilog\b/i], ['MATLAB', /\bmatlab\b/i],
  ['Python', /パイソン|파이썬/], ['JavaScript', /ジャバスクリプト|자바스크립트/], ['TypeScript', /タイプスクリプト|타입스크립트/],
  ['React', /リアクト|리액트/], ['Machine Learning', /機械学習|머신러닝|머신 러닝/],
]

export function extractSkills(title: string, description: string | null, max = 20): string[] {
  const text = `${title}\n${(description ?? '').slice(0, 20_000)}`
  const found: string[] = []
  for (const [name, re] of SKILLS) {
    if (re.test(text)) found.push(name)
    if (found.length >= max) break
  }
  return found
}

export interface Salary {
  min: number
  max: number
  currency: string
}

/** Symbols that name their currency outright. A bare "$" is taken as USD; "¥" is skipped since it could be yen or yuan. */
const CURRENCY_SYMBOLS: Record<string, string> = {
  $: 'USD', '£': 'GBP', '€': 'EUR', '₹': 'INR', '₩': 'KRW', '₪': 'ILS', '₱': 'PHP', '₦': 'NGN', '₫': 'VND', '₺': 'TRY', '₴': 'UAH', zł: 'PLN',
  A$: 'AUD', C$: 'CAD', S$: 'SGD', NZ$: 'NZD', HK$: 'HKD', R$: 'BRL', MX$: 'MXN', US$: 'USD',
}
const CODES = Object.keys(FALLBACK_RATES).join('|')
const SYMBOLS = Object.keys(CURRENCY_SYMBOLS)
  .sort((a, b) => b.length - a.length)
  .map((sym) => sym.replace(/\$/g, '\\$'))
  .join('|')
const NUMBER = String.raw`\d{1,3}(?:[,.\s]\d{3})+|\d+(?:\.\d+)?`
// Codes and symbols are case-sensitive: "all 50-60" or "try 20-30" are not currencies.
const SALARY_RE = new RegExp(
  String.raw`(?<![A-Za-z])(?:(?<code>${CODES})\s*|(?<sym>${SYMBOLS})\s?)(?<a>${NUMBER})\s*(?<ak>[kK])?\s*(?:-|–|—|[tT][oO])\s*(?:(?:${CODES})\s*|(?:${SYMBOLS})\s?)?(?<b>${NUMBER})\s*(?<bk>[kK])?`,
)

function toAmount(raw: string, k: string | undefined): number {
  let digits = raw.replace(/\s/g, '')
  // "70.000" (EU thousands) vs "72.5" (decimal): a separator followed by exactly three digits is thousands.
  digits = /[.,]\d{3}(\D|$)/.test(digits) ? digits.replace(/[.,]/g, '') : digits.replace(',', '.')
  const n = Number.parseFloat(digits)
  return Math.round(k ? n * 1000 : n)
}

/** Pulls an annual salary range from posting text, ignoring hourly rates and implausible numbers. */
export function extractSalary(text: string | null): Salary | null {
  if (!text) return null
  const m = text.match(SALARY_RE)
  if (!m) return null
  const context = text.slice(Math.max(0, (m.index ?? 0) - 40), (m.index ?? 0) + m[0].length + 40)
  if (/per hour|\/hr|\/hour|hourly|an hour/i.test(context)) return null
  const g = m.groups!
  const currency = g.code ?? CURRENCY_SYMBOLS[g.sym ?? ''] ?? ''
  if (!currency) return null
  let min = toAmount(g.a, g.ak)
  let max = toAmount(g.b, g.bk ?? g.ak)
  if (g.bk && !g.ak && min < 1000) min *= 1000
  if (min > max) [min, max] = [max, min]
  if (max > min * 4) return null
  // Plausible yearly pay, judged in dollars so rupees and yen aren't held to dollar-sized numbers.
  const usdMin = convertAmount(min, currency, 'USD')
  const usdMax = convertAmount(max, currency, 'USD')
  if (!usdMin || !usdMax || usdMin < 10_000 || usdMax > 2_000_000) return null
  return { min, max, currency }
}
