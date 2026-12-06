import { familyLabel, int } from '../format'
import type { Finding, FindingContext } from '../types'
import { build, clamp01, floor, newBag } from './util'

const MIN_FACTS = 100

export function requirementFindings(ctx: FindingContext): Finding[] {
  const out: Finding[] = []
  const r = ctx.cur.requirements
  const base = 'Read from the posting text; only roles that state the requirement are counted.'

  if (r.edu_n >= floor(ctx, 300)) {
    const { bag, when, vs } = newBag(ctx)
    const n = bag.int('n', r.edu_n)
    const none = bag.pct('noDegree', r.no_degree / r.edu_n)
    const degree = bag.pct('degree', r.degree / r.edu_n)
    let headline = `Of ${n} new roles that state an education requirement ${when}, ${degree} ask for a degree and ${none} say no degree is needed.`
    let delta: string | undefined
    let magnitude = 0.25
    const a = ctx.cohortCur.requirements
    const b = ctx.cohortPrev.requirements
    if (a.edu_n >= floor(ctx, 300) && b.edu_n >= floor(ctx, 300)) {
      const diff = a.no_degree / a.edu_n - b.no_degree / b.edu_n
      if (Math.abs(diff) >= 0.003) {
        const pts = bag.pts('pts', diff)
        headline += ` The no-degree share is ${pts} on ${vs} among employers tracked in both periods.`
        delta = pts
        magnitude = clamp01(Math.abs(diff) / 0.03)
      }
    }
    out.push(
      build({
        id: 'req-degree',
        topic: 'requirements',
        headline,
        detail: base,
        stat: { value: none, label: `of roles that state education say no degree is needed`, delta },
        bag,
        sample: r.edu_n,
        magnitude,
      }),
    )
  }

  const visa = r.visa_yes + r.visa_no
  if (visa >= floor(ctx, MIN_FACTS)) {
    const { bag, when } = newBag(ctx)
    const n = bag.int('n', visa)
    const share = bag.pct('share', r.visa_yes / visa, 1)
    out.push(
      build({
        id: 'req-visa',
        topic: 'requirements',
        headline: `Of ${n} new roles that state a position on visa sponsorship ${when}, ${share} offer it.`,
        detail: base,
        stat: { value: share, label: 'of roles that state a position offer visa sponsorship' },
        bag,
        sample: visa,
        magnitude: 0.3,
      }),
    )
  }

  if (r.years_n >= floor(ctx, 300) && r.years_p50 != null) {
    const { bag, when } = newBag(ctx)
    const years = bag.int('years', r.years_p50)
    const n = bag.int('n', r.years_n)
    out.push(
      build({
        id: 'req-experience',
        topic: 'requirements',
        headline: `The median experience asked for was ${years} ${r.years_p50 === 1 ? 'year' : 'years'} among the ${n} new roles that state it ${when}.`,
        detail: base,
        stat: { value: years, label: 'years of experience asked for (median)' },
        bag,
        sample: r.years_n,
        magnitude: 0.15,
      }),
    )
  }
  return out
}

/**
 * Hiring-friction signals. Hunt cannot see who was hired, so these describe only what is visible on the employer's
 * site: how long roles stay listed, roles re-listed after being taken down, and roles edited after posting. They
 * describe the market in aggregate and say nothing about any single employer's reasons.
 */
