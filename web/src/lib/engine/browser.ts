import type { Browser } from 'playwright'
import { ScrapeError, toScrapeError } from './errors'
import { USER_AGENT } from './http'
import { assertPublicUrl, publicOnlyActive } from './ssrf'

export interface RenderedPage {
  html: string
  finalUrl: string
  frameUrls: string[]
  status: number | null
  /** True when a "load more" control was still visible after expanding. */
  truncated: boolean
}

let browserPromise: Promise<Browser> | null = null

async function getBrowser(): Promise<Browser> {
  if (!browserPromise) {
    browserPromise = import('playwright').then(({ chromium }) =>
      chromium.launch({ headless: true, args: ['--disable-dev-shm-usage', '--no-sandbox'] }),
    )
    browserPromise.catch(() => {
      browserPromise = null
    })
  }
  return browserPromise
}

export async function closeBrowser(): Promise<void> {
  if (!browserPromise) return
  const browser = await browserPromise.catch(() => null)
  browserPromise = null
  await browser?.close().catch(() => undefined)
}

const LOAD_MORE = /^(load more|show more|view more|see more|more jobs|show all|view all|see all)( jobs| positions| roles| openings)?$/i

/** Renders in flight at once. Each is a full page in Chromium; unbounded parallel callers would exhaust memory. */
const MAX_CONCURRENT_RENDERS = 3
let activeRenders = 0
const waiting: (() => void)[] = []

async function withRenderSlot<T>(fn: () => Promise<T>): Promise<T> {
  if (activeRenders >= MAX_CONCURRENT_RENDERS) await new Promise<void>((resolve) => waiting.push(resolve))
  activeRenders += 1
  try {
    return await fn()
  } finally {
    activeRenders -= 1
    waiting.shift()?.()
  }
}

/** Renders a page in headless Chromium, expanding "load more" lists a few times. */
export function renderPage(url: string, options: { timeoutMs?: number } = {}): Promise<RenderedPage> {
  return withRenderSlot(() => renderPageNow(url, options))
}

async function renderPageNow(url: string, options: { timeoutMs?: number }): Promise<RenderedPage> {
  const timeoutMs = options.timeoutMs ?? 30_000
  const browser = await getBrowser()
  const context = await browser.newContext({ userAgent: USER_AGENT, locale: 'en-US', viewport: { width: 1366, height: 900 } })
  try {
    // Pages can ask the browser for anything, so every request is checked: nothing on a private or internal address
    // loads (and in strict mode, see `withPublicOnly`, a name that resolves to one doesn't either).
    const strict = publicOnlyActive()
    await context.route('**/*', async (route) => {
      const request = route.request()
      if (['image', 'media', 'font'].includes(request.resourceType())) return route.abort()
      if (/^https?:/i.test(request.url())) {
        const allowed = await assertPublicUrl(request.url(), { dns: strict }).then(
          () => true,
          () => false,
        )
        if (!allowed) return route.abort('blockedbyclient')
      }
      return route.continue()
    })
    const page = await context.newPage()
    const response = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: timeoutMs })
    const status = response?.status() ?? null
    if (status && status >= 400) {
      throw new ScrapeError(status >= 500 ? 'http_5xx' : status === 403 || status === 429 ? 'blocked' : 'http_4xx', `HTTP ${status} rendering ${url}`, { status })
    }
    await page.waitForLoadState('networkidle', { timeout: 10_000 }).catch(() => undefined)

    let truncated = false
    for (let i = 0; i < 5; i++) {
      const button = page.getByRole('button', { name: LOAD_MORE }).or(page.getByRole('link', { name: LOAD_MORE })).first()
      if (!(await button.isVisible().catch(() => false))) {
        truncated = false
        break
      }
      truncated = true
      await button.click({ timeout: 5_000 }).catch(() => undefined)
      await page.waitForLoadState('networkidle', { timeout: 6_000 }).catch(() => undefined)
    }

    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight)).catch(() => undefined)
    await page.waitForTimeout(800)

    return {
      html: await page.content(),
      finalUrl: page.url(),
      frameUrls: page.frames().map((f) => f.url()).filter((u) => u.startsWith('http')),
      status,
      truncated,
    }
  } catch (err) {
    throw toScrapeError(err)
  } finally {
    await context.close().catch(() => undefined)
  }
}
