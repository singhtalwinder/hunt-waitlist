import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/db/database.types'
import { composeX, KIND_KICKER, kindTitle, reportUrl } from './compose'
import { logoFor } from '@/lib/live/brands'
import { fetchFriction, fetchStats, frictionCaptureLive } from './data'
import { allFindings } from './findings'
import { int, usd } from './format'
import { adjective, placePhrase, REPORT_COUNTRY } from './scope'
import { baselineOf, sampleScale, vsPhrase, whenPhrase, type InsightKind, type Period } from './periods'
import { rank } from './rank'
import type { DatasetTable, ReportPayload } from './report-types'
import { toDataset } from './dataset'
import type { CardSpec, Finding, FindingContext, FindingTopic } from './types'

type Db = SupabaseClient<Database>

/** How many findings each kind of report keeps. */
/** A report built more than this long after its period ended leaves out the "listed right now" findings. */
export const FRICTION_FRESH_DAYS = 10

export const FINDING_LIMIT: Record<InsightKind, number> = { daily: 1, weekly: 6, monthly: 9, quarterly: 11, yearly: 13 }

/** Daily posts follow a theme so the feed varies by weekday. Keyed by the weekday the post goes out (0 = Sunday). */
export const DAILY_THEMES: Record<number, { name: string; topics: FindingTopic[] }> = {
  1: { name: 'Top new roles', topics: ['mix', 'volume'] },
  2: { name: 'Pay', topics: ['pay'] },
  3: { name: 'Remote work', topics: ['remote'] },
  4: { name: 'Hiring surge', topics: ['companies'] },
  5: { name: 'Emerging titles and skills', topics: ['titles', 'skills'] },
  6: { name: 'Where the roles are', topics: ['places', 'industry'] },
  0: { name: 'Who is hiring', topics: ['industry', 'seniority', 'places'] },
}

/** The weekday a daily post goes out: the morning after the day it describes. */
export function dailyTheme(period: Period) {
  return DAILY_THEMES[(period.from.getUTCDay() + 1) % 7]
}

export const slug = (id: string): string => id.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').toLowerCase()

export interface BuildInput {
  db: Db
  period: Period
  rates: Record<string, number>
  exclude: string[]
  /** Finding id → reports ago, from `recentFindings`. */
  recent?: Map<string, number>
  siteUrl: string
  now?: Date
  /** Defaults to REPORT_COUNTRY; pass null for every country. */
  country?: string | null
}

/** Everything the finding modules need, from the database. */
export async function loadContext(i: BuildInput): Promise<FindingContext> {
  const { db, period, rates, exclude } = i
  const baseline = baselineOf(period)
  // One at a time: each is a heavy aggregate and they share the same tables.
  const country = i.country === undefined ? REPORT_COUNTRY : i.country
  const cur = await fetchStats(db, { from: period.from, to: period.to, rates, exclude, country })
  const prev = await fetchStats(db, { from: baseline.from, to: baseline.to, rates, exclude, country })
  // Like-for-like: only employers Hunt was already tracking before the baseline began.
  const cohortCur = await fetchStats(db, { from: period.from, to: period.to, rates, exclude, cohortBefore: baseline.from, country })
  const cohortPrev = await fetchStats(db, { from: baseline.from, to: baseline.to, rates, exclude, cohortBefore: baseline.from, country })
  // Friction describes the roles listed right now, so it only belongs in a report built soon after its period ends.
  const now = i.now ?? new Date()
  const fresh = now.getTime() - new Date(period.to).getTime() <= FRICTION_FRESH_DAYS * 86_400_000
  const friction = period.kind === 'daily' || !fresh || !(await frictionCaptureLive(db)) ? null : await fetchFriction(db, period, exclude, now, country)
  return {
    kind: period.kind,
    period,
    baseline,
    cur,
    prev,
    cohortCur,
    cohortPrev,
    friction,
    scale: sampleScale(period.kind),
    country,
    place: placePhrase(country),
    when: whenPhrase(period, placePhrase(country)),
    vs: vsPhrase(period.kind),
  }
}

/** One card per finding (a chart card when it has a chart, a big-number card when it does not), after a cover. */
export function cardsFor(period: Period, findings: Finding[], tiles: { value: string; label: string }[], country: string | null = null): CardSpec[] {
  const cards: CardSpec[] = []
  if (period.kind !== 'daily') {
    cards.push({ id: 'cover', template: 'cover', title: kindTitle(period.kind, country), tiles })
  }
  for (const f of findings) {
    cards.push({
      id: slug(f.id),
      template: f.chart ? 'chart' : 'stat',
      title: f.headline,
      stat: f.stat,
      chart: f.chart,
      findingId: f.id,
    })
  }
  return cards
}

