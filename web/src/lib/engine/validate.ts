import { extractedJobSchema, type ExtractedJob, type RawJob } from './types'
import { normalizeUrl, stripTitleLabel } from './text'

export interface ValidationResult {
  valid: ExtractedJob[]
  invalid: { payload: RawJob; reason: string }[]
}

export const MAX_JOB_AGE_DAYS = 56
export const STALE_CLOSE_REASON = `older_than_${MAX_JOB_AGE_DAYS}_days`

export function jobKey(job: { externalId?: string | null; url: string }): string {
  return job.externalId ? `id:${job.externalId}` : `url:${normalizeUrl(job.url)}`
}

/** True when we should keep the listing: no date, unparseable date, or posted within 56 days. */
export function isFreshJob(postedAt: string | null | undefined, now = Date.now()): boolean {
  if (!postedAt) return true
  const t = new Date(postedAt).getTime()
  if (!Number.isFinite(t)) return true
  return t >= now - MAX_JOB_AGE_DAYS * 864e5
}

/** Validates every raw row independently; one bad row never sinks the rest. Dedupes by key. */
export function validateJobs(raw: RawJob[]): ValidationResult {
  const valid: ExtractedJob[] = []
  const invalid: ValidationResult['invalid'] = []
  const seenKeys = new Set<string>()
  const seenUrls = new Set<string>()

  for (const payload of raw) {
    const parsed = extractedJobSchema.safeParse(
      typeof payload.title === 'string' ? { ...payload, title: stripTitleLabel(payload.title) } : payload,
    )
    if (!parsed.success) {
      const reason = parsed.error.issues
        .slice(0, 3)
        .map((i) => `${i.path.join('.') || 'row'}: ${i.message}`)
        .join('; ')
      invalid.push({ payload, reason })
      continue
    }
    const job = parsed.data
    if (job.salaryMin !== null && job.salaryMax !== null && job.salaryMin > job.salaryMax) {
      ;[job.salaryMin, job.salaryMax] = [job.salaryMax, job.salaryMin]
    }
    const key = jobKey(job)
    const url = normalizeUrl(job.url)
    if (seenKeys.has(key) || seenUrls.has(url)) continue
    seenKeys.add(key)
    seenUrls.add(url)
    valid.push(job)
  }
  return { valid, invalid }
}
