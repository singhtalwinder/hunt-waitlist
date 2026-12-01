import { errorClassForStatus, parseRetryAfter, ScrapeError, toScrapeError } from './errors'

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
  /** Return non-2xx responses instead of throwing (used by verify-delist and probing). */
  allowHttpErrors?: boolean
}

export interface FetchResponse {
  status: number
  url: string
  body: string
  contentType: string
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

/** A 429 that asks for a short pause is waited out once; a longer one is left to the scheduler. */
const MAX_INLINE_RETRY_AFTER_MS = 15_000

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

export async function httpFetch(url: string, options: FetchOptions = {}): Promise<FetchResponse> {
  const retries = options.retries ?? 2
  let attempt = 0
  let waitedOutRateLimit = false
  const proxy = proxyUrlFor(url)
  const doFetch = (u: string, init: RequestInit) => (proxy ? proxiedFetch(proxy, u, init) : fetch(u, init))
  for (;;) {
    try {
      const isJsonBody = options.body !== undefined && typeof options.body !== 'string'
      const res = await doFetch(url, {
        method: options.method ?? (options.body !== undefined ? 'POST' : 'GET'),
        redirect: 'follow',
        headers: {
          'User-Agent': USER_AGENT,
          'Accept-Language': 'en-US,en;q=0.9',
          ...(isJsonBody ? { 'Content-Type': 'application/json' } : {}),
          ...options.headers,
        },
        body:
          options.body === undefined
            ? undefined
            : isJsonBody
              ? JSON.stringify(options.body)
              : (options.body as string),
        signal: AbortSignal.timeout(options.timeoutMs ?? 25_000),
      })
      const body = options.method === 'HEAD' ? '' : await readCapped(res)
      const response: FetchResponse = {
        status: res.status,
        url: res.url || url,
        body,
        contentType: res.headers.get('content-type') ?? '',
      }
      if (!res.ok && !options.allowHttpErrors) {
        const retryAfterMs = parseRetryAfter(res.headers.get('retry-after'))
        if (res.status === 429 && !waitedOutRateLimit && retryAfterMs !== undefined && retryAfterMs <= MAX_INLINE_RETRY_AFTER_MS) {
          waitedOutRateLimit = true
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

export async function fetchJson<T = unknown>(url: string, options: FetchOptions = {}): Promise<{ data: T; raw: string }> {
  const res = await httpFetch(url, {
    ...options,
    headers: { Accept: 'application/json', ...options.headers },
  })
  try {
    return { data: JSON.parse(res.body) as T, raw: res.body }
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
