import { rolePageHref } from '@/lib/roles/content'
import { countryLabel, countryShort, familyLabel, int, pct, seniorityLabel, sentence, usd } from '../format'
import type { Finding, FindingContext, GroupStat } from '../types'
import { build, clamp01, floor, MIN_PAY, newBag } from './util'

const CAVEAT = 'Covers only roles that state pay. Pay is the midpoint of the stated range, converted to USD, with identical postings counted once.'

/** A pay figure never rests on fewer than MIN_PAY stated salaries, even for a single day. */
const payFloor = (ctx: FindingContext) => Math.max(MIN_PAY, floor(ctx, MIN_PAY))

const hasPay = (g: GroupStat, ctx: FindingContext) => g.salary_n >= payFloor(ctx) && g.p25 != null && g.p50 != null && g.p75 != null

export function payFindings(ctx: FindingContext): Finding[] {
  const out: Finding[] = []
  const s = ctx.cur.salary
  const need = payFloor(ctx)
  if (s.n < need || s.p50 == null || s.p25 == null || s.p75 == null) return out

  // Overall median and how many roles say.
  {
    const { bag, when, vs } = newBag(ctx)
    const n = bag.int('n', s.n)
    const median = bag.usd('median', s.p50)
    const lo = bag.usd('p25', s.p25)
    const hi = bag.usd('p75', s.p75)
    const rate = bag.pct('rate', s.listed / Math.max(ctx.cur.total, 1))
    let headline = `The median pay among the ${n} new roles that stated it ${when} was ${median}, with the middle half between ${lo} and ${hi}. ${rate} of new roles stated pay.`
    let delta: string | undefined
    let magnitude = 0.3
    const a = ctx.cohortCur.salary
    const b = ctx.cohortPrev.salary
    if (a.n >= need && b.n >= need && a.p50 && b.p50) {
      const r = a.p50 / b.p50 - 1
      if (Math.abs(r) >= 0.02) {
        const change = bag.change('change', r)
        headline += ` The median is ${change} on ${vs} among employers tracked in both periods.`
        delta = change
        magnitude = clamp01(Math.abs(r) / 0.1)
      }
    }
    out.push(
      build({
        id: 'pay-overall',
        topic: 'pay',
        headline,
        detail: CAVEAT,
        stat: { value: usd(s.p50), label: `median stated pay ${when}`, delta },
        bag,
        sample: s.n,
        magnitude,
      }),
    )
  }

  // Share of roles that state pay, against the baseline.
  {
    const a = ctx.cohortCur
    const b = ctx.cohortPrev
    if (a.total >= floor(ctx, 500) && b.total >= floor(ctx, 500)) {
      const now = a.salary.listed / a.total
      const before = b.salary.listed / b.total
      if (Math.abs(now - before) >= 0.003) {
        const { bag, when, vs } = newBag(ctx)
        const nowT = bag.pct('now', now, 1)
        const beforeT = bag.pct('before', before, 1)
        const pts = bag.pts('pts', now - before)
        out.push(
          build({
            id: 'pay-disclosure',
            topic: 'pay',
            headline: `${nowT} of new roles stated pay ${when}, ${now > before ? 'up' : 'down'} from ${beforeT} ${vs} (${pts}), among employers tracked in both periods.`,
            detail: 'Pay transparency: the share of postings with a stated salary range.',
            stat: { value: pct(now, 1), label: `of new roles state pay ${when}`, delta: pts },
            bag,
            sample: a.total,
            magnitude: clamp01(Math.abs(now - before) / 0.02),
          }),
        )
      }
    }
  }

  // Pay by role family.
  {
    const rows = ctx.cur.by_family.filter((g) => g.key !== 'other' && hasPay(g, ctx)).sort((x, y) => y.p50! - x.p50!)
    if (rows.length >= 4) {
      const top = rows[0]
      const { bag, when } = newBag(ctx)
      const name = bag.text('family', familyLabel(top.key))
      const median = bag.usd('median', top.p50!)
      const n = bag.int('n', top.salary_n)
      const low = rows[rows.length - 1]
      const lowName = bag.text('lowFamily', familyLabel(low.key))
      const lowMedian = bag.usd('lowMedian', low.p50!)
      const href = rolePageHref(top.key)
      out.push(
        build({
          id: `pay-family:${top.key}`,
          topic: 'pay',
          headline: `${sentence(name)} had the highest median stated pay of the role families ${when}: ${median} (${n} roles). ${sentence(lowName)} was lowest at ${lowMedian}.`,
          detail: CAVEAT,
          stat: { value: usd(top.p50!), label: `${name}, median stated pay` },
          chart: {
            type: 'range',
            title: `Stated pay by role family, ${ctx.period.label}`,
            rows: rows.slice(0, 8).map((g) => ({ label: familyLabel(g.key), p25: g.p25!, p50: g.p50!, p75: g.p75!, n: g.salary_n })),
          },
          bag,
          sample: top.salary_n,
          magnitude: clamp01((top.p50! / (s.p50 ?? top.p50!) - 1) / 0.6),
          link: href ? { href, label: `${familyLabel(top.key)} jobs` } : undefined,
        }),
      )
    }
  }

  // Pay by country (USD). Meaningless when the report is scoped to one country.
  if (!ctx.country) {
    const rows = ctx.cur.by_country.filter((g) => hasPay(g, ctx)).sort((x, y) => y.p50! - x.p50!)
    if (rows.length >= 3) {
      const top = rows[0]
      const { bag, when } = newBag(ctx)
      const name = bag.text('country', countryLabel(top.key))
      const median = bag.usd('median', top.p50!)
      const n = bag.int('n', top.salary_n)
      out.push(
        build({
          id: `pay-country:${top.key}`,
          topic: 'pay',
          headline: `${sentence(name)} had the highest median stated pay among countries with enough data ${when}: ${median} in USD (${n} roles).`,
          detail: `${CAVEAT} Salaries in other currencies are converted at the rates recorded with this report.`,
          stat: { value: usd(top.p50!), label: `${countryShort(top.key)}, median stated pay (USD)` },
          chart: {
            type: 'bars',
            title: `Median stated pay by country (USD), ${ctx.period.label}`,
            unit: 'usd',
            rows: rows.slice(0, 8).map((g, i) => ({ label: countryShort(g.key), value: g.p50!, note: `${int(g.salary_n)} roles`, highlight: i === 0 })),
          },
          bag,
          sample: top.salary_n,
          magnitude: 0.4,
        }),
      )
    }
  }

  // Pay by seniority.
  {
    const order = ['intern', 'junior', 'mid', 'senior', 'staff', 'principal', 'manager', 'director', 'executive']
    const rows = ctx.cur.by_seniority.filter((g) => hasPay(g, ctx)).sort((x, y) => order.indexOf(x.key) - order.indexOf(y.key))
    const junior = rows.find((g) => g.key === 'junior')
    const senior = rows.find((g) => g.key === 'senior')
    if (rows.length >= 4 && junior && senior) {
      const { bag, when } = newBag(ctx)
      const j = bag.usd('junior', junior.p50!)
      const sn = bag.usd('senior', senior.p50!)
      const ratio = bag.times('ratio', senior.p50! / junior.p50!)
      out.push(
        build({
          id: 'pay-ladder',
          topic: 'pay',
          headline: `Median stated pay was ${j} for junior roles and ${sn} for senior roles ${when}: senior roles paid ${ratio} as much.`,
          detail: CAVEAT,
          stat: { value: ratio, label: 'senior pay vs junior pay' },
          chart: {
            type: 'bars',
            title: `Median stated pay by level, ${ctx.period.label}`,
            unit: 'usd',
            rows: rows.map((g) => ({ label: seniorityLabel(g.key), value: g.p50!, note: `${int(g.salary_n)} roles`, highlight: g.key === 'senior' })),
          },
          bag,
          sample: Math.min(junior.salary_n, senior.salary_n),
          magnitude: 0.35,
        }),
      )
    }
  }
  return out
}
