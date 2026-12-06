import type { InsightKind } from './periods'
import type { CardFrame, CardSpec, Finding } from './types'

/** One table in a dataset download (CSV / JSON). */
export interface DatasetTable {
  name: string
  columns: string[]
  rows: (string | number | null)[][]
}

/**
 * A report as stored in `insight_reports.payload`. Frozen when built: pages, cards and emails all read from it,
 * so published numbers never change unless an admin regenerates the report.
 */
export interface ReportPayload {
  version: 1
  kind: InsightKind
  key: string
  /** "Week 49, 2026 (30 Nov to 6 Dec)" */
  label: string
  from: string
  to: string
  generatedAt: string
  /** H1 and email subject. */
  title: string
  /** One or two sentences: the direct answer, also fed to AI answer engines. */
  tldr: string
  coverage: {
    roles: number
    employers: number
    baselineLabel: string
    /** ISO code the figures are limited to; null when they cover every country. */
    country: string | null
    /** Roles with a stated pay, for the disclosure line. */
    salaryRoles: number
  }
  findings: Finding[]
  cards: CardSpec[]
  frame: CardFrame
  x: {
    /** The single post (daily) or the opening post (others). */
    post: string
    /** A thread, one post per entry, each short enough for any account. */
    thread: string[]
    /** One long post for Premium accounts. */
    longPost: string
  }
  /** Tables for the dataset download (monthly and longer). */
  dataset?: DatasetTable[]
  /** Daily reports record which theme they followed. */
  theme?: string
  notes: string[]
}

export type ReportStatus = 'draft' | 'published'

export interface ReportRow {
  id: string
  kind: InsightKind
  period_key: string
  status: ReportStatus
  payload: ReportPayload
  finding_ids: string[]
  rates_used: Record<string, number>
  created_at: string
  updated_at: string
  published_at: string | null
}
