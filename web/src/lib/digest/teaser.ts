import { brandEmailLayout, escapeHtml, FONT_HEADING, gray, pillButton, washCid } from '@/lib/email/layout'
import { familyFromProfile, profileFromTitle } from '@/lib/engine/title-profile'
import { siteUrl } from '@/lib/env'

/**
 * The new-matches email: a teaser. It tells someone how many roles fit and gives clues to the best three (level, field,
 * industry, place, pay, and one or two reasons they fit) but never the company or the title, so they open Hunt to see
 * who it is. Each card's logo is a blurred colour wash, inlined as `cid:wash-<company id>` so mail clients don't have to
 * fetch a hosted image (Apple Mail shows a question mark for those).
 */
export interface TeaserItem {
  companyId: string
  company: string
  /** Only used to keep the company out of the copy; never shown. */
  domain: string | null
  /** For the blurred colour-wash attachment. Never shown as the real logo. */
  logoUrl?: string | null
  website?: string | null
  title: string
  score: number
  verdict: string
  seniority: string | null
  family: string | null
  industry: string | null
  workplace: string | null
  city: string | null
  salary: { min: number | null; max: number | null; currency: string | null }
  why: string
  strengths: string[]
  likelihood: string | null
  /** When the employer posted it, else when we first saw it. */
  since: Date
  sinceIsPosted: boolean
}

const MAX_CARDS = 3
const RECENT_DAYS = 14

const INDUSTRY: Record<string, string> = {
  software_internet: 'Software & internet',
  retail_ecommerce: 'Retail & e-commerce',
  manufacturing_industrial: 'Manufacturing',
  transportation_logistics: 'Transport & logistics',
}
const FAMILY: Record<string, string> = {
  ml_ai: 'AI',
  social_services: 'social services',
  retail_hospitality: 'retail and hospitality',
  skilled_trades: 'skilled trades',
}
const LIKELIHOOD: Record<string, string> = { high: 'Good chance of an interview', medium: 'Fair chance of an interview', low: 'Long shot' }
const SYMBOL: Record<string, string> = { USD: '$', GBP: '£', EUR: '€' }
// Words that say nothing about which company it is, so they don't count as naming it.
const GENERIC = new Set(['technologies', 'technology', 'labs', 'group', 'holdings', 'inc', 'corp', 'company', 'systems', 'global', 'solutions', 'software', 'health', 'the', 'and'])

const words = (v: string) => v.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase())
export const industryLabel = (v: string) => INDUSTRY[v] ?? words(v)
const familyLabel = (v: string) => FAMILY[v] ?? words(v).toLowerCase()
const tokens = (t: string) => t.toLowerCase().match(/[a-z0-9]+/g) ?? []
const k = (n: number) => `${Math.round(n / 1000)}k`

export function payLabel(s: TeaserItem['salary']): string | null {
  const { min, max, currency } = s
  if (!min && !max) return null
  const sym = SYMBOL[currency ?? ''] ?? `${currency ?? ''} `
  return min && max && min !== max ? `${sym}${k(min)} to ${sym}${k(max)}` : `${sym}${k((max ?? min)!)}`
}

export function ago(d: Date, now = new Date()): string {
  const h = Math.max(0, (now.getTime() - d.getTime()) / 36e5)
  if (h < 1) return 'under an hour ago'
  if (h < 24) return `${Math.round(h)} hour${Math.round(h) === 1 ? '' : 's'} ago`
  const days = Math.floor(h / 24)
  return days === 1 ? 'yesterday' : `${days} days ago`
}

/**
 * True when the text would give the role away: it names the company (by name or by its website's name) or repeats the
 * job title. This is a name match and nothing more, so it can't catch a nickname or a description of what the company
 * does; the match explanations' "stretches" describe the role and are never used for that reason.
 */
export function leaks(text: string, item: Pick<TeaserItem, 'company' | 'domain' | 'title'>): boolean {
  const t = ` ${tokens(text).join(' ')} `
  const names = [...tokens(item.company), ...tokens((item.domain ?? '').replace(/^www\./, '').split('.')[0] ?? '')].filter((w) => w.length >= 3 && !GENERIC.has(w))
  if (names.some((w) => t.includes(` ${w} `))) return true
  const title = tokens(item.title).join(' ')
  return title.length > 12 && t.includes(` ${title} `)
}

const overlap = (a: string, b: string) => {
  const x = new Set(tokens(a))
  const y = new Set(tokens(b))
  return [...x].filter((w) => y.has(w) && w.length > 3).length / Math.max(1, Math.min(x.size, y.size))
}

