/**
 * Renders draft designs for the "new matches" email from a real candidate's real matches, to HTML files you can open.
 *   npm run email:designs -- [candidate-id] [out-dir] [--send]
 * Defaults to the first onboarded candidate and /tmp/hunt-email-previews. With --send, emails the designs (all, or --only=5,6,7) to that
 * candidate's own account address as test drafts; otherwise nothing is sent.
 *
 * Logos and the blurred locked rows are embedded in each email (cid: images), so the saved HTML previews swap them for
 * data: URIs to display in a browser.
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { asAttachment, blurredHtml, blurredListingPng, blurredLogoPng, brandMarkPng, logoHtml, logoPng, type InlineImage } from '../src/lib/email/images'
import { brandEmailLayout, button, candidateFooter, emailLayout, escapeHtml, FONT_HEADING, gray, pillButton } from '../src/lib/email/layout'
import { sendEmail } from '../src/lib/email/send'
import { siteUrl } from '../src/lib/env'
import { createServiceClient } from '../src/lib/supabase/service'

interface Item {
  title: string
  company: string
  logoUrl: string | null
  location: string | null
  verdict: 'strong' | 'stretch'
  score: number
  why: string
  strengths: string[]
  likelihood: string | null
  url: string
  /** When the employer posted it, else when we first saw it. */
  since: Date
  sinceIsPosted: boolean
  /** Facts that hint at a role without naming the company or title. */
  seniority: string | null
  family: string | null
  industry: string | null
  workplace: string
  city: string | null
  salary: { min: number | null; max: number | null; currency: string | null }
}

/** The shape of the match query below. Typed here, not taken from the generated DB types, so it doesn't depend on them being current. */
interface MatchRow {
  verdict: string
  score: number
  explanation: { why?: string; strengths?: string[]; interviewLikelihood?: string } | null
  jobs: {
    title: string
    url: string
    apply_url: string | null
    location_raw: string | null
    posted_at: string | null
    first_seen_at: string
    seniority: string | null
    role_family: string | null
    workplace: string
    salary_min: number | null
    salary_max: number | null
    salary_currency: string | null
    companies: { name: string; logo_url: string | null; industry: string | null } | null
  }
}

/** Collects the inline images one email uses. */
class Images {
  readonly list = new Map<string, InlineImage>()
  constructor(private logos: Map<string, Buffer | null>) {}
  logo(i: Item, size = 40): string {
    const png = this.logos.get(i.company)
    if (!png) return logoHtml(null, i.company, size)
    const cid = `logo-${i.company.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`
    this.list.set(cid, { cid, filename: `${cid}.png`, content: png, contentType: 'image/png' })
    return logoHtml(cid, i.company, size)
  }
  /** The Hunt wordmark for the header, as an inline image. */
  async brand(): Promise<string> {
    const content = await brandMarkPng()
    this.list.set('hunt-mark', { cid: 'hunt-mark', filename: 'hunt.png', content, contentType: 'image/png' })
    return 'hunt-mark'
  }
  /** A company logo blurred to a colour wash, as a rounded tile. */
  async blurredLogo(i: Item, n: number): Promise<string> {
    const cid = `wash-${n}`
    const content = await blurredLogoPng(this.logos.get(i.company) ?? null)
    this.list.set(cid, { cid, filename: `${cid}.png`, content, contentType: 'image/png' })
    return `<img src="cid:${cid}" width="44" height="44" alt="" style="display:block;width:44px;height:44px;border-radius:12px;border:1px solid ${gray[200]};background:${gray[50]}">`
  }
  async blurred(i: Item, n: number): Promise<string> {
    const cid = `locked-${n}`
    const content = await blurredListingPng({ logoPng: this.logos.get(i.company) ?? null, title: i.title, company: i.company, location: i.location })
    this.list.set(cid, { cid, filename: `${cid}.png`, content, contentType: 'image/png' })
    return blurredHtml(cid)
  }
}

const FREE_LIMIT = 3
const ONLY = process.argv.find((a) => a.startsWith('--only='))?.slice(7).split(',') ?? null
const args = process.argv.slice(2).filter((a) => a !== '--send' && !a.startsWith('--only='))
const SEND = process.argv.includes('--send')
const OUT = args[1] ?? '/tmp/hunt-email-previews'

