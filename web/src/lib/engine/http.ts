import { errorClassForStatus, parseRetryAfter, ScrapeError, toScrapeError } from './errors'
import { assertPublicUrl, blockedUrlReason, publicOnlyActive } from './ssrf'

export const USER_AGENT =
  'Mozilla/5.0 (compatible; HuntBot/1.0; +https://hunt.careers/bot) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130 Safari/537.36'

const MAX_BYTES = 15 * 1024 * 1024

export interface FetchOptions {
  method?: 'GET' | 'POST' | 'HEAD'
  body?: unknown
  headers?: Record<string, string>
  timeoutMs?: number
  /** In-process retries for network / 5xx errors. */
  retries?: number
  /** Rate-limit (429) waits before giving up. Defaults to the host's own setting. 0 fails at the first 429. */
  maxRateLimitRetries?: number
  /** Return non-2xx responses instead of throwing (used by verify-delist and probing). */
  allowHttpErrors?: boolean
  /**
   * The `ETag` the last full read returned. Sent as `If-None-Match`; a `304 Not Modified` then comes back as a normal
   * response (status 304, empty body) instead of an error, so the caller can skip the work.
   */
  ifNoneMatch?: string
}

export interface FetchResponse {
  status: number
  url: string
  body: string
  contentType: string
  /** The response's `ETag`, to send back as `ifNoneMatch` next time. */
  etag?: string
  /** Each `Set-Cookie` header the response carried, for callers that keep a session. */
  setCookie?: string[]
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

/** A 429 that asks for a short pause is waited out; a longer one is left to the scheduler. */
const MAX_INLINE_RETRY_AFTER_MS = 15_000

/**
 * Hosts that throttle the whole IP (not one company). Requests are serialized with a minimum gap, and a 429
 * with no useful Retry-After waits this long instead of retrying immediately.
 */
type PaceSpec = { minIntervalMs: number; on429Ms: number; max429Retries: number }
const HOST_PACE: Record<string, PaceSpec> = {
  'apply.workable.com': { minIntervalMs: 2_000, on429Ms: 30_000, max429Retries: 3 },
  // Every YC startup's jobs live on this one host (see `ats/yc.ts`), so hundreds of companies share it.
  'www.ycombinator.com': { minIntervalMs: 400, on429Ms: 30_000, max429Retries: 3 },
}
/**
 * Workday gives every employer its own hostname but throttles by client IP, so all of them share one pace. A big board
 * is hundreds of requests; without a backoff one 429 loses the whole crawl.
 */
const WORKDAY_PACE: PaceSpec = { minIntervalMs: 250, on429Ms: 20_000, max429Retries: 4 }

/** The pace for a host and the key hosts sharing that pace are serialized under. */
function paceFor(host: string): { key: string; spec: PaceSpec } | null {
  if (HOST_PACE[host]) return { key: host, spec: HOST_PACE[host] }
  if (host.endsWith('.myworkdayjobs.com')) return { key: 'myworkdayjobs.com', spec: WORKDAY_PACE }
  return null
}

interface HostGate {
  tail: Promise<void>
  nextAt: number
}
const hostGates = new Map<string, HostGate>()

function hostGate(host: string): HostGate {
  const existing = hostGates.get(host)
  if (existing) return existing
  const created: HostGate = { tail: Promise.resolve(), nextAt: 0 }
  hostGates.set(host, created)
  return created
}

/** How long to wait on a 429. Retry-After: 0 is not a delay; paced hosts then use their own backoff. */
export function retryWaitMs(retryAfterHeader: string | null | undefined, hostname: string): number | undefined {
  const asked = parseRetryAfter(retryAfterHeader)
  if (asked) return asked
  return paceFor(hostname)?.spec.on429Ms
}

/** Runs `fn` after earlier calls to this paced host have finished and the minimum gap has passed. */
async function paced<T>(host: string, spec: PaceSpec, fn: () => Promise<T>): Promise<T> {
  const gate = hostGate(host)
  let release!: () => void
  const prev = gate.tail
  gate.tail = new Promise<void>((resolve) => {
    release = resolve
  })
  await prev
  try {
    const wait = gate.nextAt - Date.now()
    if (wait > 0) await sleep(wait)
    try {
      const result = await fn()
      gate.nextAt = Date.now() + spec.minIntervalMs
      return result
    } catch (err) {
      const e = toScrapeError(err)
      gate.nextAt = Date.now() + (e.errorClass === 'blocked' && e.status === 429 ? spec.on429Ms : spec.minIntervalMs)
      throw err
    }
  } finally {
    release()
  }
}

/**
 * Workday (and Cloudflare in front of it) blocks datacenter IPs outright, whatever the pace. Set
 * WORKDAY_PROXY_URL (http://user:pass@host:port, ideally residential) to send only those hosts through a proxy.
 */
function proxyUrlFor(url: string): string | null {
  const proxy = process.env.WORKDAY_PROXY_URL
  if (!proxy) return null
  try {
    return new URL(url).hostname.endsWith('.myworkdayjobs.com') ? proxy : null
  } catch {
    return null
  }
}

const proxyAgents = new Map<string, unknown>()

async function proxiedFetch(proxy: string, url: string, init: RequestInit): Promise<Response> {
  const undici = await import('undici')
  let agent = proxyAgents.get(proxy)
  if (!agent) {
    agent = new undici.ProxyAgent(proxy)
    proxyAgents.set(proxy, agent)
  }
  return (await undici.fetch(url, { ...init, dispatcher: agent as import('undici').Dispatcher } as never)) as unknown as Response
}

async function readCapped(res: Response): Promise<string> {
  const reader = res.body?.getReader()
  if (!reader) return ''
  const decoder = new TextDecoder()
  let total = 0
  let out = ''
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    total += value.byteLength
    if (total > MAX_BYTES) {
      await reader.cancel()
      throw new ScrapeError('schema_invalid', `Response exceeded ${MAX_BYTES} bytes`)
    }
    out += decoder.decode(value, { stream: true })
  }
  return out + decoder.decode()
}

