import { fetchJson } from '../http'
import { cleanText, htmlToText, toIsoDate } from '../text'
import { emptyJob, type ExtractResult, type RawJob } from '../types'
import { asArray, asRecord, joinNonEmpty, str, uniqueCodes } from './shared'

const API = 'https://api.smartrecruiters.com/v1/companies'
const PAGE = 100
const MAX_PAGES = 30

export function parseSmartRecruitersPage(slug: string, data: unknown): RawJob[] {
  return asArray(asRecord(data).content).map((item) => {
    const j = asRecord(item)
    const loc = asRecord(j.location)
    const id = str(j.id)
    return emptyJob({
      externalId: id,
      url: id ? `https://jobs.smartrecruiters.com/${encodeURIComponent(slug)}/${id}` : null,
      title: cleanText(j.name, 300),
      department: str(asRecord(j.department).label) ?? str(asRecord(j.function).label),
      location: str(loc.fullLocation) ?? joinNonEmpty([loc.city, loc.region, loc.country], ', '),
      workplace: loc.remote === true ? 'remote' : loc.hybrid === true ? 'hybrid' : 'unknown',
      employmentType: str(asRecord(j.typeOfEmployment).label),
      postedAt: toIsoDate(j.releasedDate),
      countryCodes: uniqueCodes([loc.country]),
    })
  })
}

export async function fetchSmartRecruiters(slug: string): Promise<ExtractResult> {
  const jobs: RawJob[] = []
  const raws: string[] = []
  let total = Infinity
  let page = 0
  while (page < MAX_PAGES && page * PAGE < total) {
    const { data, raw } = await fetchJson(
      `${API}/${encodeURIComponent(slug)}/postings?limit=${PAGE}&offset=${page * PAGE}`,
    )
    raws.push(raw)
    const body = asRecord(data)
    total = Number(body.totalFound ?? 0)
    const pageJobs = parseSmartRecruitersPage(slug, data)
    jobs.push(...pageJobs)
    if (pageJobs.length < PAGE) break
    page += 1
  }
  return {
    jobs,
    snapshot: raws.join('\n'),
    snapshotType: 'json',
    complete: jobs.length >= total || page < MAX_PAGES,
  }
}

export async function describeSmartRecruiters(slug: string, externalId: string): Promise<string | null> {
  const { data } = await fetchJson(`${API}/${encodeURIComponent(slug)}/postings/${encodeURIComponent(externalId)}`)
  const sections = asRecord(asRecord(asRecord(data).jobAd).sections)
  const parts = ['jobDescription', 'qualifications', 'additionalInformation', 'companyDescription']
    .map((key) => {
      const s = asRecord(sections[key])
      const text = htmlToText(str(s.text))
      return text ? `${str(s.title) ?? ''}\n${text}`.trim() : null
    })
    .filter(Boolean)
  return parts.length ? parts.join('\n\n') : null
}