const BRAND = '#FF4500'
const green = { fg: '#15803d', bg: '#f0fdf4' }
const amber = { fg: '#b45309', bg: '#fffbeb' }
const tone = (v: Item['verdict']) => (v === 'strong' ? green : amber)

function ago(d: Date, now = new Date()): string {
  const h = Math.max(0, (now.getTime() - d.getTime()) / 36e5)
  if (h < 1) return 'under an hour ago'
  if (h < 24) return `${Math.round(h)} hour${Math.round(h) === 1 ? '' : 's'} ago`
  const days = Math.floor(h / 24)
  return days === 1 ? 'yesterday' : `${days} days ago`
}
const hoursOld = (d: Date) => (Date.now() - d.getTime()) / 36e5

const p = (s: string, extra = '') => `<p style="margin:0 0 14px;font-size:15px;line-height:1.6;${extra}">${s}</p>`
const pill = (v: Item['verdict'], score: number) =>
  `<span style="display:inline-block;font-size:12px;font-weight:700;color:${tone(v).fg};background:${tone(v).bg};border-radius:999px;padding:3px 10px;letter-spacing:.02em">${v === 'strong' ? 'Strong fit' : 'Stretch'} · ${score}</span>`
const footer = candidateFooter(`${siteUrl()}/api/unsubscribe`, 'You get this because you signed up to Hunt.')
const appUrl = `${siteUrl()}/app/matches`

function load(items: Item[]) {
  const strong = items.filter((i) => i.verdict === 'strong').length
  const companies = [...new Set(items.map((i) => i.company))]
  return { strong, companies }
}

/** A role: logo, fit pill (with age when asked), title, company and place, and why it fits. */
const card = (i: Item, img: Images, opts: { age?: boolean } = {}) => `<div style="padding:16px 0;border-top:1px solid #f0efed">
  <table role="presentation" width="100%" style="border-collapse:collapse"><tr>
    <td width="52" valign="top" style="padding-right:12px">${img.logo(i)}</td>
    <td valign="top">
      <div>${pill(i.verdict, i.score)}${opts.age ? ` <span style="font-size:12px;color:#78716c;margin-left:6px">${i.sinceIsPosted ? 'Posted' : 'Found'} ${ago(i.since)}</span>` : ''}</div>
      <a href="${escapeHtml(i.url)}" style="display:block;margin-top:8px;font-size:16px;font-weight:600;color:#111;text-decoration:none">${escapeHtml(i.title)}</a>
      <div style="font-size:13px;color:#78716c;margin-top:2px">${escapeHtml(i.company)}${i.location ? ` · ${escapeHtml(i.location)}` : ''}</div>
    </td>
  </tr></table>
  <p style="margin:10px 0 0;font-size:14px;line-height:1.55;color:#44403c">${escapeHtml(i.why)}</p>
</div>`

/** 1. Count only: no roles shown, one reason to open the app. */
async function teaser(name: string, items: Item[]) {
  const { strong, companies } = load(items)
  const top = [...items].sort((a, b) => b.score - a.score)[0]
  const subject = `You have ${items.length} new job ${items.length === 1 ? 'match' : 'matches'}`
  const body = `${p(`Hi ${escapeHtml(name)},`)}
<div style="text-align:center;padding:18px 0 22px">
  <div style="font-size:64px;line-height:1;font-weight:800;letter-spacing:-.04em;color:${BRAND}">${items.length}</div>
  <div style="margin-top:6px;font-size:17px;font-weight:600">new roles matched to you</div>
  <div style="margin-top:6px;font-size:14px;color:#78716c">${strong ? `${strong} strong ${strong === 1 ? 'fit' : 'fits'} · ` : ''}${companies.length} companies · best match ${top.score}/100</div>
</div>
${p("We read every role that opened since your last visit and kept the ones you'd realistically get. They're waiting in your matches.", 'color:#44403c')}
<div style="margin-top:20px;text-align:center">${button(appUrl, `See my ${items.length} matches`)}</div>`
  return { subject, html: emailLayout({ preheader: `${strong} strong fits, best match ${top.score}/100`, body, footer }) }
}

