import { button, emailLayout, escapeHtml } from '@/lib/email/layout'

/**
 * Posts are X Premium long posts: no 280-character cap, so ten roles with salaries fit. We still cap the length well
 * below Premium's 25,000 so the compose link and the email stay reasonable, and show the count so you can see it.
 */
export const POST_LIMIT = 4000
export const MAX_POST_ROLES = 10
/** Below this many roles a segment is not worth a post and is left out. */
export const MIN_POST_ROLES = 5

export const POST_URL = 'hunt.careers'

export interface PostRole {
  title: string
  company: string
  /** "Remote", a city or a country; empty when unknown. */
  where: string
  /** A formatted range such as "$120k–$150k", only when the job lists one. */
  salary: string | null
}

export type SegmentKind = 'all' | 'country' | 'state' | 'industry'

export interface Segment {
  kind: SegmentKind
  /** "United States", "California", "Financial Services"; empty for the overall draft. */
  label: string
  roles: PostRole[]
  /** New roles in this segment in the hour. */
  count: number
  /** True when the hour had more roles than we scanned, so `count` is a lower bound. */
  approximate: boolean
}

export interface PostDraft {
  kind: SegmentKind
  label: string
  text: string
}

/** Rotated across drafts and hours so the closing line is not identical every time. */
const CTAS = [
  'Get matched to the ones that fit you',
  'Find your best matches',
  "Hunt matches you to the roles you'd actually get interviewed for",
]

export function ctaFor(index: number): string {
  return `${CTAS[((index % CTAS.length) + CTAS.length) % CTAS.length]} 👉 ${POST_URL}`
}

/**
 * Length as X counts it: any link is 23 characters, and anything outside the basic Latin/punctuation ranges (emoji,
 * CJK) counts double. Counting by code unit would under-report an emoji-heavy post.
 */
export function postLength(text: string): number {
  let n = 0
  for (const ch of text.replace(/hunt\.careers/gi, 'x'.repeat(23))) {
    const c = ch.codePointAt(0) ?? 0
    const light = c <= 4351 || (c >= 8192 && c <= 8205) || (c >= 8208 && c <= 8223) || (c >= 8242 && c <= 8247)
    n += light ? 1 : 2
  }
  return n
}

function clean(s: string): string {
  return s.replace(/\s+/g, ' ').trim()
}

function clip(s: string, max: number): string {
  const t = clean(s)
  return t.length <= max ? t : `${t.slice(0, max - 1).trimEnd()}…`
}

export function roleLine(r: PostRole): string {
  const where = clip(r.where, 28)
  return `• ${clip(r.title, 80)}, ${clip(r.company, 40)}${where ? ` (${where})` : ''}${r.salary ? ` · ${r.salary}` : ''}`
}

const NEEDS_THE = new Set([
  'United States', 'United Kingdom', 'Netherlands', 'Philippines', 'United Arab Emirates', 'Bahamas', 'Gambia', 'Maldives',
  'Seychelles', 'Marshall Islands', 'Dominican Republic', 'Czech Republic', 'Central African Republic', 'Comoros',
])

/** "in the United States", "in Germany". */
export function inPlace(name: string): string {
  return NEEDS_THE.has(name) ? `the ${name}` : name
}

/** The opening line: a siren, the count, Hunt, and the last hour, with the segment named when there is one. */
export function headline(seg: Pick<Segment, 'kind' | 'label' | 'approximate'>, count: number): string {
  const n = `${count.toLocaleString('en-US')}${seg.approximate ? '+' : ''}`
  switch (seg.kind) {
    case 'all':
      return `🚨 ${n} new roles listed on Hunt in the last hour 👇`
    case 'industry':
      return `🚨 ${n} new ${seg.label} roles listed on Hunt in the last hour 👇`
    default:
      return `🚨 ${n} new roles in ${seg.kind === 'country' ? inPlace(seg.label) : seg.label} listed on Hunt in the last hour 👇`
  }
}

/**
 * The post for one segment: headline, up to ten roles (salary on any that list one), and the hunt.careers call to
 * action. Returns null when there are fewer than `MIN_POST_ROLES` usable roles.
 */
export function composePost(seg: Segment, ctaIndex: number): string | null {
  const roles = seg.roles.filter((r) => clean(r.title) && clean(r.company)).slice(0, MAX_POST_ROLES)
  if (roles.length < MIN_POST_ROLES) return null
  for (let n = roles.length; n >= MIN_POST_ROLES; n--) {
    // Never claim fewer new roles than the roles we list.
    const head = headline(seg, Math.max(seg.count, n))
    const text = `${head}\n\n${roles.slice(0, n).map(roleLine).join('\n')}\n\n${ctaFor(ctaIndex)}`
    if (postLength(text) <= POST_LIMIT) return text
  }
  return null
}

/** One draft per segment that has enough roles, in the order given. Closing lines rotate with the hour and position. */
export function composeDrafts(segments: Segment[], slotMs: number): PostDraft[] {
  const hour = Math.floor(slotMs / 3600_000)
  const drafts: PostDraft[] = []
  for (const seg of segments) {
    const text = composePost(seg, hour + drafts.length)
    if (text) drafts.push({ kind: seg.kind, label: seg.label, text })
  }
  return drafts
}

export function composeUrl(text: string): string {
  return `https://x.com/intent/post?text=${encodeURIComponent(text)}`
}

const KIND_LABEL: Record<SegmentKind, string> = { all: 'Everything', country: 'Country', state: 'US state', industry: 'Industry' }

export function draftTitle(d: Pick<PostDraft, 'kind' | 'label'>): string {
  return d.kind === 'all' ? KIND_LABEL.all : `${KIND_LABEL[d.kind]}: ${d.label}`
}

/** The email that carries the drafts: copy-ready text for each, plus a one-click "open in X" compose button. */
export function jobTweetEmail(drafts: PostDraft[], meta: { slotLabel: string; totalNew: number }) {
  const subject = `${drafts.length} post drafts ready: ${meta.totalNew.toLocaleString('en-US')} new roles (${meta.slotLabel})`
  const cards = drafts
    .map((d, i) => {
      return `<div style="margin-bottom:28px;">
<p style="margin:0 0 8px;font-size:13px;color:#78716c;"><strong style="color:#111;">Option ${i + 1} · ${escapeHtml(draftTitle(d))}</strong> · ${postLength(d.text)} characters</p>
<div style="white-space:pre-wrap;background:#f6f6f4;border:1px solid #e7e5e4;border-radius:10px;padding:16px;font-size:15px;line-height:1.5;margin-bottom:12px;">${escapeHtml(d.text)}</div>
${button(composeUrl(d.text), `Post option ${i + 1} on X`)}
</div>`
    })
    .join('')
  const html = emailLayout({
    preheader: drafts[0].text.split('\n')[0],
    body: `<h2 style="margin:0 0 4px;font-size:18px;">Your hourly post drafts</h2>
<p style="margin:0 0 20px;font-size:13px;color:#78716c;">${escapeHtml(meta.slotLabel)} · ${meta.totalNew.toLocaleString('en-US')} new roles found. Pick the one you like; these are long posts, so they need X Premium.</p>
${cards}`,
    footer: 'Sent every hour there are enough new roles. Copy the text above if a button does not open your account.',
  })
  const text = drafts
    .map((d, i) => `--- Option ${i + 1}: ${draftTitle(d)} (${postLength(d.text)} characters) ---\n${d.text}\nPost it: ${composeUrl(d.text)}`)
    .join('\n\n')
  return { subject, html, text }
}
