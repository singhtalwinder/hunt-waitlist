import { z } from 'zod'

export const SOURCE_METHODS = [
  'greenhouse',
  'lever',
  'ashby',
  'workable',
  'smartrecruiters',
  'recruitee',
  'workday',
  'oracle',
  'icims',
  'personio',
  'teamtailor',
  'breezy',
  'pinpoint',
  'bamboohr',
  'gem',
  'rippling',
  'hibob',
  'jazzhr',
  'jobvite',
  'zohorecruit',
  'paylocity',
  'keka',
  'successfactors',
  'wantedly',
  'green',
  'yc',
  'eightfold',
  'apple',
  'google',
  'amazon',
  'jsonld',
  'sitemap',
  'html',
  'browser',
  'llm',
] as const

export type SourceMethod = (typeof SOURCE_METHODS)[number]

export const ATS_METHODS = [
  'greenhouse',
  'lever',
  'ashby',
  'workable',
  'smartrecruiters',
  'recruitee',
  'workday',
  'oracle',
  'icims',
  'personio',
  'teamtailor',
  'breezy',
  'pinpoint',
  'bamboohr',
  'gem',
  'rippling',
  'hibob',
  'jazzhr',
  'jobvite',
  'zohorecruit',
  'paylocity',
  'keka',
  'successfactors',
  'wantedly',
  'green',
  'yc',
  'eightfold',
  'apple',
  'google',
  'amazon',
] as const satisfies readonly SourceMethod[]

export type AtsMethod = (typeof ATS_METHODS)[number]

export const BROWSER_METHODS = ['browser', 'llm'] as const satisfies readonly SourceMethod[]

export function isAtsMethod(method: string | null | undefined): method is AtsMethod {
  return !!method && (ATS_METHODS as readonly string[]).includes(method)
}

export function needsBrowser(method: string | null | undefined): boolean {
  return !!method && (BROWSER_METHODS as readonly string[]).includes(method)
}

export interface Recipe {
  method: SourceMethod
  atsSlug?: string | null
  url?: string | null
  config?: Record<string, unknown>
}

export const WORKPLACES = ['remote', 'hybrid', 'onsite', 'unknown'] as const
export type Workplace = (typeof WORKPLACES)[number]

const httpUrl = z
  .string()
  .trim()
  .max(2048)
  .refine((v) => {
    try {
      const u = new URL(v)
      return u.protocol === 'http:' || u.protocol === 'https:'
    } catch {
      return false
    }
  }, 'must be an absolute http(s) URL')

/** The single shape every extractor must produce. Rows failing this go to quarantine. */
export const extractedJobSchema = z.object({
  externalId: z.string().trim().min(1).max(256).nullable(),
  url: httpUrl,
  applyUrl: httpUrl.nullable(),
  title: z
    .string()
    .trim()
    .min(2)
    .max(300)
    // Any script counts (Japanese, Korean, Thai …): the point is to reject titles that are only digits or symbols.
    .refine((t) => /\p{L}/u.test(t), 'title must contain letters'),
  description: z.string().max(200_000).nullable(),
  department: z.string().trim().max(300).nullable(),
  location: z.string().trim().max(2000).nullable(),
  workplace: z.enum(WORKPLACES),
  employmentType: z.string().trim().max(100).nullable(),
  postedAt: z.string().nullable(),
  salaryMin: z.number().int().nonnegative().nullable(),
  salaryMax: z.number().int().nonnegative().nullable(),
  salaryCurrency: z.string().trim().max(8).nullable(),
  countryCodes: z.array(z.string().length(2)).max(100),
})

export type ExtractedJob = z.infer<typeof extractedJobSchema>

/** Loosely-typed extractor output; validated into ExtractedJob before use. */
export type RawJob = { [K in keyof ExtractedJob]?: unknown }

export interface ExtractResult {
  jobs: RawJob[]
  /** Raw body we fetched, used for change detection and debugging snapshots. */
  snapshot: string
  snapshotType: 'json' | 'html'
  /** False when the list may be partial (pagination cap, render timeout). Partial lists never delist. */
  complete: boolean
  finalUrl?: string
  /** `llm` pages: a fingerprint of what the model reads, kept so an unchanged page isn't read again. */
  pageHash?: string
  /**
   * Nothing changed since the last read, so nothing was extracted and the stored jobs stand as they are: an `llm` page
   * the model read last time, or a board whose server answered `304 Not Modified` to the stored `etag`.
   */
  pageUnchanged?: boolean
  /** The list response's `ETag`, kept so the next scrape can ask whether it changed (see `list-state.ts`). */
  etag?: string
  /** A rule recipe that reproduces this model read, to scrape with from now on. */
  learned?: Recipe
}

export function emptyJob(partial: RawJob): RawJob {
  return {
    externalId: null,
    applyUrl: null,
    description: null,
    department: null,
    location: null,
    workplace: 'unknown',
    employmentType: null,
    postedAt: null,
    salaryMin: null,
    salaryMax: null,
    salaryCurrency: null,
    countryCodes: [],
    ...partial,
  }
}
