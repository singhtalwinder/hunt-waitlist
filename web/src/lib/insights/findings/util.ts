import { NumberBag } from '../format'
import type { ChartSpec, Finding, FindingContext, FindingTopic } from '../types'

/** Fewest roles behind a share or ranking, and fewest stated salaries behind a pay figure. */
export const MIN_SHARE = 20
export const MIN_PAY = 15

/** A minimum sample size scaled for the length of the period. Never below 5. */
export const floor = (ctx: FindingContext, n: number): number => Math.max(5, Math.round(n * ctx.scale))

export const clamp01 = (n: number): number => Math.max(0, Math.min(1, n))

/** Which stories matter most when nothing else separates them. */
const TOPIC_WEIGHT: Record<FindingTopic, number> = {
  pay: 6,
  friction: 4.5,
  volume: 5,
  mix: 5,
  titles: 5,
  skills: 4.5,
  companies: 4.5,
  requirements: 4,
  remote: 4,
  industry: 4,
  seniority: 3.5,
  places: 3.5,
}

/** A bag that already knows the period phrases, so headlines can say "in week 49" and pass the number check. */
export function newBag(ctx: FindingContext): { bag: NumberBag; when: string; vs: string } {
  const bag = new NumberBag()
  // Fixed thresholds that appear in wording ("up for 30 days or more").
  bag.text('days30', '30')
  bag.text('days60', '60')
  return { bag, when: bag.text('when', ctx.when), vs: bag.text('vs', ctx.vs) }
}

interface Draft {
  id: string
  topic: FindingTopic
  headline: string
  detail?: string
  stat: Finding['stat']
  chart?: ChartSpec
  bag: NumberBag
  sample: number
  /** 0 to 1: how striking the figure is (a big move, a sharp contrast). */
  magnitude: number
  link?: Finding['link']
}

/** Validates the copy against the number bag and scores the finding. Throws on an untraceable figure. */
export function build(d: Draft): Finding {
  d.bag.check(d.headline)
  if (d.detail) d.bag.check(d.detail)
  const sampleBonus = Math.min(1, Math.log10(Math.max(d.sample, 1)) / 5)
  return {
    id: d.id,
    topic: d.topic,
    headline: d.headline,
    detail: d.detail,
    stat: d.stat,
    chart: d.chart,
    numbers: d.bag.values,
    sample: d.sample,
    score: Math.round((TOPIC_WEIGHT[d.topic] + 3 * clamp01(d.magnitude) + 2 * sampleBonus) * 100) / 100,
    link: d.link,
  }
}

export const sum = (xs: number[]): number => xs.reduce((a, b) => a + b, 0)
