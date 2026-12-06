import * as cheerio from 'cheerio'
import { jobPathPrefix } from '../discovery/urls'
import { absoluteUrl, cleanText, normalizeUrl, rootDomain } from '../text'
import { emptyJob, type RawJob } from '../types'

const JOB_PATH = /\/(jobs?|careers?|positions?|openings?|vacanc(y|ies)|roles?|opportunit(y|ies)|o)\/[^/?#]+/i
/**
 * Path words for "jobs" in other languages. Alone they prove nothing (a news site has a `/recruit/` page too), so a link under
 * one only counts as a job when it sits in a list of postings (see {@link jobListPrefixes}).
 */
const JOB_PATH_INTL = /\/(recruit(ment)?|求人|採用|招聘|招募|職缺|职位|채용|tuyen-?dung|viec-?lam|lowongan|loker|karir(?:ier)?|karriere|stellen(angebote)?|stellenangebot|emplois?|vacatures?|vacatur|vagas?|empleos?|trabalhe-conosco)\/[^/?#]+/i
const NOT_JOB_PATH = /\/(blog|news|press|about|team|privacy|terms|legal|login|signup|cookie|events?|category|tag|departments?|locations?|teams?)(\/|$)/i
const GENERIC_TEXT = /^(apply|apply now|learn more|read more|view( job| role| details)?|see (all|more)|details|more|open positions?|careers?|jobs?|join us|search|back|next|previous|(send|submit|upload) (your )?(resume|cv))$/i
const ROLE_WORDS =
  /\b(engineer|developer|designer|manager|lead|director|head|analyst|scientist|architect|specialist|consultant|coordinator|associate|intern|administrator|officer|representative|executive|strategist|writer|researcher|recruiter|counsel|accountant|operator|technician|advocate|partner|vp|president|product|marketing|sales|support|success|operations|security|devops|sre|ml|ai|data)\b/i

export function looksLikeJobTitle(text: string): boolean {
  if (text.length < 4 || text.length > 140) return false
  if (GENERIC_TEXT.test(text)) return false
  const words = text.split(/\s+/).length
  if (words > 18) return false
  return ROLE_WORDS.test(text)
}

/** A job-detail path on any host: a careers-ish path, or a numeric / UUID id segment. */
const ID_SEGMENT = /\/(\d{3,}|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(\/|$)/i
const MIN_HOSTED_JOBS = 3

/**
 * Hosts other than the page's own that the page links to as job pages, at least {@link MIN_HOSTED_JOBS} of them. A careers
 * page often lists its openings itself while the jobs live on an ATS we have no adapter for (`acme.keka.com/careers/jobdetails/42`);
 * one such link is a stray reference, a cluster is the page's own job list. Known ATS and social hosts are skipped: a known
 * ATS is read through its adapter, which is far more complete than the links a page happens to show.
 */
function hostedJobHosts($: cheerio.CheerioAPI, pageUrl: string): Set<string> {
  const pageDomain = rootDomain(pageUrl)
  const byHost = new Map<string, Set<string>>()
  $('a[href]').each((_, el) => {
    const url = absoluteUrl($(el).attr('href') ?? '', pageUrl)
    if (!url) return
    const domain = rootDomain(url)
    if (!domain || domain === pageDomain || NOISE_DOMAINS.test(domain) || HOSTING_DOMAINS.test(domain)) return
    const { host, pathname } = new URL(url)
    if (NOT_JOB_PATH.test(pathname) || !(JOB_PATH.test(pathname) || ID_SEGMENT.test(pathname))) return
    byHost.set(host, (byHost.get(host) ?? new Set()).add(normalizeUrl(url)))
  })
  return new Set([...byHost].filter(([, urls]) => urls.size >= MIN_HOSTED_JOBS).map(([host]) => host))
}

function decoded(text: string): string {
  try {
    return decodeURIComponent(text)
  } catch {
    return text
  }
}

/**
 * One posting's own address segment: an id, a title in a non-Latin script, or a slug of three or more words. A section name
 * (`benefits`, `our-locations`, `diversity-inclusion`) isn't, and neither is a news item, whose address starts with its date
 * (`20231025_216412`, `2026-12-01-results`).
 */
function postingLike(segment: string): boolean {
  const s = decoded(segment).replace(/\.[a-z]{3,5}$/i, '')
  if (/^(19|20)\d{2}[-_./]?\d{2}[-_./]?\d{2}/.test(s)) return false
  return /\d/.test(s) || /[^\x00-\x7f]/.test(s) || s.split(/[-_]/).filter(Boolean).length >= 3
}

const MIN_LIST_LINKS = 4

/**
 * Path prefixes under which the page links to a list of postings, whatever language their titles are in. Four or more
 * same-site links with distinct, posting-like last segments under one prefix are a job list: a menu of sections doesn't
 * have that shape. Without this a link is a job only if its text holds an English role word, and a Japanese,
 * Vietnamese or Chinese careers page lists nothing.
 */
export function jobListPrefixes($: cheerio.CheerioAPI, pageUrl: string): Set<string> {
  const pageDomain = rootDomain(pageUrl)
  const byPrefix = new Map<string, Set<string>>()
  $('a[href]').each((_, el) => {
    const url = absoluteUrl($(el).attr('href') ?? '', pageUrl)
    if (!url || rootDomain(url) !== pageDomain) return
    const { pathname } = new URL(url)
    // `new URL` percent-encodes non-ASCII paths, so the path words of other scripts are matched on the decoded path.
    if (NOT_JOB_PATH.test(pathname) || !(JOB_PATH.test(pathname) || JOB_PATH_INTL.test(decoded(pathname)))) return
    const prefix = jobPathPrefix(url)
    const last = pathname.split('/').filter(Boolean).pop() ?? ''
    if (!prefix || !postingLike(last)) return
    byPrefix.set(prefix, (byPrefix.get(prefix) ?? new Set()).add(normalizeUrl(url)))
  })
  return new Set([...byPrefix].filter(([, urls]) => urls.size >= MIN_LIST_LINKS).map(([prefix]) => prefix))
}

/** The first piece of text in a row that is more than a button label: the title, when the row is `<a>title<span>team</span>…Apply</a>`. */
function firstTextSegment($: cheerio.CheerioAPI, el: Parameters<typeof $>[0]): string | null {
  for (const node of $(el).find('*').addBack().contents().toArray()) {
    if (node.type !== 'text') continue
    const text = cleanText((node as unknown as { data: string }).data, 300)
    if (text && !GENERIC_TEXT.test(text)) return text
  }
  return null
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

  const hostedHosts = prefix ? new Set<string>() : hostedJobHosts($, pageUrl)
  const listPrefixes = prefix ? new Set<string>() : jobListPrefixes($, pageUrl)

  $('a[href]').each((_, el) => {
    const href = $(el).attr('href')
    if (!href) return
    const url = absoluteUrl(href, pageUrl)
    if (!url) return
    const linkDomain = rootDomain(url)
    const hosted = linkDomain !== pageDomain
    if (hosted && !hostedHosts.has(new URL(url).host)) return
    const path = new URL(url).pathname
    const inList = !hosted && !prefix && !NOT_JOB_PATH.test(path) && listPrefixes.has(jobPathPrefix(url) ?? '') && postingLike(path.split('/').filter(Boolean).pop() ?? '')
    if (inList) {
      // A member of a job list: the path says so, whatever the title is written in.
    } else if (hosted) {
      if (NOT_JOB_PATH.test(path) || !(JOB_PATH.test(path) || ID_SEGMENT.test(path))) return
    } else if (prefix) {
      if (!path.startsWith(`${prefix}/`) || path.length <= prefix.length + 1) return
      if (slugPattern && !slugPattern.test(path.split('/').filter(Boolean).pop() ?? '')) return
    } else if (!JOB_PATH.test(path) || NOT_JOB_PATH.test(path)) return

    const $el = $(el)
    const heading = $el.find('h1, h2, h3, h4, h5, [class*="title" i]').first().text()
    const title = cleanText(heading || $el.attr('aria-label') || (hosted ? firstTextSegment($, el) : $el.text()), 300)
    // Links the page lists as one cluster already read as a list of postings, so any real title will do.
    const plausible = (t: string) => t.length >= 4 && t.split(/\s+/).length <= 18 && !GENERIC_TEXT.test(t)
    if (!title || (prefix || hosted || inList ? !plausible(title) : !looksLikeJobTitle(title))) return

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
