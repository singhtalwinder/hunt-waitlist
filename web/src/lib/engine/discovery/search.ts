import { google } from '@ai-sdk/google'
import { generateText } from 'ai'
import { aiConfigured, fastModelId } from '@/lib/ai/models'
import { noteAiError, recordUsage } from '@/lib/ai/telemetry'

/**
 * Finds a company's careers page or job board with a web search, for the companies whose own site gave our crawler
 * nothing to follow. Gemini's Google Search grounding does the searching: 5,000 searches a month are free, then
 * $14 per 1,000, and one lookup can run several searches, so callers keep to a daily budget (`SearchBudget`) and
 * look each company up once (`companies.search_attempted_at`).
 *
 * What comes back is a lead, not a fact. Search results can be another organisation with a similar name, so the
 * page still has to be read by `detectSource`, and its postings checked against the company (`board-check.ts`).
 */

export interface SearchFinding {
  website: string | null
  careersUrl: string | null
  atsUrl: string | null
  /** Searches the lookup ran, which is what is billed. */
  queries: number
}

/** How many more lookups a run may start. Shared by the concurrent evaluations of one run. */
export interface SearchBudget {
  left: number
}

const REDIRECT = /vertexaisearch\.cloud\.google\.com\/grounding-api-redirect/

/** The model often cites Google's redirect link instead of the page. Follow it to the page. */
export async function resolveSearchUrl(url: string | null | undefined): Promise<string | null> {
  if (!url || typeof url !== 'string') return null
  let target = url.trim()
  if (!/^https?:\/\//i.test(target)) target = `https://${target}`
  try {
    new URL(target)
  } catch {
    return null
  }
  if (!REDIRECT.test(target)) return target
  try {
    const res = await fetch(target, { redirect: 'follow', signal: AbortSignal.timeout(10_000) })
    return res.url && !REDIRECT.test(res.url) ? res.url : null
  } catch {
    return null
  }
}

/** The first JSON object in the model's reply, which may wrap it in prose or a code fence. */
export function parseFinding(text: string): { website: unknown; careers_url: unknown; ats_url: unknown } {
  const m = text.match(/\{[\s\S]*\}/)
  if (!m) return { website: null, careers_url: null, ats_url: null }
  try {
    return JSON.parse(m[0])
  } catch {
    return { website: null, careers_url: null, ats_url: null }
  }
}

export async function findCareersByWebSearch(company: { name: string; domain: string; country?: string | null }): Promise<SearchFinding | null> {
  if (!aiConfigured()) return null
  try {
    const res = await generateText({
      model: google(fastModelId()),
      tools: { google_search: google.tools.googleSearch({}) },
      temperature: 0,
      prompt: [
        `Find where the organisation "${company.name}" (website ${company.domain}${company.country ? `, country ${company.country}` : ''}) publishes its job openings. Search the web.`,
        'Reply with JSON only, no prose: {"website": its own domain or null, "careers_url": the page that lists its job openings or null, "ats_url": the job board it uses on an applicant-tracking system (Workday, SuccessFactors, Taleo, iCIMS, Greenhouse, Lever, Teamtailor, Personio, Recruitee, etc.) or null}',
        'Use only URLs you actually saw in the search results. If you did not find one, use null.',
      ].join('\n'),
    })
    recordUsage('search', { input: res.usage?.inputTokens, output: res.usage?.outputTokens })
    const queries = ((res.providerMetadata as { google?: { groundingMetadata?: { webSearchQueries?: unknown[] } } } | undefined)?.google?.groundingMetadata?.webSearchQueries ?? []).length
    const found = parseFinding(res.text)
    const [careersUrl, atsUrl] = await Promise.all([resolveSearchUrl(found.careers_url as string | null), resolveSearchUrl(found.ats_url as string | null)])
    const website = typeof found.website === 'string' && found.website.trim() ? found.website.trim() : null
    return { website, careersUrl, atsUrl, queries }
  } catch (err) {
    noteAiError(err)
    return null
  }
}
