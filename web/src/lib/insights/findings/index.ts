import * as Sentry from '@sentry/node'
import type { Finding, FindingContext } from '../types'
import { companyFindings } from './companies'
import { withImplication } from './implications'
import { payFindings } from './pay'
import { frictionFindings, requirementFindings } from './requirements-friction'
import { skillFindings, titleFindings } from './skills-titles'
import { entryLevelFindings, industryFindings, mixFindings, placeFindings, remoteFindings, seniorityFindings, volumeFindings } from './volume'

const MODULES: [string, (ctx: FindingContext) => Finding[]][] = [
  ['volume', volumeFindings],
  ['mix', mixFindings],
  ['places', placeFindings],
  ['industry', industryFindings],
  ['remote', remoteFindings],
  ['seniority', seniorityFindings],
  ['entry-level', entryLevelFindings],
  ['pay', payFindings],
  ['skills', skillFindings],
  ['titles', titleFindings],
  ['companies', companyFindings],
  ['requirements', requirementFindings],
  ['friction', frictionFindings],
]

/**
 * Every finding the data supports for this period. A module that throws (for instance, a headline that quotes an
 * untraceable figure) is skipped and reported, so one bad story never blocks the rest of a report.
 */
export function allFindings(ctx: FindingContext, onError: (module: string, error: unknown) => void = defaultOnError): Finding[] {
  const out: Finding[] = []
  for (const [name, fn] of MODULES) {
    try {
      out.push(...fn(ctx).map((f) => withImplication(f, ctx)))
    } catch (error) {
      onError(name, error)
    }
  }
  return out
}

function defaultOnError(module: string, error: unknown) {
  Sentry.captureException(error, { tags: { insights_module: module } })
}

export { rank } from '../rank'