const MAX_REDIRECTS = 5

/**
 * Strict-mode request (see `withPublicOnly`): the address and every redirect hop are checked before it is fetched, so a
 * public page can't bounce us onto an internal address. Redirects are followed here instead of by `fetch`.
 */
async function fetchChecked(
  send: (url: string, init: RequestInit) => Promise<Response>,
  url: string,
  init: RequestInit,
): Promise<{ res: Response; finalUrl: string }> {
  let current = url
  let method = init.method
  let body = init.body
  for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
    await assertPublicUrl(current, { dns: true })
    const res = await send(current, { ...init, method, body, redirect: 'manual' })
    const location = res.headers.get('location')
    if (res.status >= 300 && res.status < 400 && location) {
      await res.body?.cancel().catch(() => undefined)
      current = new URL(location, current).toString()
      if (res.status === 303 || ((res.status === 301 || res.status === 302) && method === 'POST')) {
        method = 'GET'
        body = undefined
      }
      continue
    }
    return { res, finalUrl: current }
  }
  throw new ScrapeError('network', `Too many redirects from ${new URL(url).host}`)
}

export async function httpFetch(url: string, options: FetchOptions = {}): Promise<FetchResponse> {
  const retries = options.retries ?? 2
  const host = new URL(url).hostname
  // Never let the crawler reach loopback, private or internal hosts, whatever page pointed at them.
  const blocked = blockedUrlReason(url)
  if (blocked) throw new ScrapeError('config', `Refusing to fetch ${host}: ${blocked}`)
  const strict = publicOnlyActive()
  const pace = paceFor(host)
  const spec = pace?.spec
  const maxInlineWait = spec ? spec.on429Ms : MAX_INLINE_RETRY_AFTER_MS
  const max429 = options.maxRateLimitRetries ?? spec?.max429Retries ?? 1
  const proxy = proxyUrlFor(url)
  const doFetch = (u: string, init: RequestInit) => (proxy ? proxiedFetch(proxy, u, init) : fetch(u, init))

  const run = async () => {
    let attempt = 0
    let rateLimitTries = 0
    for (;;) {
      try {
        const isJsonBody = options.body !== undefined && typeof options.body !== 'string'
        const init: RequestInit = {
          method: options.method ?? (options.body !== undefined ? 'POST' : 'GET'),
          redirect: 'follow',
          // With `If-None-Match` set, `fetch` adds `Cache-Control: no-cache` by itself, which Lever's CDN answers with a
          // full 200 instead of a 304. Asking to revalidate sends `max-age=0` instead, which every board we checked honours.
          ...(options.ifNoneMatch ? { cache: 'no-cache' as const } : {}),
          headers: {
            'User-Agent': USER_AGENT,
            'Accept-Language': 'en-US,en;q=0.9',
            ...(isJsonBody ? { 'Content-Type': 'application/json' } : {}),
            ...(options.ifNoneMatch ? { 'If-None-Match': options.ifNoneMatch } : {}),
            ...options.headers,
          },
          body:
            options.body === undefined
              ? undefined
              : isJsonBody
                ? JSON.stringify(options.body)
                : (options.body as string),
          signal: AbortSignal.timeout(options.timeoutMs ?? 25_000),
        }
        const { res, finalUrl } = strict ? await fetchChecked(doFetch, url, init) : await doFetch(url, init).then((r) => ({ res: r, finalUrl: r.url || url }))
        const body = options.method === 'HEAD' ? '' : await readCapped(res)
        const response: FetchResponse = {
          status: res.status,
          url: finalUrl,
          body,
          contentType: res.headers.get('content-type') ?? '',
          setCookie: res.headers.getSetCookie?.() ?? [],
          etag: res.headers.get('etag') ?? undefined,
        }
        const notModified = res.status === 304 && !!options.ifNoneMatch
        if (!res.ok && !notModified && !options.allowHttpErrors) {
          const retryAfterMs = retryWaitMs(res.headers.get('retry-after'), host)
          if (res.status === 429 && retryAfterMs && retryAfterMs <= maxInlineWait && rateLimitTries < max429) {
            rateLimitTries += 1
            await sleep(retryAfterMs + Math.random() * 500)
            continue
          }
          throw new ScrapeError(
            errorClassForStatus(res.status, body.slice(0, 5000)),
            `HTTP ${res.status} from ${new URL(url).host}`,
            { status: res.status, retryAfterMs },
          )
        }
        return response
      } catch (err) {
        const scrapeError = toScrapeError(err)
        if (!scrapeError.retryable || attempt >= retries) throw scrapeError
        attempt += 1
        await sleep(1000 * 2 ** attempt + Math.random() * 500)
      }
    }
  }

  return pace ? paced(pace.key, pace.spec, run) : run()
}

