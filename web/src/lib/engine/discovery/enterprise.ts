import type { Industry } from '../industry'
import type { Recipe } from '../types'

/**
 * Large employers whose careers sites no discovery source can find on its own: they are not on a shared ATS board that
 * the site links to, so evaluation either gives up ("no readable job source") or settles on a guess (a different
 * company's Greenhouse board that happens to share the name). Each entry names the real source, checked by hand
 * against the site's own public API.
 *
 * Meta is deliberately absent: metacareers.com publishes no readable list (plain requests get a 400) and its
 * robots.txt says automated collection needs written permission.
 *
 * Uber is absent for the same kind of reason: its job search is only reachable through `uber.com/api/`, which its
 * robots.txt disallows, its sitemap lists no careers pages, and plain requests for the careers pages get a 404 or 406.
 *
 * An Eightfold entry is added only after its `/api/pcsx/search` answered with a job count from the employer's own host
 * and that host's robots.txt allowed `/api/pcsx` (the Eightfold sites all say so explicitly).
 */
export interface EnterpriseEmployer {
  name: string
  /** The domain the company is tracked under. For an employer we already track, the existing row's domain. */
  domain: string
  careersUrl: string
  recipe: Recipe
  country: string
  region: 'us' | 'uk' | 'eu' | 'other'
  industry: Industry
}

const eightfold = (host: string, domain: string): Recipe => ({ method: 'eightfold', atsSlug: domain, config: { host, domain } })

export const ENTERPRISE_EMPLOYERS: EnterpriseEmployer[] = [
  { name: 'Apple', domain: 'apple.com', careersUrl: 'https://jobs.apple.com/en-us/search', recipe: { method: 'apple', atsSlug: 'apple' }, country: 'US', region: 'us', industry: 'hardware_semiconductors' },
  {
    name: 'Google',
    // `google.com` is held by another company's row (see the data fixes), so Google keeps the row it already had.
    domain: 'about.google',
    careersUrl: 'https://www.google.com/about/careers/applications/',
    recipe: { method: 'google', atsSlug: 'google', config: { companies: ['Google', 'YouTube'] } },
    country: 'US',
    region: 'us',
    industry: 'software_internet',
  },
  {
    name: 'Google DeepMind',
    domain: 'deepmind.google',
    careersUrl: 'https://deepmind.google/careers/',
    recipe: { method: 'google', atsSlug: 'deepmind', config: { companies: ['DeepMind'] } },
    country: 'GB',
    region: 'uk',
    industry: 'software_internet',
  },
  { name: 'Amazon', domain: 'amazon.com', careersUrl: 'https://www.amazon.jobs/en/search', recipe: { method: 'amazon', atsSlug: 'amazon' }, country: 'US', region: 'us', industry: 'retail_ecommerce' },
  { name: 'NVIDIA', domain: 'nvidia.com', careersUrl: 'https://jobs.nvidia.com/careers', recipe: eightfold('jobs.nvidia.com', 'nvidia.com'), country: 'US', region: 'us', industry: 'hardware_semiconductors' },
  { name: 'Microsoft', domain: 'microsoft.com', careersUrl: 'https://apply.careers.microsoft.com/careers', recipe: eightfold('apply.careers.microsoft.com', 'microsoft.com'), country: 'US', region: 'us', industry: 'software_internet' },
  { name: 'Qualcomm', domain: 'qualcomm.com', careersUrl: 'https://careers.qualcomm.com/careers', recipe: eightfold('careers.qualcomm.com', 'qualcomm.com'), country: 'US', region: 'us', industry: 'hardware_semiconductors' },
  { name: 'Micron Technology', domain: 'micron.com', careersUrl: 'https://micron.eightfold.ai/careers', recipe: eightfold('micron.eightfold.ai', 'micron.com'), country: 'US', region: 'us', industry: 'hardware_semiconductors' },
  // Starbucks (apply.starbucks.com) is on Eightfold too, but holds 20,254 jobs: at a polite pace that is over 20 minutes,
  // longer than one scrape may run (10 minutes), so it would fail on every run. It needs a resumable crawl first.
  { name: 'PayPal', domain: 'paypal.com', careersUrl: 'https://paypal.eightfold.ai/careers', recipe: eightfold('paypal.eightfold.ai', 'paypal.com'), country: 'US', region: 'us', industry: 'financial_services' },
  { name: 'Morgan Stanley', domain: 'morganstanley.com', careersUrl: 'https://morganstanley.eightfold.ai/careers', recipe: eightfold('morganstanley.eightfold.ai', 'morganstanley.com'), country: 'US', region: 'us', industry: 'financial_services' },
  { name: 'Vodafone', domain: 'vodafone.com', careersUrl: 'https://vodafone.eightfold.ai/careers', recipe: eightfold('vodafone.eightfold.ai', 'vodafone.com'), country: 'GB', region: 'uk', industry: 'telecom' },
]
