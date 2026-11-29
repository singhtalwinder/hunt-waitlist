import type { AtsMethod } from '../types'
import { parseWorkdayUrl } from './workday'

export interface AtsFingerprint {
  method: AtsMethod
  slug: string
  config?: Record<string, unknown>
  url: string
}

const IGNORED_SLUGS = new Set(['embed', 'jobs', 'job', 'api', 'v1', 'boards', 'widget', 'j', 'o', 'careers', 'search'])

const PATTERNS: { method: AtsMethod; re: RegExp; config?: (m: RegExpMatchArray) => Record<string, unknown> }[] = [
  { method: 'greenhouse', re: /https?:\/\/(?:boards|job-boards)(?:\.eu)?\.greenhouse\.io\/embed\/job_board(?:\/js)?\?for=([a-z0-9_-]+)/i },
  { method: 'greenhouse', re: /https?:\/\/(?:boards|job-boards)(?:\.eu)?\.greenhouse\.io\/([a-z0-9_-]+)/i },
  { method: 'greenhouse', re: /https?:\/\/boards-api\.greenhouse\.io\/v1\/boards\/([a-z0-9_-]+)/i },
  { method: 'lever', re: /https?:\/\/jobs\.eu\.lever\.co\/([a-z0-9_.-]+)/i, config: () => ({ region: 'eu' }) },
  { method: 'lever', re: /https?:\/\/jobs\.lever\.co\/([a-z0-9_.-]+)/i },
  { method: 'lever', re: /https?:\/\/api\.lever\.co\/v0\/postings\/([a-z0-9_.-]+)/i },
  { method: 'ashby', re: /https?:\/\/jobs\.ashbyhq\.com\/([a-z0-9_.%-]+)/i },
  { method: 'ashby', re: /https?:\/\/api\.ashbyhq\.com\/posting-api\/job-board\/([a-z0-9_.%-]+)/i },
  { method: 'workable', re: /https?:\/\/apply\.workable\.com\/([a-z0-9_-]+)/i },
  { method: 'workable', re: /https?:\/\/([a-z0-9-]+)\.workable\.com/i },
  { method: 'smartrecruiters', re: /https?:\/\/(?:careers|jobs)\.smartrecruiters\.com\/([a-z0-9_-]+)/i },
  { method: 'recruitee', re: /https?:\/\/([a-z0-9-]+)\.recruitee\.com/i },
]

const WORKDAY_RE = /https?:\/\/[a-z0-9-]+\.wd\d+\.myworkdayjobs\.com\/[^\s"'<>]+/gi

/** Finds every ATS reference in a blob of HTML or a URL list. Most specific match first. */
export function findAtsFingerprints(text: string): AtsFingerprint[] {
  const found = new Map<string, AtsFingerprint>()
  for (const { method, re, config } of PATTERNS) {
    const global = new RegExp(re.source, 'gi')
    for (const m of text.matchAll(global)) {
      const slug = decodeURIComponent(m[1] ?? '').replace(/[.]$/, '')
      if (!slug || IGNORED_SLUGS.has(slug.toLowerCase()) || slug.toLowerCase() === 'www') continue
      if (method === 'workable' && ['apply', 'www', 'resources', 'help'].includes(slug.toLowerCase())) continue
      const key = `${method}:${slug.toLowerCase()}`
      if (!found.has(key)) found.set(key, { method, slug, url: m[0], config: config?.(m) })
    }
  }
  for (const m of text.matchAll(WORKDAY_RE)) {
    const cfg = parseWorkdayUrl(m[0])
    if (!cfg) continue
    const key = `workday:${cfg.host}/${cfg.site}`
    if (!found.has(key)) {
      found.set(key, { method: 'workday', slug: cfg.tenant, url: m[0], config: { ...cfg } })
    }
  }
  return [...found.values()]
}
