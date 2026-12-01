import { ScrapeError } from '../errors'
import { fetchJson } from '../http'
import { cleanText, htmlToText, toIsoDate, toInt } from '../text'
import { emptyJob, type ExtractResult, type RawJob } from '../types'
import { asArray, asRecord, joinNonEmpty, str, workplaceFrom } from './shared'

const FREQUENCY_YEARLY = /year|annual/i

export function parsePinpoint(data: unknown): RawJob[] {
  return asArray(asRecord(data).data).map((item) => {
    const j = asRecord(item)
    const location = asRecord(j.location)
    const job = asRecord(j.job)
    const yearly = FREQUENCY_YEARLY.test(String(j.compensation_frequency ?? ''))
    const description = [j.description, j.key_responsibilities, j.skills_knowledge_expertise, j.benefits]
      .map((part) => htmlToText(str(part)))
      .filter(Boolean)
      .join('\n\n')
    return emptyJob({
      externalId: str(j.id),
      url: str(j.url),
      title: cleanText(j.title, 300),
      description: description || null,
      department: str(asRecord(job.department).name),
      location: joinNonEmpty([location.name ?? location.city, location.province], ', '),
      workplace: workplaceFrom(j.workplace_type),
      employmentType: str(j.employment_type_text) ?? str(j.employment_type),
      postedAt: toIsoDate(j.created_at ?? j.deadline_at),
      salaryMin: yearly ? toInt(j.compensation_minimum) : null,
      salaryMax: yearly ? toInt(j.compensation_maximum) : null,
      salaryCurrency: yearly ? str(j.compensation_currency) : null,
    })
  })
}

export async function fetchPinpoint(slug: string): Promise<ExtractResult> {
  try {
    const { data, raw } = await fetchJson(`https://${encodeURIComponent(slug)}.pinpointhq.com/postings.json`)
    if (!Array.isArray(asRecord(data).data)) throw new ScrapeError('schema_invalid', 'Pinpoint response missing data array')
    return { jobs: parsePinpoint(data), snapshot: raw, snapshotType: 'json', complete: true }
  } catch (err) {
    if (err instanceof ScrapeError && err.status === 404) {
      throw new ScrapeError('config', `Pinpoint company "${slug}" not found`, { status: 404 })
    }
    throw err
  }
}
