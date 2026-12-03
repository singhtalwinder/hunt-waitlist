export const ERROR_CLASSES = [
  'network',
  'http_4xx',
  'http_5xx',
  'blocked',
  'parse_empty',
  'schema_invalid',
  'sanity_drop',
  'config',
  'unknown',
] as const

export type ErrorClass = (typeof ERROR_CLASSES)[number]

const RETRYABLE: ReadonlySet<ErrorClass> = new Set(['network', 'http_5xx'])

export class ScrapeError extends Error {
  readonly errorClass: ErrorClass
  readonly status?: number
  /** How long the site asked us to wait (Retry-After), when it said. */
  readonly retryAfterMs?: number

  constructor(
    errorClass: ErrorClass,
    message: string,
    options?: { status?: number; cause?: unknown; retryAfterMs?: number },
  ) {
    super(message, { cause: options?.cause })
    this.name = 'ScrapeError'
    this.errorClass = errorClass
    this.status = options?.status
    this.retryAfterMs = options?.retryAfterMs
  }

  get retryable(): boolean {
    return RETRYABLE.has(this.errorClass)
  }
}

export function isRetryableClass(errorClass: ErrorClass): boolean {
  return RETRYABLE.has(errorClass)
}

/** Bot-wall wording from Cloudflare, Akamai and Workday's own WAF ("Your request has been blocked"). */
const BLOCK_PAGE = /cloudflare|captcha|access denied|attention required|bot|request has been blocked|support id/i

/** Parses a Retry-After header (seconds or an HTTP date) into milliseconds. `0` means "no useful wait". */
export function parseRetryAfter(value: string | null | undefined, now = Date.now()): number | undefined {
  if (!value) return undefined
  const seconds = Number(value)
  if (Number.isFinite(seconds)) return seconds > 0 ? seconds * 1000 : undefined
  const at = Date.parse(value)
  return Number.isNaN(at) ? undefined : Math.max(0, at - now)
}

export function errorClassForStatus(status: number, body = ''): ErrorClass {
  if (status === 429) return 'blocked'
  if (status === 403 && BLOCK_PAGE.test(body)) return 'blocked'
  if (status >= 500) return 'http_5xx'
  return 'http_4xx'
}

/** Normalises anything thrown during a scrape into a ScrapeError. */
export function toScrapeError(err: unknown): ScrapeError {
  if (err instanceof ScrapeError) return err
  const e = err as { name?: string; message?: string; code?: string; cause?: { code?: string } }
  const message = e?.message ?? String(err)
  const code = e?.code ?? e?.cause?.code
  if (e?.name === 'TimeoutError' || e?.name === 'AbortError') {
    return new ScrapeError('network', `Timed out: ${message}`, { cause: err })
  }
  if (code === 'ENOTFOUND') {
    return new ScrapeError('config', `DNS lookup failed: ${message}`, { cause: err })
  }
  if (
    code === 'EAI_AGAIN' ||
    code === 'ECONNRESET' ||
    code === 'ECONNREFUSED' ||
    code === 'ETIMEDOUT' ||
    code === 'UND_ERR_SOCKET' ||
    code === 'UND_ERR_CONNECT_TIMEOUT' ||
    /fetch failed|socket hang up|network/i.test(message)
  ) {
    return new ScrapeError('network', message, { cause: err })
  }
  if (err instanceof SyntaxError) {
    return new ScrapeError('schema_invalid', `Unparseable response: ${message}`, { cause: err })
  }
  return new ScrapeError('unknown', message, { cause: err })
}
