import * as cheerio from 'cheerio'
import { generateText, Output } from 'ai'
import { z } from 'zod'
import { aiConfigured, fastModel } from '@/lib/ai/models'
import { noteAiError, recordUsage } from '@/lib/ai/telemetry'
import { ScrapeError } from '../errors'
import { absoluteUrl, cleanText, normalizeUrl } from '../text'
import { emptyJob, type RawJob } from '../types'

const MAX_CHARS = 40_000

// No .max() on the array: Gemini rejects schemas with large array bounds ("too many states for serving").
const llmJobsSchema = z.object({
  jobs: z.array(
    z.object({
      title: z.string(),
      url: z.string(),
      location: z.string().nullable(),
      department: z.string().nullable(),
    }),
  ),
})

/** Compact page representation: visible text plus a numbered list of links. */
export function pageDigest(html: string, pageUrl: string): { digest: string; links: Map<string, string> } {
  const $ = cheerio.load(html)
  $('script, style, noscript, svg, iframe, header nav, footer').remove()
  const links = new Map<string, string>()
  const lines: string[] = []
  $('a[href]').each((_, el) => {
    const url = absoluteUrl($(el).attr('href') ?? '', pageUrl)
    const text = cleanText($(el).text(), 200)
    if (!url || !text) return
    const key = normalizeUrl(url)
    if (links.has(key)) return
    links.set(key, url)
    lines.push(`- [${text}](${url})`)
  })
  const body = cleanText($('main').text() || $('body').text(), MAX_CHARS / 2) ?? ''
  const digest = `PAGE TEXT:\n${body}\n\nLINKS:\n${lines.join('\n')}`.slice(0, MAX_CHARS)
  return { digest, links }
}

/**
 * Last-resort extraction: asks a small model to list job postings. Only URLs that
 * actually appear on the page are accepted, so the model cannot invent jobs.
 */
export async function extractJobsWithLlm(html: string, pageUrl: string): Promise<RawJob[]> {
  if (!aiConfigured()) throw new ScrapeError('config', 'LLM extraction requires GOOGLE_GENERATIVE_AI_API_KEY')
  const { digest, links } = pageDigest(html, pageUrl)
  const call = generateText({
    model: fastModel(),
    output: Output.object({ schema: llmJobsSchema }),
    temperature: 0,
    prompt: [
      'You extract open job postings from a company careers page.',
      'Return every individual job opening listed on the page. Use the exact URL from the LINKS list for each job.',
      'Do not include navigation links, department pages, blog posts, or generic "apply" links.',
      'If the page lists no jobs, return an empty list.',
      '',
      digest,
    ].join('\n'),
  })
  let output: Awaited<typeof call>['output']
  try {
    const result = await call
    output = result.output
    recordUsage('page-llm', { input: result.usage?.inputTokens, output: result.usage?.outputTokens })
  } catch (err) {
    noteAiError(err)
    throw err
  }
  return output.jobs
    .slice(0, 500)
    .map((j) => {
      const url = links.get(normalizeUrl(absoluteUrl(j.url, pageUrl) ?? ''))
      if (!url) return null
      return emptyJob({ url, title: cleanText(j.title, 300), location: cleanText(j.location), department: cleanText(j.department) })
    })
    .filter((j): j is RawJob => j !== null)
}
