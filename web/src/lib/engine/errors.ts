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

  constructor(errorClass: ErrorClass, message: string, options?: { status?: number; cause?: unknown }) {
    super(message, { cause: options?.cause })
    this.name = 'ScrapeError'
    this.errorClass = errorClass
    this.status = options?.status
  }

  get retryable(): boolean {
    return RETRYABLE.has(this.errorClass)
  }
}

export function isRetryableClass(errorClass: ErrorClass): boolean {
  return RETRYABLE.has(errorClass)
}

export function errorClassForStatus(status: number, body = ''): ErrorClass {
  if (status === 429) return 'blocked'
  if (status === 403 && /cloudflare|captcha|access denied|attention required|bot/i.test(body)) return 'blocked'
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
