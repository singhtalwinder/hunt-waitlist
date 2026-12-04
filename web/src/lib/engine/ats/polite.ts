/**
 * Politeness for boards that publish no API of their own (Wantedly, Green): we read their public HTML pages, so we
 * (1) honour robots.txt for every path we touch and (2) keep a minimum gap between requests to the same host.
 * Nothing here tries to get around a block: a 403/429 surfaces as a `blocked` error like any other adapter.
 */
import { ScrapeError } from '../errors'
import { httpFetch, type FetchOptions, type FetchResponse } from '../http'

export interface RobotsRule {
  allow: boolean
  pattern: string
}

const ROBOTS_AGENT = 'huntbot'

/** Rules of the most specific robots.txt group for us: a `HuntBot` group if there is one, else `*`. */
export function parseRobots(text: string, agent = ROBOTS_AGENT): RobotsRule[] {
  const groups: { agents: string[]; rules: RobotsRule[] }[] = []
  let current: { agents: string[]; rules: RobotsRule[] } | null = null
  let lastWasAgent = false
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.replace(/#.*$/, '').trim()
    if (!line) continue
    const m = line.match(/^([a-z-]+)\s*:\s*(.*)$/i)
    if (!m) continue
    const field = m[1].toLowerCase()
    const value = m[2].trim()
    if (field === 'user-agent') {
      if (!current || !lastWasAgent) {
        current = { agents: [], rules: [] }
        groups.push(current)
      }
      current.agents.push(value.toLowerCase())
      lastWasAgent = true
      continue
    }
    lastWasAgent = false
    if (!current) continue
    if (field === 'allow' || field === 'disallow') {
      // An empty Disallow means "everything allowed" and contributes no rule.
      if (value) current.rules.push({ allow: field === 'allow', pattern: value })
    }
  }
  const own = groups.filter((g) => g.agents.some((a) => a !== '*' && agent.includes(a)))
  const chosen = own.length ? own : groups.filter((g) => g.agents.includes('*'))
  return chosen.flatMap((g) => g.rules)
}

function patternToRegex(pattern: string): RegExp {
  const anchored = pattern.endsWith('$')
  const body = (anchored ? pattern.slice(0, -1) : pattern).replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*')
  return new RegExp(`^${body}${anchored ? '$' : ''}`)
}

/** RFC 9309: the longest matching rule wins, and Allow beats Disallow on a tie. */
export function robotsAllows(rules: readonly RobotsRule[], pathAndQuery: string): boolean {
  let best: RobotsRule | null = null
  for (const rule of rules) {
    if (!patternToRegex(rule.pattern).test(pathAndQuery)) continue
    if (!best || rule.pattern.length > best.pattern.length || (rule.pattern.length === best.pattern.length && rule.allow)) best = rule
  }
  return best ? best.allow : true
}

const ROBOTS_TTL_MS = 6 * 3600_000
const robotsCache = new Map<string, { rules: RobotsRule[]; at: number }>()

/** Test hook. */
export function clearPoliteCaches(): void {
  robotsCache.clear()
  gates.clear()
}

async function robotsFor(origin: string): Promise<RobotsRule[]> {
  const cached = robotsCache.get(origin)
  if (cached && Date.now() - cached.at < ROBOTS_TTL_MS) return cached.rules
  const res = await pacedByHost(new URL(origin).host, LOCAL_BOARD_MIN_INTERVAL_MS, () =>
    httpFetch(`${origin}/robots.txt`, { allowHttpErrors: true, retries: 1, timeoutMs: 15_000 }),
  )
  let rules: RobotsRule[]
  if (res.status === 404 || res.status === 410) rules = []
  else if (res.status === 200 && !/<html/i.test(res.body.slice(0, 500))) rules = parseRobots(res.body)
  else if (res.status >= 500) throw new ScrapeError('http_5xx', `robots.txt unavailable on ${new URL(origin).host}`, { status: res.status })
  else throw new ScrapeError('blocked', `robots.txt unreadable on ${new URL(origin).host} (HTTP ${res.status})`, { status: res.status })
  robotsCache.set(origin, { rules, at: Date.now() })
  return rules
}

/** Throws a `config` error when robots.txt disallows this URL for generic crawlers. */
export async function assertRobotsAllows(url: string): Promise<void> {
  const u = new URL(url)
  const rules = await robotsFor(u.origin)
  if (!robotsAllows(rules, `${u.pathname}${u.search}`)) {
    throw new ScrapeError('config', `${u.host} robots.txt disallows ${u.pathname}`)
  }
}

/** Like `assertRobotsAllows` but answers true/false; a robots.txt that cannot be read still throws. */
export async function isRobotsAllowed(url: string): Promise<boolean> {
  const u = new URL(url)
  return robotsAllows(await robotsFor(u.origin), `${u.pathname}${u.search}`)
}

interface Gate {
  tail: Promise<void>
  nextAt: number
}
const gates = new Map<string, Gate>()
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

/** Runs `fn` once earlier calls for this host are done and `minIntervalMs` has passed since the last one finished. */
export async function pacedByHost<T>(host: string, minIntervalMs: number, fn: () => Promise<T>): Promise<T> {
  let gate = gates.get(host)
  if (!gate) {
    gate = { tail: Promise.resolve(), nextAt: 0 }
    gates.set(host, gate)
  }
  const g = gate
  const prev = g.tail
  let release!: () => void
  g.tail = new Promise<void>((resolve) => {
    release = resolve
  })
  await prev
  try {
    const wait = g.nextAt - Date.now()
    if (wait > 0) await sleep(wait)
    return await fn()
  } finally {
    g.nextAt = Date.now() + minIntervalMs
    release()
  }
}

export const LOCAL_BOARD_MIN_INTERVAL_MS = 1_500

/** `httpFetch` for a page we read as a normal visitor: robots.txt checked first, one request at a time per host. */
export async function politeFetch(url: string, options: FetchOptions = {}, minIntervalMs = LOCAL_BOARD_MIN_INTERVAL_MS): Promise<FetchResponse> {
  await assertRobotsAllows(url)
  return pacedByHost(new URL(url).host, minIntervalMs, () => httpFetch(url, options))
}