/**
 * One or two reasons this role fits the person, in the match explanation's own words, minus anything that names the
 * company or title. Strengths come first (they are concrete); the model's one-line summary is the fallback. Reasons
 * close to ones already used on another card are skipped, since most mention the same past employers.
 */
export function reasonsFor(item: TeaserItem, used: string[] = []): string[] {
  const pool = [...item.strengths, item.why].map((t) => t.trim().replace(/[.\s]+$/, '')).filter((t) => t && !leaks(t, item))
  const fresh = pool.filter((t) => used.every((u) => overlap(t, u) < 0.5))
  const out: string[] = []
  for (const t of (fresh.length ? fresh : pool).slice(0, 2)) if (out.every((o) => overlap(t, o) < 0.5)) out.push(t)
  return out
}

/** Whole text when it fits, else cut at a word with an ellipsis; a full stop only when it ends a sentence. */
const finish = (t: string, n = 170) => (t.length <= n ? `${t}.` : `${t.slice(0, t.lastIndexOf(' ', n)).replace(/[,;:\s]+$/, '')}…`)
const an = (w: string) => (/^[aeiou]/i.test(w) ? 'An' : 'A')

/** What the card says in place of the title and company, and the clues beneath. */
export function clueFor(item: TeaserItem) {
  // Prefer what enrichment stored; if that never ran, read the title the same way matching does.
  const fromTitle = profileFromTitle(item.title)
  const seniority = item.seniority ?? fromTitle.seniority
  const storedFamily = item.family && !['other', 'unknown'].includes(item.family) ? item.family : null
  const family = storedFamily ?? familyFromProfile(fromTitle)
  const familyWords = family ? familyLabel(family) : null
  const role = `${seniority ? `${words(seniority)}-level ` : ''}${familyWords ? `${familyWords} role` : 'role'}`
  const title = seniority ? role : `${an(role)} ${role}`
  const industry = item.industry ? industryLabel(item.industry) : null
  const company = industry ? `${an(industry)} ${industry.toLowerCase()} company` : 'A company you may know'
  const place = item.workplace === 'remote' ? 'Remote' : item.city
  const mode = item.workplace && item.workplace !== 'unknown' && item.workplace !== 'remote' ? words(item.workplace) : null
  return { title, company, details: [place, mode, payLabel(item.salary)].filter((d): d is string => !!d) }
}

/**
 * The cards to show, best first, with no two that read the same. The company and title are hidden, so two roles at one
 * employer (or one role in two cities) would otherwise come out as the same card twice. Different companies are
 * preferred; a second role at the same company only fills a gap if it reads differently.
 */
export function pickCards(items: TeaserItem[], n = MAX_CARDS): TeaserItem[] {
  const keyOf = (i: TeaserItem) => {
    const c = clueFor(i)
    return [c.title, c.company, ...c.details].join('|').toLowerCase()
  }
  const chosen = new Set<TeaserItem>()
  const seen = new Set<string>()
  const companies = new Set<string>()
  for (const sameCompanyOk of [false, true]) {
    for (const item of items) {
      if (chosen.size >= n) break
      const key = keyOf(item)
      if (chosen.has(item) || seen.has(key) || (!sameCompanyOk && companies.has(item.companyId))) continue
      chosen.add(item)
      seen.add(key)
      companies.add(item.companyId)
    }
  }
  return items.filter((i) => chosen.has(i))
}

