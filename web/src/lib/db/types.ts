import type { Database } from './database.types'

type PublicTables = Database['public']['Tables']

export type Row<T extends keyof PublicTables> = PublicTables[T]['Row']
export type Insert<T extends keyof PublicTables> = PublicTables[T]['Insert']
export type Update<T extends keyof PublicTables> = PublicTables[T]['Update']

export type Company = Row<'companies'>
export type CompanySource = Row<'company_sources'>
export type Job = Row<'jobs'>
export type ScrapeRun = Row<'scrape_runs'>
export type Candidate = Row<'candidates'>
export type Match = Row<'matches'>

/** `companies.review_reason` prefix for active companies whose domain needs a human check. */
export const DOMAIN_UNVERIFIED = 'Domain unverified'

export type { Database }
