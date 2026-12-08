/** Product funnel events stored in `product_events` and shown on /admin/tracking. */
export const PRODUCT_EVENTS = [
  'account_created',
  'onboarding_started',
  'onboarding_step',
  'onboarding_completed',
  'resume_uploaded',
  'resume_skipped',
  'jobs_matched',
  'apply_cta_clicked',
  'session_started',
  'email_sent',
  'email_opened',
  'email_clicked',
  'matches_checked',
  'employer_submitted',
] as const

export type ProductEventName = (typeof PRODUCT_EVENTS)[number]

export const EVENT_LABELS: Record<ProductEventName, string> = {
  account_created: 'Account created',
  onboarding_started: 'Onboarding started',
  onboarding_step: 'Onboarding step',
  onboarding_completed: 'Onboarding completed',
  resume_uploaded: 'Resume uploaded',
  resume_skipped: 'Resume skipped',
  jobs_matched: 'Jobs matched',
  apply_cta_clicked: 'Apply CTA clicked',
  session_started: 'Session',
  email_sent: 'Email sent',
  email_opened: 'Email opened',
  email_clicked: 'Email clicked',
  matches_checked: 'Checked matches',
  employer_submitted: 'Employer submitted',
}

/** Onboarding screens in the order people see them, used for the drop-off table. */
export const ONBOARDING_STEPS = [
  { id: 'resume', label: 'Resume' },
  { id: 'about', label: 'About you' },
  { id: 'experience', label: 'Work history' },
  { id: 'education', label: 'Education' },
  { id: 'direction', label: 'Direction' },
  { id: 'careerChange', label: 'Career change' },
  { id: 'targetRole', label: 'Target title' },
  { id: 'track', label: 'Leading people' },
  { id: 'strengths', label: 'Strengths' },
  { id: 'companyTypes', label: 'Organisation' },
  { id: 'homeCountry', label: 'Home country' },
  { id: 'workplaces', label: 'Workplace' },
  { id: 'homePlace', label: 'City or region' },
  { id: 'relocation', label: 'Would move' },
  { id: 'relocateCountries', label: 'Countries they would move to' },
  { id: 'remoteCountries', label: 'Remote countries' },
  { id: 'sponsorship', label: 'Visa' },
  { id: 'employmentTypes', label: 'Employment type' },
  { id: 'languages', label: 'Languages' },
  { id: 'minSalary', label: 'Salary expectation' },
  { id: 'avoid', label: 'Dealbreakers' },
  { id: 'strictness', label: 'Focus' },
  { id: 'review', label: 'Review profile' },
] as const

export function isProductEvent(name: string): name is ProductEventName {
  return (PRODUCT_EVENTS as readonly string[]).includes(name)
}

export function conversion(n: number, d: number): string {
  return d ? `${Math.round((n / d) * 100)}%` : '—'
}

export interface EventCount {
  n: number
  users: number
}

export interface ProductStats {
  accounts: number
  accounts_total: number
  started: number
  started_total: number
  onboarded: number
  onboarded_total: number
  resumes: number
  resumes_total: number
  resumes_skipped: number
  matches: number
  matches_strong: number
  matches_stretch: number
  users_matched: number
  marked_applied: number
  digests: number
  return_visits: number
  return_visit_users: number
  events: Record<string, EventCount>
  onboarding_steps: { step: string; n: number; users: number }[]
}

export function eventCount(stats: ProductStats, name: ProductEventName): EventCount {
  return stats.events[name] ?? { n: 0, users: 0 }
}

export function eventDetail(name: ProductEventName | string, props: Record<string, unknown>): string {
  if (name === 'onboarding_step' && typeof props.step === 'string') {
    return ONBOARDING_STEPS.find((s) => s.id === props.step)?.label ?? props.step
  }
  if (name === 'jobs_matched') {
    const inserted = Number(props.inserted ?? 0)
    const strong = Number(props.strong ?? 0)
    return `${inserted} new${strong ? ` · ${strong} strong` : ''}${typeof props.reason === 'string' ? ` · ${props.reason}` : ''}`
  }
  if (name === 'email_sent' || name === 'email_opened' || name === 'email_clicked') {
    const kind =
      props.kind === 'alert'
        ? 'Match alert'
        : props.kind === 'onboarding_nudge'
          ? 'Onboarding'
          : props.kind === 'digest'
            ? 'Weekly digest'
            : props.kind === 'match_feedback'
              ? 'Match feedback'
              : ''
    const items = Number(props.items ?? 0)
    const extra = name === 'email_sent' && items ? ` · ${items} roles` : name === 'email_clicked' && typeof props.url === 'string' ? ` · ${props.url.replace(/^https?:\/\/[^/]+/, '') || '/'}` : ''
    return `${kind}${extra}`.trim()
  }
  if (name === 'apply_cta_clicked' && typeof props.company === 'string') return props.company
  if (name === 'matches_checked') {
    const unseen = Number(props.unseen ?? 0)
    return props.returning ? (unseen ? `${unseen} new since last look` : 'Returned') : 'First look'
  }
  if (name === 'account_created' && typeof props.method === 'string') return props.method
  if (name === 'employer_submitted') return [props.status, props.tld ? `.${props.tld}` : ''].filter((p) => typeof p === 'string' && p).join(' · ')
  if (name === 'resume_skipped') return 'Skipped upload'
  return ''
}

export function emptyProductStats(): ProductStats {
  return {
    accounts: 0,
    accounts_total: 0,
    started: 0,
    started_total: 0,
    onboarded: 0,
    onboarded_total: 0,
    resumes: 0,
    resumes_total: 0,
    resumes_skipped: 0,
    matches: 0,
    matches_strong: 0,
    matches_stretch: 0,
    users_matched: 0,
    marked_applied: 0,
    digests: 0,
    return_visits: 0,
    return_visit_users: 0,
    events: {},
    onboarding_steps: [],
  }
}
