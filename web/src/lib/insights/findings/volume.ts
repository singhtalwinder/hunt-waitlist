import { rolePageHref } from '@/lib/roles/content'
import { countryLabel, countryShort, familyLabel, industryLabel, int, pct, sentence, seniorityLabel } from '../format'
import type { Finding, FindingContext, FindingTopic, GroupStat, PeriodStats } from '../types'
import { build, clamp01, floor, MIN_SHARE, newBag } from './util'

/** Total roles and the change against the baseline, like-for-like. */
export function volumeFindings(ctx: FindingContext): Finding[] {
  const { cur, cohortCur, cohortPrev } = ctx
  if (cur.total < floor(ctx, 200)) return []
  const { bag, when, vs } = newBag(ctx)
  const roles = bag.int('roles', cur.total)
  const employers = bag.int('employers', cur.companies)
  let headline = `${roles} new roles were posted ${when}, by ${employers} employers.`
  let delta: string | undefined
  let magnitude = 0.2
  if (cohortCur.total >= floor(ctx, 200) && cohortPrev.total >= floor(ctx, 200)) {
    const r = cohortCur.total / cohortPrev.total - 1
    const change = bag.change('change', r)
    headline += ` Among employers tracked in both periods, that is ${change} on ${vs}.`
    delta = change
    magnitude = clamp01(Math.abs(r) / 0.25)
  }
  return [
    build({
      id: 'volume',
      topic: 'volume',
      headline,
      detail: 'Counted by the date the employer posted each role. The comparison uses only employers Hunt was already tracking before the earlier period began, so adding new employers does not inflate it.',
      stat: { value: int(cur.total), label: `new roles ${when}`, delta },
      bag,
      sample: cur.total,
      magnitude,
    }),
  ]
}

interface GroupSpec {
  topic: FindingTopic
  prefix: string
  groups: (s: PeriodStats) => GroupStat[]
  label: (key: string) => string
  /** "the most posted role family" */
  noun: string
  skip?: (key: string) => boolean
  link?: (key: string) => Finding['link']
  /** Fewest roles in the group, in both periods, before its share is compared. */
  minMover: number
  /** Chart rows use this label (no article). */
  chartLabel?: (key: string) => string
}

function shareOf(g: GroupStat | undefined, s: PeriodStats): number | null {
  return g && s.total > 0 ? g.n / s.total : null
}

/** The biggest groups, as a ranked chart. */
function leaders(ctx: FindingContext, spec: GroupSpec): Finding[] {
  const rows = spec
    .groups(ctx.cur)
    .filter((g) => !spec.skip?.(g.key) && g.n >= floor(ctx, MIN_SHARE))
    .slice(0, 10)
  if (rows.length < 3 || ctx.cur.total < floor(ctx, 200)) return []
  const top = rows[0]
  const { bag, when } = newBag(ctx)
  const name = bag.text('top', spec.label(top.key))
  const n = bag.int('n', top.n)
  const share = bag.pct('share', top.n / ctx.cur.total)
  const runnerUp = bag.text('second', spec.label(rows[1].key))
  const headline = `${sentence(name)} was the ${spec.noun} ${when}, with ${n} new roles (${share} of all roles). ${sentence(runnerUp)} came second.`
  const chartLabel = spec.chartLabel ?? spec.label
  return [
    build({
      id: `${spec.prefix}-leaders`,
      topic: spec.topic,
      headline,
      stat: { value: n, label: `${name} roles ${when}` },
      chart: {
        type: 'bars',
        title: `Most new roles, ${ctx.period.label}`,
        unit: 'count',
        rows: rows.map((g, i) => ({ label: chartLabel(g.key), value: g.n, highlight: i === 0 })),
      },
      bag,
      sample: ctx.cur.total,
      magnitude: clamp01((top.n / ctx.cur.total) / 0.3),
      link: spec.link?.(top.key),
    }),
  ]
}