export function renderMatchTeaser(input: {
  name: string | null
  /** Best first. */
  items: TeaserItem[]
  /** All roles that fit, which can be more than `items`. */
  total: number
  strong: number
  footer: string
  /** Included in the plain-text part so people without HTML still get a working link. */
  unsubscribe?: string
  now?: Date
}) {
  const now = input.now ?? new Date()
  const first = input.name?.split(' ')[0] ?? null
  const top = input.items.slice(0, MAX_CARDS)
  const more = input.total - top.length
  const appUrl = `${siteUrl()}/app/matches`
  const best = top.reduce<TeaserItem | null>((b, i) => ((i.salary.max ?? i.salary.min ?? 0) > (b?.salary.max ?? b?.salary.min ?? 0) ? i : b), null)
  const topPay = best ? payLabel(best.salary)?.split(' to ').pop() : null
  const subject = top[0]
    ? topPay
      ? `A ${top[0].score} match, plus ${Math.max(0, input.total - 1)} more. One pays up to ${topPay}`
      : `${input.total} new ${input.total === 1 ? 'match' : 'matches'}. Can you guess who's hiring?`
    : 'New matches are waiting'

  const used: string[] = []
  const cards = top.map((item) => {
    const reasons = reasonsFor(item, used)
    used.push(...reasons)
    const clue = clueFor(item)
    const strong = item.verdict === 'strong'
    const recent = (now.getTime() - item.since.getTime()) / 864e5 <= RECENT_DAYS
    const foot = [recent ? `${item.sinceIsPosted ? 'Posted' : 'Found'} ${ago(item.since, now)}` : null, item.likelihood ? LIKELIHOOD[item.likelihood] : null].filter(Boolean).join(' · ')
    return `<div style="background:#fff;border:1px solid ${gray[200]};border-radius:16px;padding:20px;margin-bottom:12px">
  <table role="presentation" width="100%" style="border-collapse:collapse"><tr>
    <td width="58" valign="top"><img src="cid:${washCid(item.companyId)}" width="44" height="44" alt="" style="display:block;width:44px;height:44px;border-radius:12px;border:1px solid ${gray[200]};background:${gray[50]}"></td>
    <td valign="top">
      <span style="display:inline-block;border-radius:999px;padding:3px 10px;font-size:12px;font-weight:600;background:${strong ? '#f0fdf4' : '#fffbeb'};color:${strong ? '#15803d' : '#b45309'}">${strong ? 'Strong fit' : 'Stretch'} &middot; ${item.score}</span>
      <div style="margin-top:8px;font-family:${FONT_HEADING};font-size:18px;font-weight:700;line-height:1.3;color:${gray[900]}">${escapeHtml(clue.title)}</div>
      <div style="margin-top:2px;font-size:14px;line-height:1.5;color:${gray[600]}">${escapeHtml(clue.company)}${clue.details.map((d) => `<span style="color:${gray[400]}"> &middot; ${escapeHtml(d)}</span>`).join('')}</div>
    </td>
  </tr></table>${
    reasons.length
      ? `
  <div style="margin-top:14px;font-size:14px;line-height:1.55;color:${gray[700]}">${reasons
          .map((r, n) => `<table role="presentation" style="border-collapse:collapse;margin-top:${n ? 8 : 0}px"><tr><td valign="top" style="padding:1px 8px 0 0;color:#16a34a;font-weight:700">&#10003;</td><td>${escapeHtml(finish(r))}</td></tr></table>`)
          .join('')}</div>`
      : ''
  }
  <div style="margin-top:16px;padding-top:14px;border-top:1px solid ${gray[100]};font-size:13px;color:${gray[500]}">
    <a href="${appUrl}" style="color:#FF4500;font-weight:600;text-decoration:none;float:right">See who &rarr;</a>${escapeHtml(foot || 'The company and role are in Hunt')}
  </div>
</div>`
  })

  const strongLine = `${input.strong} ${input.strong === 1 ? 'is a strong fit' : 'are strong fits'}`
  const body = `<h1 style="margin:0;font-family:${FONT_HEADING};font-size:28px;line-height:1.2;font-weight:800;letter-spacing:-.02em;color:${gray[900]}">${input.total} new ${input.total === 1 ? 'role fits' : 'roles fit'} you.</h1>
<p style="margin:10px 0 22px;font-size:16px;line-height:1.55;color:${gray[600]}">${input.strong ? `${strongLine}. ` : ''}Here's a first look at your top ${top.length === 1 ? 'match' : top.length === 2 ? 'two' : 'three'}, minus the names${first ? `, ${escapeHtml(first)}` : ''}.</p>
${cards.join('')}${
    more > 0
      ? `
<div style="text-align:center;margin:18px 0 26px"><span style="display:inline-block;background:${gray[100]};color:${gray[600]};border-radius:999px;padding:8px 16px;font-size:13px;font-weight:500">${more} more ${more === 1 ? 'role is' : 'roles are'} waiting for you</span></div>`
      : '<div style="height:14px"></div>'
  }
<div style="text-align:center">${pillButton(appUrl, "See who's hiring")}</div>`

  const text = [
    first ? `Hi ${first},` : 'Hi,',
    '',
    `${input.total} new ${input.total === 1 ? 'role fits' : 'roles fit'} you${input.strong ? ` (${input.strong} strong)` : ''}. A first look at your top ${top.length}, minus the names:`,
    '',
    ...top.map((i) => {
      const c = clueFor(i)
      return `${i.verdict === 'strong' ? 'Strong fit' : 'Stretch'} · ${i.score}: ${c.title}. ${[c.company, ...c.details].join(' · ')}`
    }),
    more > 0 ? `\n+ ${more} more waiting.` : '',
    '',
    `See who's hiring: ${appUrl}`,
    ...(input.unsubscribe ? ['', `Unsubscribe: ${input.unsubscribe}`] : []),
  ].join('\n')

  return {
    subject,
    text,
    html: brandEmailLayout({ preheader: 'Level, industry, place and pay. Guess who it is.', body, footer: input.footer }),
  }
}
