/**
 * Wantedly (wantedly.com), a Japanese recruiting platform with some Singapore/Indonesia reach. There is no public
 * API, but its server-rendered pages embed their data as JSON, and robots.txt allows them (it only disallows
 * account, messaging and enterprise paths):
 *
 *  - listing:  GET /companies/{slug}/projects  -> <script id="ssr-app-data"> body.company + body.projects
 *              (the full list in one page: `company.project_count` always matched `projects.length`)
 *  - detail:   GET /projects/{id}              -> <script id="__NEXT_DATA__"> Apollo state `JobPost:{"id":…}`
 *
 * "meetup" entries ("come and hear about us" events) are not jobs and are skipped.
 */
import { ScrapeError } from '../errors'
import { cleanText, toIsoDate } from '../text'
import { emptyJob, type ExtractResult, type RawJob } from '../types'
import { politeFetch } from './polite'
import { asArray, asRecord, str, uniqueCodes, type Json } from './shared'

export const WANTEDLY_ORIGIN = 'https://www.wantedly.com'

const SLUG = /^[A-Za-z0-9_-]{1,100}$/

/** `/companies/{slug}[/…]` on wantedly.com (or its Singapore site). `/projects/{id}` and other paths are not company pages. */
export function parseWantedlyUrl(url: string): { slug: string } | null {
  let u: URL
  try {
    u = new URL(url)
  } catch {
    return null
  }
  if (!/^(?:www|sg)\.wantedly\.com$/i.test(u.hostname)) return null
  const m = u.pathname.match(/^\/companies\/([A-Za-z0-9_-]{1,100})(?:\/|$)/)
  return m ? { slug: m[1] } : null
}

export function wantedlyJobId(url: string): string | null {
  try {
    const u = new URL(url)
    if (!/^(?:www|sg)\.wantedly\.com$/i.test(u.hostname)) return null
    return u.pathname.match(/^\/projects\/(\d{1,12})\/?$/)?.[1] ?? null
  } catch {
    return null
  }
}

export function wantedlyJobUrl(id: string): string {
  return `${WANTEDLY_ORIGIN}/projects/${id}`
}

function scriptJson(html: string, attrs: string): unknown {
  const re = new RegExp(`<script[^>]*${attrs}[^>]*>([\\s\\S]*?)</script>`)
  const m = html.match(re)
  if (!m) return null
  try {
    return JSON.parse(m[1])
  } catch {
    return null
  }
}

export interface WantedlyCompany {
  slug: string
  name: string | null
  /** The company's own website, as it entered it. */
  website: string | null
  country: string | null
  shortLocation: string | null
  projectCount: number
}

const REMOTE_WORDS = /オンライン|リモート|在宅|remote/i

const HIRING_TYPE: Record<string, string> = {
  internship: 'Internship',
  part_time: 'Part-time',
  freelance: 'Contract',
}

export function parseWantedlyCompany(html: string): { company: WantedlyCompany; jobs: RawJob[]; complete: boolean } {
  const data = asRecord(scriptJson(html, 'id="ssr-app-data"'))
  const body = asRecord(data.body)
  const company = asRecord(body.company)
  const slug = str(company.company_name)
  if (!slug || !Array.isArray(body.projects)) {
    throw new ScrapeError('schema_invalid', 'Wantedly company page has no project data (layout changed, or not a company page)')
  }
  const projects = asArray(body.projects).map(asRecord)
  const countryCodes = uniqueCodes([company.country])
  const jobs = projects
    .filter((p) => str(p.category) !== 'meetup')
    .map((p) => {
      const id = str(p.id)
      const location = cleanText(p.location, 500) ?? cleanText(company.short_location, 500)
      const hiring = asArray(p.hiring_type_and_labels).map((h) => str(asRecord(h).value) ?? '')
      const mapped = hiring.map((h) => HIRING_TYPE[h]).find(Boolean)
      return emptyJob({
        externalId: id,
        url: id ? wantedlyJobUrl(id) : null,
        title: cleanText(p.title, 300),
        // The role ("経理担当者") the headline title leaves out; useful for classification.
        department: cleanText(p.looking_for, 300) ?? cleanText(p.localized_occupation_type, 300),
        location,
        workplace: location && REMOTE_WORDS.test(location) ? 'remote' : 'unknown',
        employmentType: mapped ?? null,
        postedAt: toIsoDate(p.published_at),
        countryCodes,
        // The listing only carries a ~250 character teaser; `describeWantedly` fetches the full text later.
        description: null,
      })
    })
  const count = Number(company.project_count)
  return {
    company: {
      slug,
      name: str(company.name),
      website: str(company.url),
      country: str(company.country),
      shortLocation: str(company.short_location),
      projectCount: Number.isFinite(count) ? count : projects.length,
    },
    jobs,
    // `project_count` counts the same list; fewer rows than that means the page was cut short.
    complete: !Number.isFinite(count) || projects.length >= count,
  }
}

