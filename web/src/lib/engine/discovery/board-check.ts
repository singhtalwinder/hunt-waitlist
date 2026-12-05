import { generateText, Output } from 'ai'
import * as cheerio from 'cheerio'
import { z } from 'zod'
import { aiConfigured, fastModel, fastProviderOptions } from '@/lib/ai/models'
import { noteAiError, recordUsage } from '@/lib/ai/telemetry'
import { fetchHtml } from '../http'
import { cleanText, htmlToText } from '../text'

/**
 * A job board found by guessing its name proves nothing until someone looks at what it lists. This is that look:
 * the company's own homepage next to a few of the postings, and a small model's call on whether they are the same
 * organisation. It is the fallback for what `confirmBoardOwner` can't settle from links alone, and it is told that
 * a shared word is the usual trap (two unrelated employers called "Mercury").
 */

export interface BoardCheckCompany {
  name: string
  domain: string
  country?: string | null
  industry?: string | null
}

export interface BoardCheckJob {
  title: string
  url: string
  location?: string | null
  description?: string | null
}

export type BoardVerdict = 'same' | 'different' | 'unsure'

const schema = z.object({
  verdict: z.enum(['same', 'different', 'unsure']),
  reason: z.string(),
})

const SAMPLE_JOBS = 4
const SNIPPET_CHARS = 450
const TITLES_SHOWN = 12

/** What the company says about itself: title, description and the start of the visible text. */
export function describeHomepage(html: string | null | undefined): string {
  if (!html) return ''
  const $ = cheerio.load(html)
  const title = cleanText($('title').first().text(), 120)
  const meta = cleanText($('meta[name="description"]').attr('content') ?? $('meta[property="og:description"]').attr('content'), 300)
  $('script, style, nav, footer, noscript').remove()
  const text = cleanText($('body').text().replace(/\s+/g, ' '), 350)
  return [title && `Title: ${title}`, meta && `Description: ${meta}`, text && `Text: ${text}`].filter(Boolean).join('\n')
}

/** Postings spread across the list rather than the first few, which are often the same team. */
export function pickSample<T>(jobs: T[], n = SAMPLE_JOBS): T[] {
  if (jobs.length <= n) return jobs
  const step = jobs.length / n
  return Array.from({ length: n }, (_, i) => jobs[Math.floor(i * step)])
}

/** The opening of a posting: its own text when the board gave one, else the posting page. */
async function snippet(job: BoardCheckJob): Promise<string> {
  const own = htmlToText(job.description)
  if (own && own.length >= 80) return own.slice(0, SNIPPET_CHARS)
  try {
    const res = await fetchHtml(job.url, { retries: 0, timeoutMs: 10_000 })
    return (htmlToText(res.body) ?? '').slice(0, SNIPPET_CHARS)
  } catch {
    return own?.slice(0, SNIPPET_CHARS) ?? ''
  }
}

export function boardCheckPrompt(company: BoardCheckCompany, homepage: string, jobs: { title: string; location: string | null; text: string }[], allTitles: string[], total: number): string {
  return [
    'We found a job board by guessing its name from a company name, and need to know whether it is really that company\'s board.',
    'Answer "same" only when the postings clearly come from this very organisation: its name, products, locations or line of business match what its own website says.',
    'Answer "different" when they clearly come from another organisation, even one with the same or a similar name (two unrelated employers sharing a word is the usual trap).',
    'Answer "unsure" when you cannot tell. Do not guess. Keep the reason to one short sentence.',
    '',
    `COMPANY: ${company.name} (${company.domain})${company.country ? `, country ${company.country}` : ''}${company.industry ? `, industry ${company.industry}` : ''}`,
    homepage ? `ITS OWN WEBSITE:\n${homepage}` : 'ITS OWN WEBSITE: (could not be read)',
    '',
    `THE BOARD: ${total} postings. Titles: ${allTitles.slice(0, TITLES_SHOWN).join('; ')}`,
    ...jobs.map((j, i) => `POSTING ${i + 1}: ${j.title}${j.location ? ` | ${j.location}` : ''}\n${j.text}`),
  ].join('\n')
}

/**
 * Whether the postings on a guessed board belong to this company. `unsure` on any failure, so a guess is never approved
 * by an error. Costs a fraction of a cent.
 */
export async function checkBoardBelongs(
  company: BoardCheckCompany,
  homeHtml: string | null | undefined,
  jobs: BoardCheckJob[],
): Promise<{ verdict: BoardVerdict; reason: string }> {
  if (!aiConfigured() || !jobs.length) return { verdict: 'unsure', reason: 'no model or no postings' }
  try {
    const sample = pickSample(jobs)
    const texts = await Promise.all(sample.map(snippet))
    const prompt = boardCheckPrompt(
      company,
      describeHomepage(homeHtml),
      sample.map((j, i) => ({ title: j.title, location: j.location ?? null, text: texts[i] })),
      jobs.map((j) => j.title),
      jobs.length,
    )
    const { output, usage } = await generateText({
      model: fastModel(),
      output: Output.object({ schema }),
      temperature: 0,
      maxOutputTokens: 300,
      providerOptions: fastProviderOptions(),
      prompt,
    })
    recordUsage('board-check', { input: usage?.inputTokens, output: usage?.outputTokens })
    return { verdict: output.verdict, reason: output.reason.slice(0, 220) }
  } catch (err) {
    noteAiError(err)
    return { verdict: 'unsure', reason: `check failed: ${String((err as Error)?.message ?? err).slice(0, 120)}` }
  }
}
