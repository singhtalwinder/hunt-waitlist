/**
 * Triage for candidates parked as "No readable job source": why can't we read their careers page?
 *
 *   npx tsx --env-file=.env.local scripts/triage-unreadable.mts [--limit 150] [--browser] [--seed 1] [--out /tmp/unread/triage.json]
 *
 * Reads the careers URL stored in each company's review_reason, fetches it (and renders it when --browser), and
 * buckets what it finds: an ATS we have no adapter for, JavaScript-only content, blocked, jobs in plain links, etc.
 */
import * as cheerio from 'cheerio'
import { writeFileSync } from 'node:fs'
import { closeBrowser, renderPage } from '../src/lib/engine/browser'
import { findAtsFingerprints } from '../src/lib/engine/ats/fingerprint'
import { saysNoOpenings, visibleText } from '../src/lib/engine/discovery/diagnose'
import { extractHtmlJobs } from '../src/lib/engine/extract/html'
import { extractJsonLdJobs } from '../src/lib/engine/extract/jsonld'
import { fetchHtml, mapLimit } from '../src/lib/engine/http'
import { rootDomain } from '../src/lib/engine/text'
import { createServiceClient } from '../src/lib/supabase/service'

const args = process.argv.slice(2)
const option = (n: string) => {
  const i = args.indexOf(`--${n}`)
  return i >= 0 ? args[i + 1] : undefined
}
const limit = args.includes('--all') ? Infinity : Number(option('limit') ?? 150)
const concurrency = Number(option('concurrency') ?? 8)
const useBrowser = args.includes('--browser')
const out = option('out') ?? '/tmp/unread/triage.json'

function rng(seed: number) {
  let s = seed
  return () => (s = (s * 1664525 + 1013904223) % 4294967296) / 4294967296
}

const CAREERS_HOST = /(career|job|apply|recruit|vacanc|talent|position|hire|hiring|employ|work)/i

function signals(html: string, url: string, frameUrls: string[] = []) {
  const $ = cheerio.load(html)
  const own = rootDomain(url)
  const text = visibleText(html)
  const external = new Map<string, number>()
  const note = (href: string | undefined, force = false) => {
    if (!href) return
    try {
      const u = new URL(href, url)
      const d = rootDomain(u.href)
      if (!d || d === own) return
      if (force || CAREERS_HOST.test(u.hostname) || CAREERS_HOST.test(u.pathname)) external.set(u.hostname, (external.get(u.hostname) ?? 0) + 1)
    } catch {
      /* ignore */
    }
  }
  $('a[href]').each((_, e) => note($(e).attr('href')))
  $('iframe[src]').each((_, e) => note($(e).attr('src'), true))
  $('script[src]').each((_, e) => note($(e).attr('src')))
  for (const f of frameUrls) note(f)
  const fingerprints = findAtsFingerprints([url, ...frameUrls, html].join('\n')).map((f) => `${f.method}:${f.slug}`)
  const jsonLd = extractJsonLdJobs(html, url).length
  const htmlJobs = extractHtmlJobs(html, url).length
  const sameLinks = $('a[href]').filter((_, e) => {
    try {
      return rootDomain(new URL($(e).attr('href')!, url).href) === own
    } catch {
      return false
    }
  }).length
  return {
    textLen: text.length,
    fingerprints,
    jsonLd,
    htmlJobs,
    sameLinks,
    external: [...external.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([h]) => h),
    noOpenings: saysNoOpenings(html),
    spa: /id="(root|app|__next|__nuxt|app-root)"/.test(html) || /<noscript[^>]*>[^<]*(enable javascript|requires javascript)/i.test(html),
    blocked: /(cf-browser-verification|just a moment|attention required|captcha|access denied|are you a robot|px-captcha|incapsula)/i.test(html.slice(0, 20000)),
    title: ($('title').first().text() || '').trim().slice(0, 80),
  }
}

async function main() {
  const db = createServiceClient()
  const rows: { id: string; name: string; domain: string; careers_url: string | null; review_reason: string | null; region: string }[] = []
  for (let from = 0; ; from += 1000) {
    const { data, error } = await db
      .from('companies')
      .select('id, name, domain, careers_url, review_reason, region')
      .eq('status', 'candidate')
      .not('evaluated_at', 'is', null)
      .or('review_reason.like.No readable job source*,review_reason.like.Careers page found*')
      .order('id')
      .range(from, from + 999)
    if (error) throw error
    rows.push(...data)
    if (data.length < 1000) break
  }
  const rand = rng(Number(option('seed') ?? 1))
  const sample = [...rows].sort(() => rand() - 0.5).slice(0, limit)
  console.log(`pool ${rows.length}, sampling ${sample.length}`)

  let done = 0
  const results = await mapLimit(sample, concurrency, async (c) => {
    const url = c.review_reason?.match(/ - (https?:\/\/\S+)\s*$/)?.[1] ?? c.careers_url
    const rec: Record<string, unknown> = { domain: c.domain, region: c.region, url }
    // One hung host must not hold the whole batch: give up on a company after a hard deadline.
    const deadline = new Promise<never>((_, reject) => setTimeout(() => reject(new Error('deadline')), useBrowser ? 60_000 : 25_000).unref())
    const finish = (r: Record<string, unknown>) => {
      if (++done % 250 === 0) console.log(`done ${done}/${sample.length}`)
      return r
    }
    if (!url) return finish({ ...rec, bucket: 'no-url' })
    try {
      return finish(await Promise.race([probe(rec, url), deadline]))
    } catch {
      return finish({ ...rec, deadline: true })
    }
  })
  async function probe(rec: Record<string, unknown>, url: string) {
    try {
      const page = await fetchHtml(url, { retries: 0, timeoutMs: 15_000 })
      rec.plain = { status: page.status, ...signals(page.body, page.url) }
    } catch (e) {
      rec.plainError = String((e as Error).message).slice(0, 100)
    }
    if (useBrowser) {
      try {
        const r = await renderPage(url, { timeoutMs: 25_000 })
        rec.rendered = { status: r.status, truncated: r.truncated, frames: r.frameUrls.length, ...signals(r.html, r.finalUrl, r.frameUrls) }
      } catch (e) {
        rec.renderError = String((e as Error).message).slice(0, 100)
      }
    }
    return rec
  }
  const flat = results.map((r) => (r.status === 'fulfilled' ? r.value : { error: String(r.reason) }))
  writeFileSync(out, JSON.stringify(flat, null, 1))
  console.log('wrote', out)
  await closeBrowser()
}

main().then(
  () => process.exit(0),
  (e) => {
    console.error(e)
    process.exit(1)
  },
)