/** The group whose share of new roles rose or fell most against the baseline, like-for-like. */
function movers(ctx: FindingContext, spec: GroupSpec): Finding[] {
  const { cohortCur, cohortPrev } = ctx
  if (cohortCur.total < floor(ctx, 200) || cohortPrev.total < floor(ctx, 200)) return []
  const prevByKey = new Map(spec.groups(cohortPrev).map((g) => [g.key, g]))
  const moves = spec
    .groups(cohortCur)
    .filter((g) => !spec.skip?.(g.key))
    .flatMap((g) => {
      const p = prevByKey.get(g.key)
      if (!p || g.n < floor(ctx, spec.minMover) || p.n < floor(ctx, spec.minMover)) return []
      const now = shareOf(g, cohortCur)!
      const before = shareOf(p, cohortPrev)!
      return [{ key: g.key, now, before, diff: now - before, n: g.n }]
    })
    .filter((m) => Math.abs(m.diff) >= 0.003)
  if (!moves.length) return []
  const riser = [...moves].sort((a, b) => b.diff - a.diff)[0]
  const faller = [...moves].sort((a, b) => a.diff - b.diff)[0]
  const out: Finding[] = []
  for (const [kind, m] of [['riser', riser], ['faller', faller]] as const) {
    if ((kind === 'riser' && m.diff <= 0) || (kind === 'faller' && m.diff >= 0)) continue
    if (kind === 'faller' && m.key === riser.key) continue
    const { bag, when, vs } = newBag(ctx)
    const name = bag.text('name', spec.label(m.key))
    const now = bag.pct('share', m.now, 1)
    const before = bag.pct('before', m.before, 1)
    const pts = bag.pts('pts', m.diff)
    const verb = kind === 'riser' ? 'rose to' : 'fell to'
    const headline = `${sentence(name)} ${verb} ${now} of new roles ${when}, from ${before} ${vs} (${pts}), among employers tracked in both periods.`
    out.push(
      build({
        id: `${spec.prefix}-${kind}:${m.key}`,
        topic: spec.topic,
        headline,
        stat: { value: now, label: `${name} share of new roles`, delta: pts },
        chart: {
          type: 'bars',
          title: `Share of new roles, ${ctx.period.label}`,
          unit: 'percent',
          rows: spec
            .groups(cohortCur)
            .filter((g) => !spec.skip?.(g.key) && g.n >= floor(ctx, spec.minMover))
            .slice(0, 10)
            .map((g) => ({ label: (spec.chartLabel ?? spec.label)(g.key), value: g.n / cohortCur.total, highlight: g.key === m.key })),
        },
        bag,
        sample: m.n,
        magnitude: clamp01(Math.abs(m.diff) / 0.015),
        link: spec.link?.(m.key),
      }),
    )
  }
  return out
}

const FAMILY: GroupSpec = {
  topic: 'mix',
  prefix: 'family',
  groups: (s) => s.by_family,
  label: familyLabel,
  noun: 'most posted role family',
  skip: (k) => k === 'other',
  link: (k) => {
    const href = rolePageHref(k)
    return href ? { href, label: `${familyLabel(k)} jobs` } : undefined
  },
  minMover: 50,
}

const COUNTRY: GroupSpec = {
  topic: 'places',
  prefix: 'country',
  groups: (s) => s.by_country,
  label: countryLabel,
  chartLabel: countryShort,
  noun: 'country with the most new roles',
  minMover: 100,
}

const INDUSTRY: GroupSpec = {
  topic: 'industry',
  prefix: 'industry',
  groups: (s) => s.by_industry,
  label: industryLabel,
  noun: 'industry with the most new roles',
  skip: (k) => k === 'other' || k === 'staffing',
  minMover: 50,
}

const SENIORITY: GroupSpec = {
  topic: 'seniority',
  prefix: 'level',
  groups: (s) => s.by_seniority,
  label: (k) => seniorityLabel(k).toLowerCase(),
  chartLabel: seniorityLabel,
  noun: 'most common seniority level',
  minMover: 50,
}

export const mixFindings = (ctx: FindingContext) => [...leaders(ctx, FAMILY), ...movers(ctx, FAMILY)]
export const placeFindings = (ctx: FindingContext): Finding[] =>
  // Comparing countries means nothing when every role is in one.
  ctx.country ? [] : [...leaders(ctx, COUNTRY), ...movers(ctx, COUNTRY)].map((f) =>
    // The country leaders read best as a shaded world map.
    f.id === 'country-leaders'
      ? {
          ...f,
          chart: {
            type: 'map' as const,
            title: `New roles by country, ${ctx.period.label}`,
            rows: ctx.cur.by_country.filter((g) => g.n >= floor(ctx, MIN_SHARE)).map((g) => ({ code: g.key, label: countryShort(g.key), value: g.n })),
          },
        }
      : f,
  )