/** 2. Locked preview: the real listings, blurred. Score and fit label stay readable; logo, title and company don't. */
async function locked(name: string, items: Item[], img: Images) {
  const sorted = [...items].sort((a, b) => b.score - a.score)
  const shown = sorted.slice(0, 5)
  const { strong } = load(items)
  const rows = await Promise.all(
    shown.map(
      async (i, n) => `<div style="padding:14px 0;border-top:1px solid #f0efed">
  <table role="presentation" width="100%" style="border-collapse:collapse"><tr>
    <td width="56" valign="middle"><div style="width:44px;height:44px;border-radius:10px;background:${tone(i.verdict).bg};color:${tone(i.verdict).fg};font-size:18px;font-weight:800;text-align:center;line-height:44px">${i.score}</div></td>
    <td valign="middle">
      <div style="font-size:11px;font-weight:700;color:${tone(i.verdict).fg};text-transform:uppercase;letter-spacing:.05em;margin-bottom:6px">${i.verdict === 'strong' ? 'Strong fit' : 'Stretch'}</div>
      ${await img.blurred(i, n)}
    </td>
  </tr></table>
</div>`,
    ),
  )
  const more = items.length - shown.length
  const subject = `${items.length} new matches, ${strong} strong ${strong === 1 ? 'fit' : 'fits'}. Top score ${sorted[0].score}`
  const body = `${p(`Hi ${escapeHtml(name)},`)}
${p(`We found <strong>${items.length} roles</strong> that fit you. Here's a peek:`)}
${rows.join('')}
${more > 0 ? `<div style="padding:12px 0;border-top:1px solid #f0efed;font-size:13px;color:#78716c">+ ${more} more, scored ${Math.min(...items.map((i) => i.score))} to ${sorted[Math.min(5, sorted.length - 1)].score}</div>` : ''}
<div style="margin-top:14px;padding:16px;border-radius:12px;background:#fff7ed;font-size:14px;line-height:1.55;color:#9a3412">Free accounts see ${FREE_LIMIT} matches in full. Upgrade to unlock the company, role, location and why each one fits.</div>
<div style="margin-top:20px">${button(appUrl, 'Unlock my matches')}</div>`
  return { subject, html: emailLayout({ preheader: `Top score ${sorted[0].score}. Roles are in your account.`, body, footer }) }
}

/** 3. Full list: the roles themselves, best first, with the reason each one fits. */
async function list(name: string, items: Item[], img: Images) {
  const sorted = [...items].sort((a, b) => b.score - a.score)
  const shown = sorted.slice(0, 6)
  const subject = `${sorted[0].title} at ${sorted[0].company}, plus ${items.length - 1} more matches`
  const body = `${p(`Hi ${escapeHtml(name)},`, 'margin-bottom:6px')}
${p(`${items.length} new roles fit you since your last email, best first.`, 'margin-bottom:8px')}
${shown.map((i) => card(i, img)).join('')}
${items.length > shown.length ? `<p style="margin:14px 0 0;font-size:13px;color:#78716c">+ ${items.length - shown.length} more in your matches</p>` : ''}
<div style="margin-top:22px">${button(appUrl, 'See all matches')}</div>`
  return { subject, html: emailLayout({ preheader: shown.slice(0, 3).map((i) => `${i.title} at ${i.company}`).join(' · '), body, footer }) }
}

/**
 * 4. Fresh: roles grouped by how recently they were posted, with the age on each. The urgency is only ever as strong
 * as the data: if nothing is new, the email says how many are recent and leaves old postings out of the list.
 */
async function fresh(name: string, items: Item[], img: Images) {
  const byAge = [...items].sort((a, b) => b.since.getTime() - a.since.getTime())
  const day2 = byAge.filter((i) => hoursOld(i.since) <= 48)
  const week = byAge.filter((i) => hoursOld(i.since) > 48 && hoursOld(i.since) <= 24 * 7)
  const older = byAge.length - day2.length - week.length
  const recent = day2.length + week.length
  const subject = day2.length
    ? `${day2.length} of your matches ${day2.length === 1 ? 'was' : 'were'} posted in the last 48 hours`
    : recent
      ? `${recent} matches posted this week, newest ${ago(byAge[0].since)}`
      : `${items.length} new matches for you`
  const head = day2.length
    ? `<div style="margin:0 0 6px;padding:12px 14px;border-radius:10px;background:#fff7ed;font-size:14px;line-height:1.5;color:#9a3412"><strong>${day2.length} posted in the last 48 hours.</strong> The first applicants are usually the ones read most closely, so these are worth doing today.</div>`
    : recent
      ? p(`${recent} of your ${items.length} matches were posted in the last week.`, 'margin-bottom:6px')
      : p(`${items.length} roles fit you. None are brand new, but they're all still open.`, 'margin-bottom:6px')
  const section = (label: string, rows: Item[]) =>
    rows.length
      ? `<div style="margin:18px 0 0;font-size:11px;font-weight:700;color:#78716c;text-transform:uppercase;letter-spacing:.06em">${label}</div>${[...rows]
          .sort((a, b) => b.score - a.score)
          .slice(0, 4)
          .map((i) => card(i, img, { age: true }))
          .join('')}`
      : ''
  const body = `${p(`Hi ${escapeHtml(name)},`, 'margin-bottom:10px')}
${head}
${section('Posted in the last 48 hours', day2)}
${section('Posted this week', week)}
${older ? `<p style="margin:16px 0 0;font-size:13px;color:#78716c">+ ${older} older ${older === 1 ? 'role' : 'roles'} still open, in your matches</p>` : ''}
<div style="margin-top:22px">${button(appUrl, day2.length ? 'Apply to the new ones' : 'See my matches')}</div>`
  return { subject, html: emailLayout({ preheader: recent ? `Newest posted ${ago(byAge[0].since)}` : 'All still open', body, footer }) }
}