export function frictionFindings(ctx: FindingContext): Finding[] {
  const f = ctx.friction
  if (!f) return []
  const out: Finding[] = []
  const caveat = 'Greenhouse, Lever, Ashby and other boards with exact posting dates; Workday and agency postings are left out. Roles stay listed for many reasons.'

  if (f.stock.n >= floor(ctx, 1000) && f.stock.over30 > 0) {
    const { bag } = newBag(ctx)
    const place = ctx.place ? ` ${bag.text('place', ctx.place)}` : ''
    const n = bag.int('n', f.stock.n)
    const over30 = bag.pct('over30', f.stock.over30 / f.stock.n)
    const over60 = bag.pct('over60', f.stock.over60 / f.stock.n)
    const days = f.stock.p50_days != null ? bag.int('p50', f.stock.p50_days) : null
    out.push(
      build({
        id: 'friction-stock',
        topic: 'friction',
        headline: `${over30} of the ${n} roles currently listed${place} have been up for 30 days or more, and ${over60} for 60 days or more.${days ? ` The typical role has been listed ${days} days.` : ''}`,
        detail: caveat,
        stat: { value: over30, label: 'of listed roles have been up 30+ days' },
        bag,
        sample: f.stock.n,
        magnitude: clamp01(f.stock.over30 / f.stock.n / 0.5),
      }),
    )
  }

  const fam = f.by_family
    .filter((g) => g.key !== 'other' && g.n >= floor(ctx, 100))
    .map((g) => ({ ...g, share: g.over30 / g.n }))
    .sort((a, b) => b.share - a.share)
  if (fam.length >= 5 && f.stock.n >= floor(ctx, 1000)) {
    const top = fam[0]
    const { bag } = newBag(ctx)
    const name = bag.text('family', familyLabel(top.key))
    const share = bag.pct('share', top.share)
    const all = bag.pct('all', f.stock.over30 / f.stock.n)
    const n = bag.int('n', top.n)
    out.push(
      build({
        id: `friction-family:${top.key}`,
        topic: 'friction',
        headline: `${share} of listed roles in ${name} have been up for 30 days or more, the highest of any role family with enough data${ctx.place ? ` ${ctx.place}` : ''} (${n} roles). Across all roles it is ${all}.`,
        detail: caveat,
        stat: { value: share, label: `of ${name} roles listed 30+ days` },
        chart: {
          type: 'bars',
          title: 'Share of listed roles up 30+ days',
          unit: 'percent',
          rows: fam.slice(0, 8).map((g, i) => ({ label: familyLabel(g.key), value: g.share, note: `${int(g.n)} roles`, highlight: i === 0 })),
        },
        bag,
        sample: top.n,
        magnitude: clamp01((top.share - f.stock.over30 / f.stock.n) / 0.25),
      }),
    )
  }

  if (f.flow.posted >= floor(ctx, 1000) && f.flow.relisted >= floor(ctx, 20)) {
    const { bag, when } = newBag(ctx)
    const re = bag.int('relisted', f.flow.relisted)
    const posted = bag.int('posted', f.flow.posted)
    const rate = bag.pct('rate', f.flow.relisted / f.flow.posted, 1)
    out.push(
      build({
        id: 'friction-relisted',
        topic: 'friction',
        headline: `${re} of the ${posted} roles posted ${when} (${rate}) were re-listings: the same employer, title and location as a role it had taken down earlier.`,
        detail: `${caveat} Re-listing can reflect a refreshed posting, a change of requisition or a role that stayed open.`,
        stat: { value: rate, label: 'of new roles were re-listings' },
        bag,
        sample: f.flow.posted,
        magnitude: clamp01(f.flow.relisted / f.flow.posted / 0.1),
      }),
    )
  }

  const e = f.events
  const edits = [
    { label: 'Pay range added', n: e.pay_added, phrase: (n: string) => `added a pay range to ${n} roles` },
    { label: 'Posted date moved later', n: e.date_changed, phrase: (n: string) => `moved the posted date later on ${n} roles` },
    { label: 'Title changed', n: e.title_changed, phrase: (n: string) => `changed the title of ${n} roles` },
    { label: 'Pay changed', n: e.pay_changed, phrase: (n: string) => `changed the stated pay on ${n} roles` },
  ].filter((x) => x.n >= floor(ctx, 20))
  if (edits.length >= 2) {
    const top = [...edits].sort((a, b) => b.n - a.n)[0]
    const { bag, when } = newBag(ctx)
    const n = bag.int('n', top.n)
    const parts = edits.map((x) => x.phrase(bag.int(x.label, x.n)))
    const list = parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}` : parts[0]
    out.push(
      build({
        id: 'friction-edits',
        topic: 'friction',
        headline: `Employers edited roles after posting ${when}: they ${list}.`,
        detail: `${caveat} Only edits to the title, pay and posted date are tracked.`,
        stat: { value: n, label: top.label.toLowerCase() },
        chart: { type: 'bars', title: `Edits after posting, ${ctx.period.label}`, unit: 'count', rows: edits.map((x) => ({ label: x.label, value: x.n })) },
        bag,
        sample: top.n,
        magnitude: 0.3,
      }),
    )
  }
  return out
}
