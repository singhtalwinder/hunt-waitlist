import type { Finding, FindingTopic } from './types'

export interface RankOptions {
  /** How many findings to keep. */
  limit: number
  /** Finding id → how many reports ago it was used (1 = the previous report). */
  recent?: Map<string, number>
  /** At most this many findings per topic, so a report is not all pay or all friction. */
  perTopic?: number
  /** Restrict to these topics (a daily theme). Falls back to everything if nothing matches. */
  topics?: FindingTopic[]
  /** The best finding of this topic always opens the report, whatever its score (the "what happened this period" story). */
  lead?: FindingTopic
}

/** How much a finding is marked down for appearing recently. Gone after about nine reports. */
export function repeatPenalty(reportsAgo: number | undefined): number {
  if (reportsAgo == null) return 0
  if (reportsAgo <= 1) return 4
  if (reportsAgo === 2) return 3
  if (reportsAgo <= 4) return 2
  if (reportsAgo <= 8) return 1
  return 0
}

/** Highest score first after the repeat penalty, with a cap per topic. Does not mutate the input. */
export function rank(findings: Finding[], opts: RankOptions): Finding[] {
  const perTopic = opts.perTopic ?? 2
  const scored = (list: Finding[]) =>
    list
      .map((f) => ({ f, s: f.score - repeatPenalty(opts.recent?.get(f.id)) }))
      .sort((a, b) => b.s - a.s || a.f.id.localeCompare(b.f.id))

  let pool = findings
  if (opts.topics?.length) {
    const themed = findings.filter((f) => opts.topics!.includes(f.topic))
    if (themed.length) pool = themed
  }
  const ordered = scored(pool)
  const picked: Finding[] = []
  const perTopicCount = new Map<FindingTopic, number>()
  for (const { f } of ordered) {
    if (picked.length >= opts.limit) break
    const used = perTopicCount.get(f.topic) ?? 0
    if (used >= perTopic) continue
    picked.push(f)
    perTopicCount.set(f.topic, used + 1)
  }
  // Too few topics to fill the report: relax the cap rather than send a thin one.
  if (picked.length < opts.limit) {
    for (const { f } of ordered) {
      if (picked.length >= opts.limit) break
      if (!picked.includes(f)) picked.push(f)
    }
  }
  return arrange(picked, ordered.map((o) => o.f), opts)
}

/**
 * Opens with the lead topic, keeps "listed right now" findings (a snapshot of today, not of the period) after the
 * findings about the period itself, and otherwise keeps score order.
 */
function arrange(picked: Finding[], ordered: Finding[], opts: RankOptions): Finding[] {
  let list = picked
  if (opts.lead) {
    const lead = ordered.find((f) => f.topic === opts.lead)
    if (lead && !list.includes(lead)) list = [lead, ...list.slice(0, opts.limit - 1)]
  }
  const rest = list.filter((f) => f.topic !== opts.lead)
  const first = list.filter((f) => f.topic === opts.lead)
  const period = rest.filter((f) => f.topic !== 'friction')
  const snapshot = rest.filter((f) => f.topic === 'friction')
  return [...first, ...period, ...snapshot]
}