// ---- Suspense designs: tease the matches without naming a company or a role. ----

const INDUSTRY: Record<string, string> = {
  software_internet: 'Software & internet',
  retail_ecommerce: 'Retail & e-commerce',
  manufacturing_industrial: 'Manufacturing',
  transportation_logistics: 'Transport & logistics',
}
const words = (v: string) => v.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase())
const industryLabel = (v: string) => INDUSTRY[v] ?? words(v)
const SYMBOL: Record<string, string> = { USD: '$', GBP: '£', EUR: '€' }
const k = (n: number) => `${Math.round(n / 1000)}k`
function pay(i: Item): string | null {
  const { min, max, currency } = i.salary
  if (!max && !min) return null
  const sym = SYMBOL[currency ?? ''] ?? `${currency ?? ''} `
  return min && max && min !== max ? `${sym}${k(min)} to ${sym}${k(max)}` : `${sym}${k((max ?? min)!)}`
}
const maxPay = (items: Item[]) => items.reduce<Item | null>((best, i) => ((i.salary.max ?? i.salary.min ?? 0) > (best?.salary.max ?? best?.salary.min ?? 0) ? i : best), null)
const scoreChip = (i: Item, size = 52) => `<td style="padding:0 6px 8px 0"><div style="width:${size}px;height:${size}px;border-radius:12px;background:${tone(i.verdict).bg};color:${tone(i.verdict).fg};font-size:${Math.round(size * 0.4)}px;font-weight:800;text-align:center;line-height:${size}px">${i.score}</div></td>`

/** 5. Sealed: the count and the scores, nothing else. Everything real is behind one tap. */
async function sealed(name: string, items: Item[]) {
  const sorted = [...items].sort((a, b) => b.score - a.score)
  const { strong } = load(items)
  const chips = sorted.slice(0, 5)
  const rest = sorted.length - chips.length
  const posted = items.filter((i) => hoursOld(i.since) <= 24 * 7).length
  const subject = `${items.length} new matches are waiting. The best one scored ${sorted[0].score}`
  const body = `${p(`Hi ${escapeHtml(name)},`)}
<div style="text-align:center;padding:12px 0 6px">
  <div style="font-size:44px;line-height:1">&#9993;</div>
  <div style="margin-top:10px;font-size:22px;font-weight:800;letter-spacing:-.02em">${items.length} new matches, sealed.</div>
  <div style="margin-top:6px;font-size:14px;color:#78716c">${strong} strong ${strong === 1 ? 'fit' : 'fits'}${posted ? ` · ${posted} posted this week` : ''}</div>
</div>
<table role="presentation" align="center" style="margin:18px auto 4px;border-collapse:collapse"><tr>${chips.map((i) => scoreChip(i)).join('')}${rest > 0 ? `<td style="padding:0 0 8px 4px;font-size:14px;font-weight:600;color:#78716c;vertical-align:middle">+${rest}</td>` : ''}</tr></table>
<div style="text-align:center;font-size:13px;color:#78716c;margin-bottom:22px">Scores out of 100. The roles are inside.</div>
<div style="text-align:center">${button(appUrl, 'Open my matches')}</div>`
  return { subject, html: emailLayout({ preheader: `Best match: ${sorted[0].score}. See who's hiring.`, body, footer }) }
}

