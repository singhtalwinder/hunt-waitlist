import { ScrapeError } from '../errors'
import { fetchJson } from '../http'
import { cleanText, htmlToText, toIsoDate, toInt } from '../text'
import { emptyJob, type ExtractResult, type RawJob } from '../types'
import { asArray, asRecord, joinNonEmpty, notModifiedResult, str, uniqueCodes, workplaceFrom } from './shared'

function leverDescription(j: Record<string, unknown>): string | null {
  const parts = [str(j.descriptionPlain) ?? htmlToText(str(j.description))]
  for (const list of asArray(j.lists)) {
    const l = asRecord(list)
    const body = htmlToText(str(l.content))
    if (body) parts.push(`${str(l.text) ?? ''}\n${body}`.trim())
  }
  parts.push(str(j.additionalPlain) ?? htmlToText(str(j.additional)))
  const text = parts.filter(Boolean).join('\n\n').trim()
  return text || null
}

export function parseLever(data: unknown): RawJob[] {
  return asArray(data).map((item) => {
    const j = asRecord(item)
    const cats = asRecord(j.categories)
    const salary = asRecord(j.salaryRange)
    const allLocations = asArray(cats.allLocations)
    return emptyJob({
      externalId: str(j.id),
      url: str(j.hostedUrl),
      applyUrl: str(j.applyUrl),
      title: cleanText(j.text, 300),
      description: leverDescription(j),
      department: joinNonEmpty([cats.department, cats.team], ' / '),
      location: joinNonEmpty(allLocations.length ? allLocations : [cats.location]),
      workplace: workplaceFrom(j.workplaceType),
      employmentType: str(cats.commitment),
      postedAt: toIsoDate(j.createdAt),
      salaryMin: str(salary.interval)?.includes('year') ? toInt(salary.min) : null,
      salaryMax: str(salary.interval)?.includes('year') ? toInt(salary.max) : null,
      salaryCurrency: str(salary.currency),
      countryCodes: uniqueCodes([j.country]),
    })
  })
}

export async function fetchLever(slug: string, config: Record<string, unknown> = {}, etag?: string): Promise<ExtractResult> {
  const host = config.region === 'eu' ? 'https://api.eu.lever.co' : 'https://api.lever.co'
  try {
    const res = await fetchJson(`${host}/v0/postings/${encodeURIComponent(slug)}?mode=json`, { ifNoneMatch: etag })
    if (res.notModified) return notModifiedResult(res.etag)
    if (!Array.isArray(res.data)) throw new ScrapeError('schema_invalid', 'Lever response was not an array')
    return { jobs: parseLever(res.data), snapshot: res.raw, snapshotType: 'json', complete: true, etag: res.etag }
  } catch (err) {
    if (err instanceof ScrapeError && err.status === 404) {
      throw new ScrapeError('config', `Lever site "${slug}" not found`, { status: 404 })
    }
    throw err
  }
}