/** Chooses the cover tiles: volume, pay, and the like-for-like change when there is one. */
export function coverTiles(findings: Finding[], ctx: FindingContext): { value: string; label: string }[] {
  const tiles = [{ value: int(ctx.cur.total), label: 'new roles' }]
  const s = ctx.cur.salary
  if (s.n >= 15 && s.p50) tiles.push({ value: usd(s.p50), label: 'median stated pay' })
  const volume = findings.find((f) => f.id === 'volume')
  if (volume?.stat.delta) tiles.push({ value: volume.stat.delta.replace(/^up /, '+').replace(/^down /, '−'), label: `vs ${ctx.vs}` })
  else tiles.push({ value: int(ctx.cur.companies), label: 'employers posting' })
  return tiles.slice(0, 3)
}

/** The direct answer at the top of a report: the two strongest findings, in their own words. */
export function tldrFor(findings: Finding[]): string {
  return findings
    .slice(0, 2)
    .map((f) => f.headline)
    .join(' ')
}

export interface BuiltReport {
  payload: ReportPayload
  ctx: FindingContext
  /** Every finding the data supported, before ranking. */
  candidates: Finding[]
}

/** Builds the frozen report for a period. Pure apart from reading the database. */
export async function buildReport(i: BuildInput): Promise<BuiltReport> {
  const ctx = await loadContext(i)
  const built = composeReport(ctx, i)
  await attachLogos(i.db, built.payload.cards)
  return built
}

/** Looks up each employer logo shown on a logo card, so the card renderer needs no database. */
export async function attachLogos(db: Db, cards: CardSpec[]): Promise<void> {
  const domains = new Set<string>()
  for (const c of cards) if (c.chart?.type === 'logos') for (const r of c.chart.rows) if (r.domain) domains.add(r.domain)
  if (!domains.size) return
  const { data, error } = await db.from('companies').select('domain, logo_url').in('domain', [...domains])
  if (error) return // letter tiles are an acceptable fallback
  const stored = new Map((data ?? []).map((c) => [c.domain, c.logo_url]))
  for (const c of cards) {
    if (c.chart?.type !== 'logos') continue
    for (const r of c.chart.rows) if (r.domain) r.logo = logoFor(r.domain, stored.get(r.domain))
  }
}

/** The part of `buildReport` that needs no database, so it can be tested with fixtures. */
export function composeReport(ctx: FindingContext, i: Pick<BuildInput, 'recent' | 'siteUrl' | 'now'>): BuiltReport {
  const { period } = ctx
  const candidates = allFindings(ctx)
  const theme = period.kind === 'daily' ? dailyTheme(period) : null
  const findings = rank(candidates, {
    limit: FINDING_LIMIT[period.kind],
    recent: i.recent,
    perTopic: period.kind === 'daily' ? 3 : 2,
    topics: theme?.topics,
    lead: period.kind === 'daily' ? undefined : 'volume',
  })
  const frame = {
    kicker: KIND_KICKER[period.kind],
    periodLabel: period.label,
    footer: `Source: Hunt, ${int(ctx.cur.total)} ${adjective(ctx.country)}roles at ${int(ctx.cur.companies)} employers`,
  }
  const url = period.kind === 'daily' ? null : reportUrl(i.siteUrl, period.kind, period.key)
  const dataset: DatasetTable[] | undefined = period.kind === 'daily' || period.kind === 'weekly' ? undefined : toDataset(ctx)
  const title = period.kind === 'daily' ? `Hiring${ctx.country ? ` (${ctx.country})` : ''} ${period.label}` : `${kindTitle(period.kind, ctx.country)}: ${period.label}`
  const payload: ReportPayload = {
    version: 1,
    kind: period.kind,
    key: period.key,
    label: period.label,
    from: period.from.toISOString(),
    to: period.to.toISOString(),
    generatedAt: (i.now ?? new Date()).toISOString(),
    title,
    tldr: tldrFor(findings),
    coverage: {
      roles: ctx.cur.total,
      employers: ctx.cur.companies,
      baselineLabel: ctx.baseline.label,
      country: ctx.country,
      salaryRoles: ctx.cur.salary.n,
    },
    findings,
    cards: cardsFor(period, findings, coverTiles(findings, ctx), ctx.country),
    frame,
    x: composeX({
      kind: period.kind,
      label: period.kind === 'daily' ? period.label : period.label,
      findings,
      roles: ctx.cur.total,
      employers: ctx.cur.companies,
      url,
      seed: Math.floor(period.from.getTime() / 864e5),
      country: ctx.country,
    }),
    dataset,
    theme: theme?.name,
    notes: [
      'Roles are counted by the date the employer posted them, as found by Hunt by the time this report was built.',
      `Changes compare only employers Hunt was already tracking before ${ctx.baseline.label}, so adding employers does not inflate them.`,
      ...(ctx.country ? [`Only roles located in ${ctx.country === 'US' ? 'the US' : ctx.country} are counted.`] : []),
      'Staffing and recruitment agencies are excluded.',
    ],
  }
  return { payload, ctx, candidates }
}
