import { dominantJobPrefix } from '../discovery/urls'
import { normalizeUrl } from '../text'
import type { RawJob } from '../types'
import { extractHtmlJobs, type HtmlExtractOptions } from './html'

const MIN_JOBS = 3
const MIN_RECALL = 0.8
const MIN_PRECISION = 0.85

function lastSegment(url: string): string {
  try {
    return new URL(url).pathname.split('/').filter(Boolean).pop() ?? ''
  } catch {
    return ''
  }
}

/**
 * A link rule that finds the jobs the model found on this page, so later scrapes of it need no model. The bar is
 * detection's recipe check: nearly every job the model listed, and little else. Detection can miss a rule the model's
 * own list later reveals (it only had its samples), so every model read gets another chance. Null when none fits.
 */
export function learnLinkRule(html: string, pageUrl: string, modelJobs: readonly RawJob[]): HtmlExtractOptions | null {
  const urls = modelJobs.map((j) => String(j.url ?? '')).filter(Boolean)
  const wanted = new Set(urls.map(normalizeUrl))
  if (wanted.size < MIN_JOBS) return null
  const top = dominantJobPrefix(urls)
  if (!top) return null
  const idLike = urls.filter((u) => /\d{3,}/.test(lastSegment(u))).length >= urls.length * 0.9
  const options: HtmlExtractOptions[] = [{ jobPathPrefix: top.prefix }, ...(idLike ? [{ jobPathPrefix: top.prefix, jobSlugPattern: '\\d{3,}' }] : [])]
  for (const option of options) {
    const found = new Set(extractHtmlJobs(html, pageUrl, option).map((j) => normalizeUrl(String(j.url ?? ''))))
    const hit = [...found].filter((k) => wanted.has(k)).length
    if (found.size && hit / wanted.size >= MIN_RECALL && hit / found.size >= MIN_PRECISION) return option
  }
  return null
}
