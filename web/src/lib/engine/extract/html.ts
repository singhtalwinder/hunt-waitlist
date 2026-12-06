import * as cheerio from 'cheerio'
import { absoluteUrl, cleanText, normalizeUrl, rootDomain } from '../text'
import { emptyJob, type RawJob } from '../types'

const JOB_PATH = /\/(jobs?|careers?|positions?|openings?|vacanc(y|ies)|roles?|opportunit(y|ies)|o)\/[^/?#]+/i
const NOT_JOB_PATH = /\/(blog|news|press|about|team|privacy|terms|legal|login|signup|cookie|events?|category|tag|departments?|locations?|teams?)(\/|$)/i
const GENERIC_TEXT = /^(apply|apply now|learn more|read more|view( job| role| details)?|see (all|more)|details|more|open positions?|careers?|jobs?|join us|search|back|next|previous)$/i
const ROLE_WORDS =
  /\b(engineer|developer|designer|manager|lead|director|head|analyst|scientist|architect|specialist|consultant|coordinator|associate|intern|administrator|officer|representative|executive|strategist|writer|researcher|recruiter|counsel|accountant|operator|technician|advocate|partner|vp|president|product|marketing|sales|support|success|operations|security|devops|sre|ml|ai|data)\b/i

export function looksLikeJobTitle(text: string): boolean {
  if (text.length < 4 || text.length > 140) return false
  if (GENERIC_TEXT.test(text)) return false
  const words = text.split(/\s+/).length
  if (words > 18) return false
  return ROLE_WORDS.test(text)
}

/**
 * Heuristic extraction from a careers listing page: anchors whose URL looks like a job
 * detail page and whose text looks like a role title.
 */
export interface HtmlExtractOptions {
  /**
   * A path prefix learned for this site (e.g. "/jobs/vacancies"). Links under it are job pages, so the
   * generic path and title guesses are skipped. Set by AI discovery, never guessed at scrape time.
   */
  jobPathPrefix?: string
  /** Regex (as text) the last path segment must match, to tell postings from nav pages under the same prefix. */
  jobSlugPattern?: string
}

export function extractHtmlJobs(html: string, pageUrl: string, options: HtmlExtractOptions = {}): RawJob[] {
  const $ = cheerio.load(html)
  const pageDomain = rootDomain(pageUrl)
  const seen = new Map<string, RawJob>()
  const prefix = options.jobPathPrefix?.replace(/\/+$/, '')
  let slugPattern: RegExp | null = null
  try {
    slugPattern = options.jobSlugPattern ? new RegExp(options.jobSlugPattern, 'i') : null
  } catch {
    slugPattern = null
  }

  $('a[href]').each((_, el) => {
    const href = $(el).attr('href')
    if (!href) return
    const url = absoluteUrl(href, pageUrl)
    if (!url) return
    const linkDomain = rootDomain(url)
    if (linkDomain !== pageDomain) return
    const path = new URL(url).pathname
    if (prefix) {
      if (!path.startsWith(`${prefix}/`) || path.length <= prefix.length + 1) return
      if (slugPattern && !slugPattern.test(path.split('/').filter(Boolean).pop() ?? '')) return
    } else if (!JOB_PATH.test(path) || NOT_JOB_PATH.test(path)) return

    const $el = $(el)
    const heading = $el.find('h1, h2, h3, h4, h5, [class*="title" i]').first().text()
    const title = cleanText(heading || $el.attr('aria-label') || $el.text(), 300)
    if (!title || (prefix ? title.length < 4 || GENERIC_TEXT.test(title) : !looksLikeJobTitle(title))) return

    const container = $el.closest('li, tr, article, [class*="job" i], [class*="position" i], [class*="opening" i]')
    const locationText = cleanText(
      container.find('[class*="location" i], [data-location]').first().text() || null,
      300,
    )
    const department = cleanText(container.find('[class*="department" i], [class*="team" i]').first().text() || null, 200)

    const key = normalizeUrl(url)
    if (!seen.has(key)) {
      seen.set(key, emptyJob({ url, title, location: locationText, department }))
    }
  })

  return [...seen.values()]
}

/** All same-site links on a page, used for discovering careers pages. */
export function extractLinks(html: string, pageUrl: string): { url: string; text: string }[] {
  const $ = cheerio.load(html)
  const out: { url: string; text: string }[] = []
  $('a[href]').each((_, el) => {
    const url = absoluteUrl($(el).attr('href') ?? '', pageUrl)
    if (url) out.push({ url, text: cleanText($(el).text(), 200) ?? '' })
  })
  return out
}

export const NOISE_DOMAINS =
  /(^|\.)(google|facebook|twitter|x|linkedin|instagram|youtube|github|medium|apple|microsoft|amazon|cloudflare|wordpress|wix|squarespace|shopify|hubspot|intercom|zendesk|stripe\.network|gstatic|googleapis|doubleclick|vimeo|tiktok|reddit|glassdoor|indeed|crunchbase|wikipedia|t\.co|bit\.ly|greenhouse|lever|ashbyhq|workable|smartrecruiters|recruitee|myworkdayjobs|oraclecloud|icims|personio|teamtailor|breezy\.hr|pinpointhq|bamboohr|gem|rippling|hibob|applytojob|jobvite|zohorecruit|paylocity|keka|dayforcehcm|ycombinator|workatastartup|notion|typeform|calendly|gravatar|w3|schema|mozilla|adobe|figma|slack|discord|zoom|apps\.apple|play\.google|businesswire|prnewswire|globenewswire|nytimes|wsj|cnn|cnbc|bloomberg|foxnews|foxbusiness|forbes|techcrunch|reuters|barrons|theverge|arstechnica|venturebeat|zdnet|g2|capterra|gartner|forrester|trustpilot|trustradius|builtin|arxiv|chatgpt|perplexity|grok|goo|hsforms|whatsapp|on24|docusign|mailchimp|eventbrite)\.[a-z.]+$/i

/** Free hosting and link-shortener domains: the site is someone's project, not a company's own domain. */
export const HOSTING_DOMAINS = /^(webflow\.io|lovable\.app|vercel\.app|netlify\.app|herokuapp\.com|github\.io|pages\.dev|workers\.dev|onrender\.com|fly\.dev|framer\.website|framer\.app|carrd\.co|bubbleapps\.io|wixsite\.com|myshopify\.com|wkf\.ms|linktr\.ee|notion\.site|bit\.ly|lnkd\.in|ow\.ly|tinyurl\.com)$/i

/** External company domains linked from a page, for network expansion. */
export function extractOutboundDomains(html: string, pageUrl: string): { domain: string; url: string }[] {
  const own = rootDomain(pageUrl)
  const found = new Map<string, string>()
  for (const { url } of extractLinks(html, pageUrl)) {
    const domain = rootDomain(url)
    if (!domain || domain === own || NOISE_DOMAINS.test(domain) || HOSTING_DOMAINS.test(domain)) continue
    if (!/\.[a-z]{2,}$/i.test(domain)) continue
    if (!found.has(domain)) found.set(domain, url)
  }
  return [...found.entries()].map(([domain, url]) => ({ domain, url }))
}
