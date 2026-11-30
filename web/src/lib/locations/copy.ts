import type { RoleGuide } from '@/lib/roles/content'
import { formatCount, formatUsd, type RoleStats } from '@/lib/roles/stats'
import { roleHeading, rolePhrase, type Location } from './index'

/** "software engineer jobs in New York", or "tech jobs in New York" for a page covering every role. */
export function nounFor(guide: RoleGuide | null, loc: Location): string {
  if (guide) return rolePhrase(guide.name, loc)
  return loc.kind === 'remote' ? 'remote tech jobs' : `tech jobs ${loc.phrase}`
}

/** Page heading: "Software engineer jobs in New York", "Tech jobs in London", "Remote tech jobs". */
export const headingFor = (guide: RoleGuide | null, loc: Location) => roleHeading(guide?.name ?? 'Tech', loc)

/** A short, data-driven summary so every location page reads differently. */
export function summarizeLocation(guide: RoleGuide | null, loc: Location, s: RoleStats): string {
  const noun = nounFor(guide, loc)
  const parts = [`${formatCount(s.openRoles)} open ${noun}, at ${formatCount(s.companies)} companies.`]
  const names = s.topCompanies.slice(0, 3).map((c) => c.name)
  if (names.length === 3) parts.push(`Popular employers hiring include ${names[0]}, ${names[1]} and ${names[2]}.`)
  if (s.newThisWeek > 0) parts.push(`${formatCount(s.newThisWeek)} were posted in the last 7 days.`)
  if (loc.kind === 'remote' && s.topCountries[0]) parts.push(`Most are open to people in ${s.topCountries[0].label} (${s.topCountries[0].percent}%).`)
  if (loc.kind !== 'remote' && s.remotePercent !== null) parts.push(`${s.remotePercent}% of those that state a workplace say remote.`)
  const top = s.seniority && [...s.seniority].sort((a, b) => b.count - a.count)[0]
  if (top) parts.push(`Among roles that state a level, ${top.label.toLowerCase()} is the most common (${top.percent}%).`)
  if (s.salary) parts.push(`Typical posted pay is ${formatUsd(s.salary.min)}\u2013${formatUsd(s.salary.max)} (USD).`)
  return parts.join(' ')
}

export interface Faq {
  question: string
  answer: string
}

/** Questions answered from the live numbers. Only the ones the data can actually back are included. */
export function faqsFor(guide: RoleGuide | null, loc: Location, s: RoleStats): Faq[] {
  const noun = nounFor(guide, loc)
  const faqs: Faq[] = [
    {
      question: `How many ${noun} are open right now?`,
      answer: `Hunt is tracking ${formatCount(s.openRoles)} open ${noun} at ${formatCount(s.companies)} companies${
        s.newThisWeek > 0 ? `, with ${formatCount(s.newThisWeek)} posted in the last 7 days` : ''
      }. The count comes straight from company career pages and applicant tracking systems and refreshes through the day.`,
    },
  ]
  if (s.topCompanies.length >= 3) {
    faqs.push({
      question: `Which companies are hiring for ${noun}?`,
      answer: `Employers with open roles include ${s.topCompanies
        .slice(0, 6)
        .map((c) => `${c.name} (${formatCount(c.openRoles)})`)
        .join(', ')}.`,
    })
  }
  if (s.salary) {
    faqs.push({
      question: `How much do ${noun} pay?`,
      answer: `Among the ${formatCount(s.salary.sample)} roles that post a pay range in USD, the median range is ${formatUsd(s.salary.min)} to ${formatUsd(s.salary.max)}. Many employers don't publish pay, so treat this as a guide, not an offer.`,
    })
  }
  if (guide && s.topSkills.length >= 3) {
    faqs.push({
      question: `What skills do employers ask for in ${noun}?`,
      answer: `The most requested skills are ${s.topSkills
        .slice(0, 5)
        .map((sk) => `${sk.name} (${sk.percent}% of roles)`)
        .join(', ')}.`,
    })
  }
  if (loc.kind !== 'remote' && s.remotePercent !== null) {
    faqs.push({
      question: `Are any of these ${guide ? guide.name.toLowerCase() : 'tech'} roles remote?`,
      answer: `Of the roles that state a workplace, ${s.remotePercent}% say remote. The rest are on-site or hybrid.`,
    })
  }
  faqs.push({
    question: `How do I find ${noun} that actually fit me?`,
    answer: `Upload your resume and Hunt matches you on your level, domain and skills rather than keywords, hides what you don't fit, and aims to alert you as soon as a new match is listed. It's free to try.`,
  })
  return faqs
}
