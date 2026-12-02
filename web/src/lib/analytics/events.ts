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
  'matches_checked',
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
  matches_checked: 'Checked matches',
}

/** Onboarding screens in the order people see them, used for the drop-off table. */
export const ONBOARDING_STEPS = [
  { id: 'resume', label: 'Resume' },
  { id: 'direction', label: 'Direction' },
  { id: 'careerChange', label: 'Career change' },
  { id: 'roleFamilies', label: 'Kind of work' },
  { id: 'targetRole', label: 'Target title' },
  { id: 'track', label: 'Leading people' },
  { id: 'strengths', label: 'Strengths' },
  { id: 'companyTypes', label: 'Organisation' },
  { id: 'workplaces', label: 'Workplace' },
  { id: 'homeCountry', label: 'Home country' },
  { id: 'workCountries', label: 'Where they can work' },
  { id: 'sponsorship', label: 'Visa' },
  { id: 'employmentTypes', label: 'Employment type' },
  { id: 'minSalary', label: 'Salary floor' },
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