export async function fetchWantedlyCompanyPage(slug: string) {
  if (!SLUG.test(slug)) throw new ScrapeError('config', `Wantedly slug "${slug}" is not valid`)
  const res = await politeFetch(`${WANTEDLY_ORIGIN}/companies/${slug}/projects`, { retries: 1 }).catch((err) => {
    if (err instanceof ScrapeError && err.status === 404) throw new ScrapeError('config', `Wantedly company "${slug}" not found`, { status: 404 })
    throw err
  })
  // An unknown slug is redirected to the home page rather than answered with a 404.
  const path = new URL(res.url).pathname.toLowerCase()
  if (!path.startsWith(`/companies/${slug.toLowerCase()}`)) throw new ScrapeError('config', `Wantedly company "${slug}" not found`, { status: 404 })
  return { ...parseWantedlyCompany(res.body), finalUrl: res.url }
}

export async function fetchWantedly(slug: string): Promise<ExtractResult> {
  const { jobs, company, complete, finalUrl } = await fetchWantedlyCompanyPage(slug)
  // `name` at the top level is what board discovery reads as the company name.
  const snapshot = JSON.stringify({ name: company.name, website: company.website, company, jobs })
  return { jobs, snapshot, snapshotType: 'json', complete, finalUrl }
}

const LD_EMPLOYMENT: Record<string, string> = {
  FULL_TIME: 'Full-time',
  PART_TIME: 'Part-time',
  CONTRACTOR: 'Contract',
  TEMPORARY: 'Temporary',
  INTERN: 'Internship',
}

function ldJobPosting(html: string): Json | null {
  for (const m of html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)) {
    try {
      const parsed = JSON.parse(m[1]) as unknown
      const graph = asArray(asRecord(parsed)['@graph'])
      const found = (graph.length ? graph : [parsed]).map(asRecord).find((n) => n['@type'] === 'JobPosting')
      if (found) return found
    } catch {
      // try the next block
    }
  }
  return null
}

const DESCRIPTION_SECTIONS: [key: string, label: string][] = [
  ['whatDescription', 'なにをやっているのか'],
  ['whyDescription', 'なぜやるのか'],
  ['howDescription', 'どうやっているのか'],
  ['detailDescription', 'こんなことやります'],
]

/** Full description and facts of one Wantedly job page, or null when the page is not an open job post. */
export function parseWantedlyJob(html: string, id: string): {
  description: string | null
  location: string | null
  employmentType: string | null
  countryCode: string | null
  workplace: 'remote' | 'unknown'
} | null {
  const props = asRecord(asRecord(asRecord(scriptJson(html, 'id="__NEXT_DATA__"')).props).pageProps)
  const state = asRecord(asRecord(asRecord(props.__apollo).graphqlGatewayInitialState))
  const post = Object.entries(state).find(([key, v]) => key.startsWith('JobPost:') && str(asRecord(v).id) === id)?.[1]
  const job = asRecord(post)
  if (!str(job.id)) return null
  if (str(job.lifecycleState) && str(job.lifecycleState) !== 'OPEN') return null
  const blocks = DESCRIPTION_SECTIONS.map(([key, label]) => {
    const text = str(asRecord(job[key]).body)
    return text ? `${label}\n${text.replace(/\r\n?/g, '\n')}` : null
  }).filter((b): b is string => !!b)
  const loc = asRecord(job.location)
  const location = [str(loc.line1), str(loc.line2)].filter(Boolean).join(' ') || str(loc.prefecture)
  const ld = ldJobPosting(html)
  return {
    description: blocks.length ? blocks.join('\n\n') : null,
    location,
    employmentType: LD_EMPLOYMENT[str(ld?.employmentType) ?? ''] ?? null,
    countryCode: uniqueCodes([job.country])[0] ?? null,
    workplace: location && REMOTE_WORDS.test(location) ? 'remote' : 'unknown',
  }
}

export async function describeWantedly(jobUrl: string) {
  const id = wantedlyJobId(jobUrl)
  if (!id) throw new ScrapeError('config', `Not a Wantedly job URL: ${jobUrl}`)
  const res = await politeFetch(wantedlyJobUrl(id), { retries: 1 })
  return parseWantedlyJob(res.body, id)
}
