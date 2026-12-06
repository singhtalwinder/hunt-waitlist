import { familyLabel } from '../format'
import type { Finding, FindingContext } from '../types'

/**
 * What a finding suggests beyond Hunt itself. Hunt sees the employers it tracks, not the whole US, so each line says
 * what the figure points to and what it cannot show. Written once, here, and never with a figure in it: a number in
 * an implication would not pass through the number bag, so `withImplication` refuses any.
 */

/** Families whose employers post constantly to replace people who leave. */
const HIGH_TURNOVER = new Set(['logistics', 'retail_hospitality', 'healthcare', 'customer', 'operations', 'skilled_trades'].map(familyLabel))

const POSTINGS_NOT_JOBS =
  'Postings are not the same as net new jobs: work with high turnover posts all the time to replace people who leave, so a large share of postings can reflect churn as much as growth.'

type Rule = (f: Finding, ctx: FindingContext) => string | undefined

const topLabel = (f: Finding): string | undefined => {
  const c = f.chart
  if (!c) return undefined
  if (c.type === 'bars' || c.type === 'map' || c.type === 'range' || c.type === 'logos') return c.rows[0]?.label
  return undefined
}

const RULES: [RegExp, Rule][] = [
  [
    /^volume$/,
    () =>
      'The comparison holds the set of employers fixed, so a move reflects how much those employers are posting, not Hunt adding companies. It is a read on employer activity among the companies Hunt follows, not a count of every job in the US.',
  ],
  [
    /^family-leaders$/,
    (f) =>
      HIGH_TURNOVER.has(topLabel(f) ?? '')
        ? `Most postings come from everyday, location-based work. ${POSTINGS_NOT_JOBS}`
        : 'Postings are concentrated in this kind of work among the employers Hunt follows. That points to where openings are most plentiful for job seekers, though more openings can also mean more turnover.',
  ],
  [
    /^industry-leaders$/,
    (f) =>
      HIGH_TURNOVER.has(topLabel(f) ?? '') || /retail|hospitality|healthcare/i.test(topLabel(f) ?? '')
        ? `The industries that post the most are not necessarily the ones growing fastest. ${POSTINGS_NOT_JOBS}`
        : 'Posting volume shows where employers are actively recruiting. It does not show which industries are adding jobs overall.',
  ],
  [/^(family|industry|level|country)-(riser|faller)/, () => 'A shift in mix among employers tracked in both periods suggests where posting activity is moving. It does not mean jobs were added or lost overall.'],
  [/^level-leaders$/, () => 'Level is stated in only some postings, so this shows how employers label roles. It points to the kind of seniority they are recruiting for, not to the true mix of jobs.'],
  [/^country-leaders$/, () => 'Hunt tracks more employers in some countries than others, so this reflects Hunt coverage as well as employer activity.'],
  [
    /^companies-top$/,
    () =>
      'A few large employers, often with hundreds of locations, produce a large share of postings, so national totals can move with them. Read the wider mix with that in mind before treating it as a market-wide trend.',
  ],
  [/^company-surge/, () => 'A burst of postings from one employer can be seasonal hiring, a new site opening or a refresh of old listings. On its own it says little about the wider market.'],
  [
    /^pay-overall$/,
    () =>
      'Only roles that state pay are counted, and many do not, often because pay-transparency rules apply in some states and not others. Read it as the going range for roles that publish one, not as the US median wage.',
  ],
  [/^pay-disclosure$/, () => 'Where pay is left out, candidates have to ask for it. The share that states it shows how much of the market lets a job seeker compare before applying.'],
  [/^pay-family/, () => 'The gaps suggest which kinds of work carry a premium in posted pay. Offers still vary with level, location and negotiation, and only roles that state pay are included.'],
  [/^pay-country/, () => 'Pay figures outside the US rest on few stated salaries, so treat country comparisons as indicative.'],
  [/^pay-ladder$/, () => 'Posted pay rises with level, and the ratio shows how much a step from junior to senior is worth in published ranges. It describes roles that state pay, not everyone in the field.'],
  [/^skills-top$/, () => 'Skills named in many postings are worth showing on a resume. A skill that nearly everyone asks for also separates few candidates, so how it is used matters as much as its presence.'],
  [/^skill-rising/, () => 'Employers are naming this skill more often among those tracked in both periods, which suggests rising demand for it in the roles they post.'],
  [/^titles-top$/, () => 'Common titles show where demand for a specific job is deepest. The same work often goes under different titles, so it is worth searching more than one.'],
  [/^title-rising/, () => 'A title posting more often among employers tracked in both periods suggests growing demand for that job, though titles change as well as demand.'],
  [/^remote$/, () => 'Employers state where the work happens for only some roles, so this shows how they label postings, and may overstate or understate how much work is truly remote.'],
  [/^entry-level$/, () => 'Level is stated in only some postings, so this reflects how employers label roles. It points to how much of the posted work welcomes early-career candidates, not to the true count of entry-level jobs.'],
  [/^req-degree$/, () => 'What a posting asks for and what an employer accepts in practice can differ. The no-degree share shows how many employers at least state they are open to candidates without one.'],
  [/^req-visa$/, () => 'Only roles that state a position are counted. A candidate who needs sponsorship should treat roles that say nothing as unknown rather than closed.'],
  [/^req-experience$/, () => 'Stated experience is a preference, and employers often consider candidates with less. Treat it as how employers describe the role rather than a hard bar.'],
  [
    /^friction-(stock|family)/,
    () =>
      'Roles stay up for many reasons: slow hiring, evergreen or pipeline postings, or listings nobody has taken down. A long-listed role is not necessarily harder to get, and applying is usually still worth it.',
  ],
  [/^friction-relisted$/, () => 'A role can be re-listed because it was reopened, refreshed to look new or reposted for another location. It is a signal about postings, not about whether the employer found someone.'],
  [/^friction-edits$/, () => 'Employers edit postings for routine reasons as well as to change what they are asking for. It shows how actively postings are maintained, not why.'],
]

export function implicationFor(f: Finding, ctx: FindingContext): string | undefined {
  for (const [pattern, rule] of RULES) if (pattern.test(f.id)) return rule(f, ctx)
  return undefined
}

/** Adds the implication. Throws if one carries a figure, since none would be traceable. */
export function withImplication(f: Finding, ctx: FindingContext): Finding {
  const implication = implicationFor(f, ctx)
  if (!implication) return f
  if (/\d/.test(implication)) throw new Error(`Implication for ${f.id} contains a figure`)
  return { ...f, implication }
}