/** 6. Clues: the top three as mystery cards. Level, field, industry, place and pay hint at the role; no company, no title. */
async function clues(name: string, items: Item[]) {
  const sorted = [...items].sort((a, b) => b.score - a.score)
  const top = sorted.slice(0, 3)
  const { strong } = load(items)
  const best = maxPay(top)
  const subject = best && pay(best) ? `A ${top[0].score} match, plus ${items.length - 1} more. One pays up to ${pay(best)!.split(' to ').pop()}` : `${items.length} new matches. Can you guess who's hiring?`
  const chip = (t: string) => `<span style="display:inline-block;margin:0 6px 6px 0;padding:4px 10px;border-radius:999px;background:#f5f5f4;color:#44403c;font-size:12px;font-weight:600">${escapeHtml(t)}</span>`
  const card = (i: Item, n: number) => {
    const facts = [
      [i.seniority && words(i.seniority), i.family && words(i.family)].filter(Boolean).join(' · '),
      i.industry && industryLabel(i.industry),
      i.workplace === 'remote' ? 'Remote' : i.city,
      pay(i),
    ].filter((f): f is string => !!f)
    return `<div style="padding:16px 0;border-top:1px solid #f0efed">
  <table role="presentation" width="100%" style="border-collapse:collapse"><tr>
    <td width="68" valign="top"><div style="width:56px;height:56px;border-radius:14px;background:${tone(i.verdict).bg};color:${tone(i.verdict).fg};font-size:24px;font-weight:800;text-align:center;line-height:56px">${i.score}</div></td>
    <td valign="top">
      <div style="font-size:11px;font-weight:700;color:${tone(i.verdict).fg};text-transform:uppercase;letter-spacing:.05em">Mystery role ${n + 1} · ${i.verdict === 'strong' ? 'Strong fit' : 'Stretch'}</div>
      <div style="margin-top:8px">${facts.map(chip).join('')}</div>
      <div style="margin-top:2px;font-size:13px;color:#a8a29e">Company and title revealed in Hunt &#128274;</div>
    </td>
  </tr></table>
</div>`
  }
  const body = `${p(`Hi ${escapeHtml(name)},`, 'margin-bottom:6px')}
${p(`${items.length} new roles fit you (${strong} strong). Here are clues to your top three:`, 'margin-bottom:8px')}
${top.map(card).join('')}
<div style="padding:12px 0;border-top:1px solid #f0efed;font-size:13px;color:#78716c">+ ${items.length - top.length} more waiting</div>
<div style="margin-top:14px">${button(appUrl, 'Reveal my matches')}</div>`
  return { subject, html: emailLayout({ preheader: 'Level, industry, location and pay. Who is it?', body, footer }) }
}

/** 7. Scoreboard: one bar per match, tallest first, so the shape of the batch is the teaser. */
async function scoreboard(name: string, items: Item[]) {
  const sorted = [...items].sort((a, b) => b.score - a.score).slice(0, 20)
  const { strong, companies } = load(items)
  const bars = sorted
    .map((i) => `<td valign="bottom" style="padding:0 2px"><div style="height:${Math.max(14, Math.round((i.score - 30) * 1.7))}px;border-radius:4px 4px 0 0;background:${i.verdict === 'strong' ? '#16a34a' : '#f59e0b'}"></div></td>`)
    .join('')
  const pays = items.map((i) => i.salary.max ?? i.salary.min ?? 0).filter(Boolean)
  const subject = `Your match scoreboard: ${strong} strong fits, top score ${sorted[0].score}`
  const body = `${p(`Hi ${escapeHtml(name)},`)}
${p(`This round of matches, ranked by fit:`, 'margin-bottom:12px')}
<div style="position:relative;padding:18px 16px 12px;border-radius:12px;background:#fafaf9;border:1px solid #f0efed">
  <div style="font-size:12px;font-weight:700;color:#15803d;margin-bottom:6px">${sorted[0].score} &#9650; top score</div>
  <table role="presentation" width="100%" style="border-collapse:collapse;height:110px"><tr style="height:110px">${bars}</tr></table>
  <div style="margin-top:10px;font-size:12px;color:#78716c"><span style="color:#16a34a">&#9632;</span> Strong fit &nbsp; <span style="color:#f59e0b">&#9632;</span> Stretch</div>
</div>
<div style="margin:18px 0 6px;font-size:14px;line-height:1.7;color:#44403c">
  <strong>${items.length}</strong> roles &nbsp;·&nbsp; <strong>${companies.length}</strong> companies &nbsp;·&nbsp; <strong>${strong}</strong> strong fits${pays.length ? `<br>Pay in the mix up to <strong>${SYMBOL.USD}${k(Math.max(...pays))}</strong>` : ''}
</div>
<div style="margin-top:18px">${button(appUrl, 'See who is behind the bars')}</div>`
  return { subject, html: emailLayout({ preheader: `Top score ${sorted[0].score}. ${strong} strong fits.`, body, footer }) }
}