export const industryFindings = (ctx: FindingContext) => [...leaders(ctx, INDUSTRY), ...movers(ctx, INDUSTRY)]
export const seniorityFindings = (ctx: FindingContext) => [...leaders(ctx, SENIORITY), ...movers(ctx, SENIORITY)]

/** Remote, hybrid and on-site split of the roles that say which they are. */
export function remoteFindings(ctx: FindingContext): Finding[] {
  const split = (s: PeriodStats) => {
    const r = s.workplace.remote ?? 0
    const h = s.workplace.hybrid ?? 0
    const o = s.workplace.onsite ?? 0
    return { r, h, o, known: r + h + o, unknown: s.workplace.unknown ?? 0 }
  }
  const c = split(ctx.cur)
  if (c.known < floor(ctx, 200)) return []
  const { bag, when, vs } = newBag(ctx)
  const unknown = bag.int('unknown', c.unknown)
  const known = bag.int('known', c.known)
  const remote = bag.pct('remote', c.r / c.known, 1)
  const hybrid = bag.pct('hybrid', c.h / c.known, 1)
  const onsite = bag.pct('onsite', c.o / c.known, 1)
  let headline = `Of the ${known} new roles that state where the work happens, ${remote} were remote, ${hybrid} hybrid and ${onsite} on-site ${when}.`
  let delta: string | undefined
  let magnitude = 0.2
  const p = split(ctx.cohortPrev)
  const cc = split(ctx.cohortCur)
  if (p.known >= floor(ctx, 200) && cc.known >= floor(ctx, 200)) {
    const diff = cc.r / cc.known - p.r / p.known
    if (Math.abs(diff) >= 0.002) {
      const pts = bag.pts('remote_pts', diff)
      headline += ` Remote share is ${pts} on ${vs} among employers tracked in both periods.`
      delta = pts
      magnitude = clamp01(Math.abs(diff) / 0.02)
    }
  }
  return [
    build({
      id: 'remote',
      topic: 'remote',
      headline,
      detail: `Roles that do not say whether they are remote, hybrid or on-site (${unknown}) are left out of the shares.`,
      stat: { value: pct(c.r / c.known, 1), label: `of new roles are remote ${when}`, delta },
      chart: {
        type: 'bars',
        title: `Where the work happens, ${ctx.period.label}`,
        unit: 'percent',
        rows: [
          { label: 'On-site', value: c.o / c.known },
          { label: 'Hybrid', value: c.h / c.known },
          { label: 'Remote', value: c.r / c.known, highlight: true },
        ],
      },
      bag,
      sample: c.known,
      magnitude,
    }),
  ]
}

/** Entry-level share, the number most people ask about. */
export function entryLevelFindings(ctx: FindingContext): Finding[] {
  const entry = (s: PeriodStats) => {
    const total = s.by_seniority.reduce((a, g) => a + g.n, 0)
    const e = s.by_seniority.filter((g) => g.key === 'junior' || g.key === 'intern').reduce((a, g) => a + g.n, 0)
    return { total, e }
  }
  const c = entry(ctx.cur)
  if (c.total < floor(ctx, 500)) return []
  const { bag, when, vs } = newBag(ctx)
  const share = bag.pct('entry', c.e / c.total, 1)
  const n = bag.int('n', c.total)
  let headline = `${share} of new roles with a stated level were entry level or internships ${when} (out of ${n}).`
  let delta: string | undefined
  let magnitude = 0.2
  const a = entry(ctx.cohortCur)
  const b = entry(ctx.cohortPrev)
  if (a.total >= floor(ctx, 500) && b.total >= floor(ctx, 500)) {
    const diff = a.e / a.total - b.e / b.total
    if (Math.abs(diff) >= 0.002) {
      const pts = bag.pts('entry_pts', diff)
      headline += ` That is ${pts} on ${vs} among employers tracked in both periods.`
      delta = pts
      magnitude = clamp01(Math.abs(diff) / 0.02)
    }
  }
  return [
    build({
      id: 'entry-level',
      topic: 'seniority',
      headline,
      detail: 'Level is read from the job title; roles whose title carries no level are left out.',
      stat: { value: pct(c.e / c.total, 1), label: `entry level or internship ${when}`, delta },
      bag,
      sample: c.total,
      magnitude,
    }),
  ]
}
