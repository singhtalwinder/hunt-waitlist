import { ScrapeError } from '../errors'
import { fetchJson } from '../http'
import { cleanText, htmlToText, toIsoDate } from '../text'
import { emptyJob, type ExtractResult, type RawJob } from '../types'
import { asArray, asRecord, joinNonEmpty, notModifiedResult, str, uniqueCodes, workplaceFrom } from './shared'

const EMPLOYMENT: Record<string, string> = {
  FullTime: 'full_time',
  PartTime: 'part_time',
  Contract: 'contract',
  Intern: 'internship',
  Temporary: 'temporary',
}

function salaryFromComponents(comp: Record<string, unknown>) {
  for (const c of asArray(comp.summaryComponents)) {
    const s = asRecord(c)
    if (s.compensationType === 'Salary' && String(s.interval ?? '').includes('YEAR')) {
      const min = Number(s.minValue)
      const max = Number(s.maxValue)
      return {
        salaryMin: Number.isFinite(min) ? Math.round(min) : null,
        salaryMax: Number.isFinite(max) ? Math.round(max) : null,
        salaryCurrency: str(s.currencyCode),
      }
    }
  }
  return {}
}

export function parseAshby(data: unknown): RawJob[] {
  return asArray(asRecord(data).jobs)
    .map(asRecord)
    .filter((j) => j.isListed !== false)
    .map((j) => {
      const secondary = asArray(j.secondaryLocations).map((l) => asRecord(l).location)
      const country = asRecord(asRecord(j.address).postalAddress).addressCountry
      return emptyJob({
        externalId: str(j.id),
        url: str(j.jobUrl),
        applyUrl: str(j.applyUrl),
        title: cleanText(j.title, 300),
        description: str(j.descriptionPlain) ?? htmlToText(str(j.descriptionHtml)),
        department: joinNonEmpty([j.department, j.team], ' / '),
        location: joinNonEmpty([j.location, ...secondary]),
        workplace: j.isRemote === true ? 'remote' : workplaceFrom(j.workplaceType),
        employmentType: EMPLOYMENT[String(j.employmentType)] ?? str(j.employmentType),
        postedAt: toIsoDate(j.publishedAt),
        countryCodes: uniqueCodes([country]),
        ...salaryFromComponents(asRecord(j.compensation)),
      })
    })
}

export async function fetchAshby(slug: string, etag?: string): Promise<ExtractResult> {
  const url = `https://api.ashbyhq.com/posting-api/job-board/${encodeURIComponent(slug)}?includeCompensation=true`
  try {
    const res = await fetchJson(url, { ifNoneMatch: etag })
    if (res.notModified) return notModifiedResult(res.etag)
    if (!Array.isArray(asRecord(res.data).jobs)) {
      throw new ScrapeError('schema_invalid', 'Ashby response missing jobs array')
    }
    return { jobs: parseAshby(res.data), snapshot: res.raw, snapshotType: 'json', complete: true, etag: res.etag }
  } catch (err) {
    if (err instanceof ScrapeError && err.status === 404) {
      throw new ScrapeError('config', `Ashby board "${slug}" not found`, { status: 404 })
    }
    throw err
  }
}