// ---- Teaser copy: say why it fits without saying who. ----

const LIKELIHOOD: Record<string, string> = { high: 'Good chance of an interview', medium: 'Fair chance of an interview', low: 'Long shot' }
const GENERIC = new Set(['technologies', 'technology', 'labs', 'group', 'holdings', 'inc', 'corp', 'company', 'systems', 'global', 'solutions', 'software', 'health', 'the', 'and'])
const wordsOf = (t: string) => t.toLowerCase().match(/[a-z0-9]+/g) ?? []

/** True when the text would give the role away: it names the company, or repeats the job title. */
function leaks(text: string, i: Item): boolean {
  const t = ` ${wordsOf(text).join(' ')} `
  const name = wordsOf(i.company).filter((w) => w.length >= 3 && !GENERIC.has(w))
  if (name.some((w) => t.includes(` ${w} `))) return true
  const title = wordsOf(i.title).join(' ')
  return title.length > 12 && t.includes(` ${title} `)
}

const overlap = (a: string, b: string) => {
  const x = new Set(wordsOf(a))
  const y = new Set(wordsOf(b))
  const shared = [...x].filter((w) => y.has(w) && w.length > 3).length
  return shared / Math.max(1, Math.min(x.size, y.size))
}

/**
 * The "why you fit" reason for one role: the model's own sentence when it doesn't name the company or title, otherwise
 * the first strength that doesn't. A second strength is added when it says something different. Reasons already used on
 * other cards are skipped, so cards don't repeat each other (most mention the same past employers).
 */
function reasons(i: Item, used: string[]): string[] {
  // Strengths first: they are concrete and don't open with filler. The model's `why` sentence is the fallback.
  const pool = [...i.strengths, i.why].map((t) => t.trim().replace(/[.\s]+$/, '')).filter((t) => t && !leaks(t, i))
  const fresh = pool.filter((t) => used.every((u) => overlap(t, u) < 0.5))
  const picks = (fresh.length ? fresh : pool).slice(0, 2)
  const out: string[] = []
  for (const t of picks) if (out.every((o) => overlap(t, o) < 0.5)) out.push(t)
  return out
}
/** Whole text when it fits, else cut at a word with an ellipsis; a full stop only when it ends a sentence. */
const finish = (t: string, n = 170) => (t.length <= n ? `${t}.` : `${t.slice(0, t.lastIndexOf(' ', n)).replace(/[,;:\s]+$/, '')}…`)

/**
 * 8. Clues, in Hunt's own look. Cards copy the app's match card (logo tile, "Strong fit · 92" pill, title line, grey
 * dot-separated details, a rule and a footer row) with the title and company held back, and the logo blurred to a colour.
 */
