import { compileTerms, foldTitle, type Matcher } from './text'
import {
  CHEF_GUARD,
  EARLY_DESIGN,
  EARLY_ENGINEERING,
  EARLY_MARKETING,
  EARLY_OPERATIONS,
  EARLY_RETAIL_FITNESS,
  EARLY_RULES,
  EARLY_SALES,
  EARLY_TRADES,
  TECHNICAL_RULES,
  type FamilyRule,
} from './families-technical'
import { OFFICE_RULES } from './families-office'
import { PHYSICAL_RULES } from './families-physical'
import { WORK_RULES_A } from './families-work'
import type { RoleFamily } from '../classify'

const compile = (rules: FamilyRule[]): { family: RoleFamily; match: Matcher }[] =>
  rules.map((r) => ({ family: r.family, match: compileTerms(r.terms) }))

const EARLY = compile([
  ...EARLY_RULES,
  EARLY_MARKETING,
  EARLY_DESIGN,
  EARLY_RETAIL_FITNESS,
  EARLY_SALES,
  EARLY_OPERATIONS,
  EARLY_ENGINEERING,
  EARLY_TRADES,
])

/** Same family order as the English rules: physical and care work before software, office last. */
const FALLBACK = compile([...TECHNICAL_RULES, ...PHYSICAL_RULES, ...WORK_RULES_A, ...OFFICE_RULES])

function firstMatch(title: string, rules: { family: RoleFamily; match: Matcher }[]): RoleFamily | null {
  const folded = foldTitle(title)
  for (const r of rules) if (r.match(folded)) return r.family
  return null
}

/**
 * High-precision overrides that must beat the English rules: a security guard is not cybersecurity, a chef de
 * projet is not a cook, and so on. Returns null when none of those traps fire, so the English rules can run.
 */
export function multilingualFamilyEarly(title: string): RoleFamily | null {
  if (CHEF_GUARD.test(foldTitle(title).folded)) return 'product'
  return firstMatch(title, EARLY)
}

/** Local-language titles the English rules leave as "other". */
export function multilingualFamily(title: string): RoleFamily | null {
  return firstMatch(title, FALLBACK)
}
