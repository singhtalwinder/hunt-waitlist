import { POST_URL, ctaFor, postLength } from '@/lib/social/job-tweet'
import { int } from './format'
import type { InsightKind } from './periods'
import type { ReportPayload } from './report-types'
import type { Finding } from './types'

export const LONG_POST_LIMIT = 4000
export const POST_LIMIT = 280

const KIND_TITLE: Record<InsightKind, string> = {
  daily: 'Hiring today',
  weekly: 'Hunt Hiring Pulse',
  monthly: 'Hunt monthly hiring report',
  quarterly: 'Hunt quarterly hiring report',
  yearly: 'The year in hiring on Hunt',
}

/** "Hunt Hiring Pulse (US)". */
export const kindTitle = (kind: InsightKind, country: string | null = null): string => `${KIND_TITLE[kind]}${country ? ` (${country})` : ''}`

/** The short name on a card's pill. */
export const KIND_KICKER: Record<InsightKind, string> = {
  daily: 'Daily',
  weekly: 'Hiring Pulse',
  monthly: 'Monthly report',
  quarterly: 'Quarterly report',
  yearly: 'Year in hiring',
}

/** Sentences of `text`, kept whole while they fit within `max` as X counts length. */
export function fitPost(text: string, max: number): string {
  if (postLength(text) <= max) return text
  const sentences = text.match(/[^.!?]+[.!?]+(\s|$)|[^.!?]+$/g) ?? [text]
  let out = ''
  for (const s of sentences) {
    const next = `${out}${s}`.trim()
    if (postLength(next) > max) break
    out = next + ' '
  }
  out = out.trim()
  if (out) return out
  // A single sentence longer than the limit: cut at a word boundary.
  let cut = text.slice(0, max - 1)
  while (postLength(cut) > max - 1) cut = cut.slice(0, -1)
  return `${cut.replace(/\s+\S*$/, '').trimEnd()}…`
}

interface ComposeInput {
  kind: InsightKind
  label: string
  findings: Finding[]
  roles: number
  employers: number
  /** Public URL of the full report; null for daily posts, which have no page. */
  url: string | null
  /** Rotates the closing line so it is not identical every time. */
  seed: number
  country?: string | null
}

/**
 * Copy-ready X text: one long post (the user has Premium, as with the hourly drafts) and a thread for anyone
 * who wants short posts. Every figure comes from a finding's headline, so nothing is typed in by hand.
 */
export function composeX(i: ComposeInput): ReportPayload['x'] {
  const source = `Source: Hunt, ${int(i.roles)} ${i.country ? `${i.country} ` : ''}roles at ${int(i.employers)} employers.`
  const title = kindTitle(i.kind, i.country)
  const cta = ctaFor(i.seed)
  const link = i.url ? `\n\nFull report and method: ${i.url}` : ''

  let post: string
  if (i.kind === 'daily') {
    const lead = i.findings[0]
    const more = i.findings.slice(1, 3).map((f) => f.headline)
    post = [lead?.headline, ...more].filter(Boolean).join('\n\n') + `\n\n${source}\n\n${cta}`
  } else {
    const bullets = i.findings.map((f) => `• ${f.headline}`).join('\n\n')
    post = `${title}: ${i.label}\n\n${bullets}\n\n${source}${link}\n\n${cta}`
  }
  // A long post that is somehow too long drops findings from the end rather than being cut mid-sentence.
  let keep = i.findings.length
  while (postLength(post) > LONG_POST_LIMIT && keep > 1 && i.kind !== 'daily') {
    keep -= 1
    const bullets = i.findings.slice(0, keep).map((f) => `• ${f.headline}`).join('\n\n')
    post = `${title}: ${i.label}\n\n${bullets}\n\n${source}${link}\n\n${cta}`
  }

  const thread: string[] = []
  const open =
    i.kind === 'daily'
      ? `Hiring${i.country ? ` (${i.country})` : ''} ${i.label}: ${int(i.roles)} new roles across ${int(i.employers)} employers. What stood out 🧵`
      : `${title}, ${i.label}: ${int(i.roles)} new roles across ${int(i.employers)} employers. What stood out 🧵`
  thread.push(fitPost(open, POST_LIMIT))
  i.findings.forEach((f, n) => {
    const head = `${n + 1}/ ${f.headline}`
    const withWhy = f.implication ? `${head}\n\nWhat it suggests: ${f.implication}` : head
    // Keep the implication only when the whole post fits; never cut a headline to make room for it.
    thread.push(postLength(withWhy) <= POST_LIMIT ? withWhy : fitPost(head, POST_LIMIT))
  })
  thread.push(
    fitPost(i.url ? `Every figure, the method and the data: ${i.url}\n\n${source}` : `${source}\n\n${cta}`, POST_LIMIT),
  )
  return { post, thread, longPost: post }
}

/** The stable public URL of a report page; drafts link here before it is published. */
export function reportUrl(siteUrl: string, kind: InsightKind, key: string): string {
  return `${siteUrl.replace(/\/$/, '')}/insights/${kind}/${key}?utm_source=insights&utm_medium=social`
}

export { POST_URL }