async function cluesBrand(name: string, items: Item[], img: Images) {
  const sorted = [...items].sort((a, b) => b.score - a.score)
  const top = sorted.slice(0, 3)
  const { strong } = load(items)
  const best = maxPay(top)
  const subject = best && pay(best) ? `A ${top[0].score} match, plus ${items.length - 1} more. One pays up to ${pay(best)!.split(' to ').pop()}` : `${items.length} new matches. Can you guess who's hiring?`
  const logoSrc = `cid:${await img.brand()}`
  const an = (w: string) => (/^[aeiou]/i.test(w) ? 'An' : 'A')
  const lower = (v: string) => words(v).toLowerCase()
  const used: string[] = []
  const cards = await Promise.all(
    top.map(async (i, n) => {
      const why = reasons(i, used)
      used.push(...why)
      const strongFit = i.verdict === 'strong'
      const title = `${i.seniority ? `${words(i.seniority)}-level ` : 'A'} ${i.family ? `${lower(i.family)} role` : 'role'}`.replace(/^A  /, 'A ').replace(/^A (?=[aeiou])/i, 'An ')
      const company = i.industry ? `${an(industryLabel(i.industry))} ${lower(industryLabel(i.industry)).replace('&', '&amp;')} company` : 'A company you may know'
      const place = i.workplace === 'remote' ? 'Remote' : i.city
      const details = [place, i.workplace && i.workplace !== 'unknown' && i.workplace !== 'remote' ? words(i.workplace) : null, pay(i)].filter(Boolean) as string[]
      return `<div style="background:#fff;border:1px solid ${gray[200]};border-radius:16px;padding:20px;margin-bottom:12px">
  <table role="presentation" width="100%" style="border-collapse:collapse"><tr>
    <td width="58" valign="top">${await img.blurredLogo(i, n)}</td>
    <td valign="top">
      <span style="display:inline-block;border-radius:999px;padding:3px 10px;font-size:12px;font-weight:600;background:${strongFit ? '#f0fdf4' : '#fffbeb'};color:${strongFit ? '#15803d' : '#b45309'}">${strongFit ? 'Strong fit' : 'Stretch'} &middot; ${i.score}</span>
      <div style="margin-top:8px;font-family:${FONT_HEADING};font-size:18px;font-weight:700;line-height:1.3;color:${gray[900]}">${escapeHtml(title)}</div>
      <div style="margin-top:2px;font-size:14px;line-height:1.5;color:${gray[600]}">${company}${details.map((d) => `<span style="color:${gray[400]}"> &middot; ${escapeHtml(d)}</span>`).join('')}</div>
    </td>
  </tr></table>
  ${
    why.length
      ? `<div style="margin-top:14px;font-size:14px;line-height:1.55;color:${gray[700]}">${why
          .map((w, k) => `<table role="presentation" style="border-collapse:collapse;margin-top:${k ? 8 : 0}px"><tr><td valign="top" style="padding:1px 8px 0 0;color:#16a34a;font-weight:700">&#10003;</td><td>${escapeHtml(finish(w))}</td></tr></table>`)
          .join('')}</div>`
      : ''
  }
  <div style="margin-top:16px;padding-top:14px;border-top:1px solid ${gray[100]};font-size:13px;color:${gray[500]}">
    <a href="${appUrl}" style="color:#FF4500;font-weight:600;text-decoration:none;float:right">See who &rarr;</a>${escapeHtml([hoursOld(i.since) <= 24 * 14 ? `${i.sinceIsPosted ? 'Posted' : 'Found'} ${ago(i.since)}` : null, i.likelihood && LIKELIHOOD[i.likelihood]].filter(Boolean).join(' · '))}
  </div>
</div>`
    }),
  )
  const more = items.length - top.length
  const body = `<h1 style="margin:0;font-family:${FONT_HEADING};font-size:28px;line-height:1.2;font-weight:800;letter-spacing:-.02em;color:${gray[900]}">${items.length} new roles fit you.</h1>
<p style="margin:10px 0 22px;font-size:16px;line-height:1.55;color:${gray[600]}">${strong} ${strong === 1 ? 'is a strong fit' : 'are strong fits'}. Here's a first look at your top three, minus the names, ${escapeHtml(name)}.</p>
${cards.join('')}
<div style="text-align:center;margin:18px 0 26px"><span style="display:inline-block;background:${gray[100]};color:${gray[600]};border-radius:999px;padding:8px 16px;font-size:13px;font-weight:500">${more} more ${more === 1 ? 'role is' : 'roles are'} waiting for you</span></div>
<div style="text-align:center">${pillButton(appUrl, "See who's hiring")}</div>`
  return { subject, html: brandEmailLayout({ preheader: 'Level, industry, place and pay. Guess who it is.', body, footer, logoSrc }) }
}

