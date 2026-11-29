export const EMPLOYMENT_TYPES = ['full_time', 'part_time', 'contract', 'internship', 'temporary'] as const
export type EmploymentType = (typeof EMPLOYMENT_TYPES)[number]

/** Maps free-text employment types ("Full-time", "FULL_TIME", "Permanent") onto our enum. */
export function normalizeEmploymentType(value: string | null | undefined): EmploymentType | null {
  if (!value) return null
  const v = value.toLowerCase().replace(/[^a-z]/g, '')
  if (/intern|werkstudent|apprentice|trainee|placement/.test(v)) return 'internship'
  if (/parttime|teilzeit/.test(v)) return 'part_time'
  if (/contract|freelance|contractor|consultant/.test(v)) return 'contract'
  if (/temp|fixedterm|seasonal|befristet/.test(v)) return 'temporary'
  if (/fulltime|permanent|regular|vollzeit|cdi|employee/.test(v)) return 'full_time'
  return null
}