export interface JsonResponse<T> {
  data: T
  raw: string
  etag?: string
  /** The server answered `304` to `ifNoneMatch`: `data` is empty and nothing changed since that ETag. */
  notModified?: boolean
}

export async function fetchJson<T = unknown>(url: string, options: FetchOptions = {}): Promise<JsonResponse<T>> {
  const res = await httpFetch(url, {
    ...options,
    headers: { Accept: 'application/json', ...options.headers },
  })
  if (res.status === 304 && options.ifNoneMatch) return { data: undefined as T, raw: '', etag: res.etag ?? options.ifNoneMatch, notModified: true }
  try {
    return { data: JSON.parse(res.body) as T, raw: res.body, etag: res.etag }
  } catch (err) {
    throw new ScrapeError('schema_invalid', `Expected JSON from ${new URL(url).host}`, { cause: err })
  }
}

export async function fetchHtml(url: string, options: FetchOptions = {}): Promise<FetchResponse> {
  return httpFetch(url, {
    ...options,
    headers: { Accept: 'text/html,application/xhtml+xml,*/*;q=0.8', ...options.headers },
  })
}

/** Runs `fn` over `items` with at most `limit` in flight. Never rejects; returns settled results. */
export async function mapLimit<T, R>(
  items: readonly T[],
  limit: number,
  fn: (item: T, index: number) => Promise<R>,
): Promise<PromiseSettledResult<R>[]> {
  const results: PromiseSettledResult<R>[] = new Array(items.length)
  let next = 0
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const i = next++
      try {
        results[i] = { status: 'fulfilled', value: await fn(items[i], i) }
      } catch (reason) {
        results[i] = { status: 'rejected', reason }
      }
    }
  })
  await Promise.all(workers)
  return results
}
