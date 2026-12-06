import { int } from '../format'
import type { Finding, FindingContext } from '../types'
import { build, clamp01, floor, newBag } from './util'

/** Titles repeated by one or two employers (store-level or location-level postings) are not a market trend. */
const MIN_EMPLOYERS = 5

const titleCase = (s: string) => s.replace(/\b([a-z])/g, (m) => m.toUpperCase())

const cleanTitle = (s: string) => titleCase(s.trim()).slice(0, 60)

export function skillFindings(ctx: FindingContext): Finding[] {
  const out: Finding[] = []
  const { cur } = ctx
  if (cur.with_skills < floor(ctx, 500)) return out
  const rows = cur.top_skills.filter((s) => s.n >= floor(ctx, 40)).slice(0, 10)

  if (rows.length >= 5) {
    const top = rows[0]
    const { bag, when } = newBag(ctx)
    const name = bag.text('skill', top.key)
    const share = bag.pct('share', top.n / cur.with_skills)
    const n = bag.int('n', cur.with_skills)
    const second = bag.text('second', rows[1].key)
    const third = bag.text('third', rows[2].key)
    out.push(
      build({
        id: 'skills-top',
        topic: 'skills',
        headline: `${name} was the skill most often named ${when}, in ${share} of the ${n} new roles that list skills. ${second} and ${third} followed.`,
        detail: 'Skills are those named in the posting; roles that name none are left out.',
        stat: { value: share, label: `of new roles name ${name} ${when}` },
        chart: {
          type: 'bars',
          title: `Skills named most often, ${ctx.period.label}`,
          unit: 'percent',
          rows: rows.map((r, i) => ({ label: r.key, value: r.n / cur.with_skills, highlight: i === 0 })),
        },
        bag,
        sample: cur.with_skills,
        magnitude: 0.3,
      }),
    )
  }

  // The skill whose share grew most against the baseline, like-for-like.
  const a = ctx.cohortCur
  const b = ctx.cohortPrev
  if (a.with_skills >= floor(ctx, 500) && b.with_skills >= floor(ctx, 500)) {
    const prev = new Map(b.top_skills.map((s) => [s.key, s.n]))
    const best = a.top_skills
      .flatMap((s) => {
        const pn = prev.get(s.key)
        if (pn == null || s.n < floor(ctx, 60) || pn < floor(ctx, 30)) return []
        const now = s.n / a.with_skills
        const before = pn / b.with_skills
        return [{ key: s.key, now, before, growth: now / before - 1, n: s.n }]
      })
      .filter((m) => m.growth >= 0.2 && m.now - m.before >= 0.002)
      .sort((x, y) => y.growth * Math.sqrt(y.n) - x.growth * Math.sqrt(x.n))[0]
    if (best) {
      const { bag, when, vs } = newBag(ctx)
      const name = bag.text('skill', best.key)
      const now = bag.pct('now', best.now, 1)
      const before = bag.pct('before', best.before, 1)
      const pts = bag.pts('pts', best.now - best.before)
      out.push(
        build({
          id: `skill-rising:${best.key.toLowerCase()}`,
          topic: 'skills',
          headline: `${name} was named in ${now} of new roles that list skills ${when}, up from ${before} ${vs} (${pts}), among employers tracked in both periods.`,
          stat: { value: now, label: `of new roles name ${name}`, delta: pts },
          bag,
          sample: best.n,
          magnitude: clamp01(best.growth / 0.8),
        }),
      )
    }
  }
  return out
}

export function titleFindings(ctx: FindingContext): Finding[] {
  const out: Finding[] = []
  const common = ctx.cur.top_titles.filter((t) => (t.companies ?? 0) >= MIN_EMPLOYERS && t.n >= floor(ctx, 30))
  if (common.length >= 5) {
    const top = common[0]
    const { bag, when } = newBag(ctx)
    const title = bag.text('title', cleanTitle(top.key))
    const n = bag.int('n', top.n)
    const emp = bag.int('employers', top.companies ?? 0)
    out.push(
      build({
        id: 'titles-top',
        topic: 'titles',
        headline: `“${title}” was the most common job title among new roles ${when}: ${n} postings across ${emp} employers.`,
        detail: `Titles posted by fewer than ${bag.int('minEmployers', MIN_EMPLOYERS)} employers are left out, so one employer's repeated postings do not set the list.`,
        stat: { value: n, label: `“${title}” postings ${when}` },
        chart: {
          type: 'bars',
          title: `Most common job titles, ${ctx.period.label}`,
          unit: 'count',
          rows: common.slice(0, 10).map((t, i) => ({ label: cleanTitle(t.key), value: t.n, note: `${int(t.companies ?? 0)} employers`, highlight: i === 0 })),
        },
        bag,
        sample: top.n,
        magnitude: 0.25,
      }),
    )
  }

  // A title that has grown sharply against the baseline.
  const prev = new Map(ctx.cohortPrev.top_titles.map((t) => [t.key, t.n]))
  const rising = ctx.cohortCur.top_titles
    .filter((t) => (t.companies ?? 0) >= MIN_EMPLOYERS && t.n >= floor(ctx, 25))
    .flatMap((t) => {
      // The list holds titles with at least 5 postings, so a missing title had fewer than 5.
      const before = prev.get(t.key) ?? 4
      const growth = t.n / before
      return growth >= 2 ? [{ key: t.key, n: t.n, before, absent: !prev.has(t.key), growth, companies: t.companies ?? 0 }] : []
    })
    .sort((x, y) => y.n - x.n)[0]
  if (rising && ctx.cohortPrev.total >= floor(ctx, 200)) {
    const { bag, when, vs } = newBag(ctx)
    const title = bag.text('title', cleanTitle(rising.key))
    const n = bag.int('n', rising.n)
    const emp = bag.int('employers', rising.companies)
    const from = rising.absent ? `fewer than ${bag.int('cap', 5)}` : bag.int('before', rising.before)
    out.push(
      build({
        id: `title-rising:${rising.key.toLowerCase()}`,
        topic: 'titles',
        headline: `Postings titled “${title}” rose to ${n} ${when}, from ${from} ${vs}, across ${emp} employers.`,
        detail: 'Compares only employers Hunt was tracking before the earlier period began.',
        stat: { value: n, label: `“${title}” postings ${when}` },
        bag,
        sample: rising.n,
        magnitude: clamp01(Math.log2(rising.growth) / 3),
      }),
    )
  }
  return out
}