const db = createServiceClient()
const cid = args[0]?.includes('-') ? args[0] : undefined
const { data: cand } = cid
  ? await db.from('candidates').select('id, user_id, full_name').eq('id', cid).single()
  : await db.from('candidates').select('id, user_id, full_name').not('onboarding_completed_at', 'is', null).order('created_at').limit(1).single()
if (!cand) throw new Error('No candidate found')

const { data: rows, error } = await db
  .from('matches')
  .select('verdict, score, explanation, created_at, jobs!inner(title, url, apply_url, location_raw, posted_at, first_seen_at, status, seniority, role_family, workplace, salary_min, salary_max, salary_currency, companies(name, logo_url, industry))')
  .eq('candidate_id', cand.id)
  .eq('state', 'new')
  .in('verdict', ['strong', 'stretch'])
  .eq('jobs.status', 'active')
  .gte('created_at', new Date(Date.now() - 2 * 864e5).toISOString())
  .order('score', { ascending: false })
  .limit(40)
if (error) throw error

const items: Item[] = ((rows ?? []) as unknown as MatchRow[]).map((m) => ({
  title: m.jobs.title,
  company: m.jobs.companies?.name ?? '',
  logoUrl: m.jobs.companies?.logo_url ?? null,
  location: m.jobs.location_raw,
  verdict: m.verdict as Item['verdict'],
  score: m.score,
  why: m.explanation?.why ?? '',
  strengths: m.explanation?.strengths ?? [],
  likelihood: m.explanation?.interviewLikelihood ?? null,
  url: m.jobs.apply_url ?? m.jobs.url,
  since: new Date(m.jobs.posted_at ?? m.jobs.first_seen_at),
  sinceIsPosted: !!m.jobs.posted_at,
  seniority: m.jobs.seniority,
  family: m.jobs.role_family,
  industry: m.jobs.companies?.industry ?? null,
  workplace: m.jobs.workplace,
  city: m.jobs.location_raw?.split(/[,;(/-]/)[0]?.trim() || null,
  salary: { min: m.jobs.salary_min, max: m.jobs.salary_max, currency: m.jobs.salary_currency },
}))
if (!items.length) throw new Error('No recent visible matches to render')

// One 96px PNG per company, fetched once and reused by every design.
const logos = new Map<string, Buffer | null>()
await Promise.all([...new Map(items.map((i) => [i.company, i.logoUrl])).entries()].map(async ([company, url]) => logos.set(company, await logoPng(url))))
console.log(`logos: ${[...logos.values()].filter(Boolean).length}/${logos.size} companies have one`)

const name = cand.full_name?.split(' ')[0] ?? 'there'
const designs: Record<string, (name: string, items: Item[], img: Images) => Promise<{ subject: string; html: string }>> = {
  '1-count-only': teaser,
  '2-locked-preview': locked,
  '3-full-list': list,
  '4-fresh-urgency': fresh,
  '5-sealed': sealed,
  '6-clues': clues,
  '7-scoreboard': scoreboard,
  '8-clues-brand': cluesBrand,
}
const total = Object.keys(designs).length
mkdirSync(OUT, { recursive: true })
const { data: account } = await db.from('profiles').select('email').eq('id', cand.user_id).single()
for (const [n, [file, render]] of Object.entries(designs).entries()) {
  if (ONLY && !ONLY.includes(String(n + 1))) continue
  const img = new Images(logos)
  const { subject, html } = await render(name, items, img)
  // For the browser preview, swap cid: references for data: URIs of the same images.
  const preview = [...img.list.values()].reduce((h, i) => h.replaceAll(`cid:${i.cid}`, `data:image/png;base64,${i.content.toString('base64')}`), html)
  writeFileSync(`${OUT}/${file}.html`, preview)
  console.log(`${file}: ${subject} (${img.list.size} images)`)
  if (SEND) {
    if (!account?.email) throw new Error('Candidate has no account email to send to')
    const text = html.replace(/<style[\s\S]*?<\/style>/g, '').replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim()
    const r = await sendEmail({
      to: account.email,
      subject: `[Test draft ${n + 1}/${total}] ${subject}`,
      html,
      text,
      attachments: [...img.list.values()].map(asAttachment),
      track: { candidateId: cand.id, kind: 'alert' },
    })
    console.log(r.sent ? `  sent to ${account.email} (${r.id})` : `  FAILED: ${r.reason}`)
  }
}
console.log(`\n${items.length} matches used. Written to ${OUT}`)
