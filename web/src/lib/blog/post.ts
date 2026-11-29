import {
  countWords,
  extractFaq,
  parseBlocks,
  parseFrontmatter,
  tableOfContents,
  type Block,
  type FaqItem,
  type TocItem,
} from './markdown'

export interface Post {
  slug: string
  /** H1 shown on the page. */
  title: string
  /** <title> text, without the site suffix. Falls back to `title`. */
  seoTitle: string
  description: string
  /** One-to-two sentence direct answer, shown at the top and used for AI answer engines. */
  tldr: string
  category: string
  tags: string[]
  /** Primary keyword first. */
  keywords: string[]
  /** ISO date (YYYY-MM-DD). */
  date: string
  updated: string
  ctaHeading: string
  ctaText: string
  related: string[]
  /** Tie-breaker for posts with the same date; lower comes first. */
  order: number
  /** Pinned to the top of the blog index. */
  featured: boolean
  blocks: Block[]
  toc: TocItem[]
  faq: FaqItem[]
  wordCount: number
  readingMinutes: number
}

const REQUIRED = ['title', 'description', 'tldr', 'category', 'date'] as const

const list = (value: string | undefined) =>
  (value ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)

export function parsePost(slug: string, source: string): Post {
  const { data, body } = parseFrontmatter(source)
  for (const key of REQUIRED) {
    if (!data[key]) throw new Error(`Blog post "${slug}" is missing frontmatter "${key}"`)
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(data.date)) {
    throw new Error(`Blog post "${slug}" has an invalid date "${data.date}" (use YYYY-MM-DD)`)
  }

  const blocks = parseBlocks(body)
  const wordCount = countWords(blocks)

  return {
    slug,
    title: data.title,
    seoTitle: data.seoTitle || data.title,
    description: data.description,
    tldr: data.tldr,
    category: data.category,
    tags: list(data.tags),
    keywords: list(data.keywords),
    date: data.date,
    updated: data.updated || data.date,
    ctaHeading: data.ctaHeading || 'Stop guessing which jobs to apply to',
    ctaText:
      data.ctaText ||
      'Upload your resume and Hunt matches you to jobs you actually fit, straight from company career pages, many of them not on LinkedIn.',
    related: list(data.related),
    featured: data.featured === 'true',
    order: Number.isFinite(Number(data.order)) && data.order ? Number(data.order) : 999,
    blocks,
    toc: tableOfContents(blocks),
    faq: extractFaq(blocks),
    wordCount,
    readingMinutes: Math.max(1, Math.round(wordCount / 220)),
  }
}
