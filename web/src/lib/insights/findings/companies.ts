import { employerName, int } from '../format'
import type { Finding, FindingContext } from '../types'
import { build, clamp01, floor, newBag, sum } from './util'

/** Names read as displayed on a card: the employer's own name, trimmed. */
const name = (c: { name: string; domain: string | null }) => employerName(c.name, c.domain)

export function companyFindings(ctx: FindingContext): Finding[] {
  const out: Finding[] = []
  const { cur } = ctx
  const top = cur.top_companies.slice(0, 12)
  if (top.length >= 5 && cur.total >= floor(ctx, 200) && top[0].n >= floor(ctx, 30)) {
    const { bag, when } = newBag(ctx)
    const first = bag.text('first', name(top[0]))
    const n = bag.int('n', top[0].n)
    const topFive = sum(top.slice(0, 5).map((c) => c.n))
    const share = bag.pct('fiveShare', topFive / cur.total)
    const second = bag.text('second', name(top[1]))
    const third = bag.text('third', name(top[2]))
    out.push(
      build({
        id: 'companies-top',
        topic: 'companies',
        headline: `${first} posted the most new roles ${when}: ${n}. ${second} and ${third} followed. The five most active employers account for ${share} of all new roles.`,
        detail: 'Counts every posting an employer made, including one role posted for several locations.',
        stat: { value: n, label: `new roles from ${first} ${when}` },
        chart: {
          type: 'logos',
          title: `Employers posting the most new roles, ${ctx.period.label}`,
          rows: top.map((c) => ({ label: name(c), domain: c.domain, value: c.n })),
        },
        bag,
        sample: cur.total,
        magnitude: clamp01(topFive / cur.total / 0.25),
      }),
    )
  }

  // Employers whose posting jumped against the baseline, like-for-like.
  const prev = new Map(ctx.cohortPrev.top_companies.map((c) => [c.id, c]))
  const surges = ctx.cohortCur.top_companies
    .flatMap((c) => {
      const p = prev.get(c.id)
      if (!p || c.n < floor(ctx, 30) || p.n < floor(ctx, 10)) return []
      const ratio = c.n / p.n
      return ratio >= 2 ? [{ ...c, before: p.n, ratio }] : []
    })
    .sort((a, b) => b.n - b.before - (a.n - a.before))
  if (surges.length) {
    const s = surges[0]
    const { bag, when, vs } = newBag(ctx)
    const who = bag.text('company', name(s))
    const n = bag.int('n', s.n)
    const before = bag.int('before', s.before)
    const times = bag.times('times', s.ratio)
    out.push(
      build({
        id: `company-surge:${s.id}`,
        topic: 'companies',
        headline: `${who} posted ${n} new roles ${when}, ${times} the ${before} it posted ${vs}.`,
        detail: 'Posting volume, not headcount: a surge can mean a new office, a new product, a change in how roles are published or catching up after a pause.',
        stat: { value: times, label: `${who}'s posting volume vs ${vs}` },
        chart: {
          type: 'logos',
          title: `Biggest jumps in posting volume, ${ctx.period.label}`,
          rows: surges.slice(0, 8).map((c) => ({ label: name(c), domain: c.domain, value: c.n, note: `from ${int(c.before)}` })),
        },
        bag,
        sample: s.n,
        magnitude: clamp01(Math.log2(s.ratio) / 3),
      }),
    )
  }
  return out
}
