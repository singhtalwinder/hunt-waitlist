/**
 * Recruitment and staffing firms hire on behalf of other companies, so their listings are not real openings at the
 * company shown. They must never appear on public company displays (logo wall, company map, popular companies).
 *
 * Two layers: a pattern for obvious names ("... Recruitment", "... Staffing", "... Talent"), and a curated list of
 * firms whose names give nothing away. Add to `RECRUITER_DOMAINS` when you spot one in the admin company list.
 */
const NAME_PATTERN = /recruit|staffing|headhunt|executive search|manpower|personnel|resourcing|talent|hiring|\bhire\b|\bjobs\b|\bplacement/i
const DOMAIN_PATTERN = /recruit|staffing|headhunt|talent|hiring|manpower|personnel/i

export const RECRUITER_DOMAINS: ReadonlySet<string> = new Set([
  'raydarmanagement.com',
  'liftedsolutions.com',
  'jobsforhumanity.com',
  'clerad.com',
  'alphahire.com',
  'wingassistant.com',
  'mercor.finance',
  'mercor.com',
  'joinhandshake.com',
  'zeneducate.com',
  'pragmatike.com',
  'jobandtalent.com',
  'trabajando.cl',
  'mthree.com',
  'deallink.io', // Hatch IT
  'instawork.com',
  'staffordgray.com',
  'cooksys.com',
  'indeedflex.com',
  'novatalentscout.com',
  'litmushiring.com',
  'trinityparktalent.com',
])

/** True when a company is a recruitment/staffing business (by name pattern or the curated domain list). */
export function isRecruitmentFirm(company: { name: string; domain: string }): boolean {
  const domain = company.domain.trim().toLowerCase().replace(/^www\./, '')
  return RECRUITER_DOMAINS.has(domain) || NAME_PATTERN.test(company.name) || DOMAIN_PATTERN.test(domain)
}
