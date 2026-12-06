import { ScrapeError } from '../errors'
import { fetchHtml } from '../http'
import { cleanText, htmlToText, toIsoDate } from '../text'
import { emptyJob, type ExtractResult, type RawJob } from '../types'
import { asArray, countryCode, joinNonEmpty, str } from './shared'

/**
 * Google's careers site (google.com/about/careers/applications). The results pages are rendered on the server and
 * embed their data as `AF_initDataCallback` blocks: 20 complete postings a page, descriptions and structured locations
 * included, so the whole list is plain page reads with no per-job calls. The site's robots.txt allows these pages.
 *
 * The site also lists Alphabet's other brands (DeepMind, Waymo, Wing, YouTube). `companies` keeps only the named ones
 * so each brand can be tracked as its own employer; leave it out to keep everything.
 */
const ORIGIN = 'https://www.google.com'
const LIST = `${ORIGIN}/about/careers/applications/jobs/results/`
const PAGE_DELAY_MS = 300
const MAX_PAGES = 400

export interface GoogleConfig {
  /** Brand names as the site spells them ("Google", "YouTube", "DeepMind"). Empty keeps every brand. */
  companies: string[]
}

export function googleConfigFrom(config: Record<string, unknown>): GoogleConfig {
  const companies = asArray(config.companies).map(str).filter((c): c is string => !!c)
  return { companies }
}

/** Every data block in the page whose payload parses as JSON, in page order. */
export function readDataBlocks(html: string): unknown[] {
  const blocks: unknown[] = []
  for (const m of html.matchAll(/AF_initDataCallback\(\{key: '(ds:\d+)', hash: '[^']*', data:([\s\S]*?), sideChannel:/g)) {
    try {
      blocks.push(JSON.parse(m[2]))
    } catch {
      // A block we can't read is skipped; the job block is recognised by its shape below.
    }
  }
  return blocks
}

type Row = unknown[]

const isJobRow = (row: unknown): row is Row => Array.isArray(row) && typeof row[0] === 'string' && /^\d+$/.test(row[0]) && typeof row[1] === 'string'

/** The job block: `[[job, …], null, totalCount, pageSize]`. */
export function readJobBlock(html: string): { rows: Row[]; total: number } | null {
  for (const block of readDataBlocks(html)) {
    const rows = Array.isArray(block) ? block[0] : null
    if (Array.isArray(rows) && rows.length && rows.every(isJobRow)) return { rows: rows as Row[], total: Number((block as unknown[])[2] ?? 0) }
  }
  return null
}

const slugOf = (title: string) =>
  title
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')

const html = (cell: unknown): string | null => (Array.isArray(cell) ? str(cell[1]) : null)

/** The posting's own sections, in the order the page shows them. */
function descriptionOf(row: Row): string | null {
  const parts = [
    htmlToText(html(row[10])),
    html(row[3]) ? `Responsibilities\n${htmlToText(html(row[3])) ?? ''}` : null,
    htmlToText(html(row[4])),
    htmlToText(html(row[15])),
    htmlToText(html(row[18])),
  ].filter((p): p is string => !!p && p.trim().length > 0)
  return parts.length ? parts.join('\n\n').slice(0, 20_000) : null
}

export function parseGoogleRows(rows: Row[]): { job: RawJob; company: string | null }[] {
  return rows.flatMap((row) => {
    const id = str(row[0])
    const title = cleanText(row[1], 300)
    if (!id || !title) return []
    const places = asArray(row[9]).filter(Array.isArray) as unknown[][]
    const posted = asArray(row[12])[0]
    return [
      {
        company: str(row[7]),
        job: emptyJob({
          externalId: id,
          url: `${LIST}${id}-${slugOf(title)}`,
          title,
          description: descriptionOf(row),
          location: joinNonEmpty(places.map((p) => p[0])),
          countryCodes: [...new Set(places.map((p) => countryCode(p[5])).filter((c): c is string => !!c))],
          postedAt: toIsoDate(posted),
        }),
      },
    ]
  })
}

export async function fetchGoogle(cfg: GoogleConfig = { companies: [] }): Promise<ExtractResult> {
  const wanted = new Set(cfg.companies.map((c) => c.toLowerCase()))
  const jobs: RawJob[] = []
  const bodies: string[] = []
  const seen = new Set<string>()
  let total = Infinity
  let read = 0
  for (let page = 1; page <= MAX_PAGES && read < total; page += 1) {
    if (page > 1) await new Promise((r) => setTimeout(r, PAGE_DELAY_MS))
    const res = await fetchHtml(`${LIST}?page=${page}`)
    const block = readJobBlock(res.body)
    if (!block) {
      // The page after the last one has no job block; but the first page lacking one means the site changed shape.
      if (page === 1) throw new ScrapeError('schema_invalid', 'Google careers page has no job data')
      break
    }
    if (page <= 2) bodies.push(res.body.slice(0, 300_000))
    if (page === 1) total = block.total
    const fresh = parseGoogleRows(block.rows).filter(({ job }) => {
      const key = String(job.externalId)
      if (seen.has(key)) return false
      seen.add(key)
      return true
    })
    if (!fresh.length) break
    read += fresh.length
    for (const { job, company } of fresh) if (!wanted.size || (company && wanted.has(company.toLowerCase()))) jobs.push(job)
  }
  return {
    jobs,
    snapshot: bodies.join('\n').slice(0, 2_000_000),
    snapshotType: 'html',
    // Counted before the brand filter: the site's total covers every brand.
    complete: Number.isFinite(total) && read >= total,
  }
}
