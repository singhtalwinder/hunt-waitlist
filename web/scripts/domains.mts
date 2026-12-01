/**
 * Find and fix companies whose stored domain belongs to someone else (Cohere → coherentmarketinsights.com). Seeding
 * guessed domains from names; every fact we read from a wrong site is about the wrong company.
 *
 *   npm run domains -- audit
 *       Flags every active company whose domain does not look like its name or ATS board, or whose facts came back
 *       uncertain. Writes scripts/gold/domain-audit.json. No model calls, nothing saved.
 *   npm run domains -- verify [--limit N] [--concurrency N] [--write]
 *       Asks a search-grounded model for each flagged company's official website, checks the answer loads, and (with
 *       --write) replaces the domain. Old values go to scripts/gold/domain-fixes.json so it can be reverted. Fixed
 *       companies get their facts cleared so `npm run facts -- companies --redo` re-reads them from the right site.
 */
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs'
import { lookup as dnsLookup } from 'node:dns/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { generateText } from 'ai'
import { google } from '@ai-sdk/google'
import { fastModel, fastModelId } from '../src/lib/ai/models'
import { atsSlug, labelMatches } from '../src/lib/engine/facts/domain-check'
import { fetchHtml, mapLimit } from '../src/lib/engine/http'
import { rootDomain } from '../src/lib/engine/text'
import { createServiceClient } from '../src/lib/supabase/service'

const db = createServiceClient()
const args = process.argv.slice(2)
const command = args[0]
const flag = (name: string) => args.includes(`--${name}`)
const num = (name: string, fallback: number) => {
  const i = args.indexOf(`--${name}`)
  return i >= 0 && args[i + 1] ? Number(args[i + 1]) : fallback
}
const GOLD = join(dirname(fileURLToPath(import.meta.url)), 'gold')
const AUDIT = join(GOLD, 'domain-audit.json')
const FIXES = join(GOLD, 'domain-fixes.json')
const DUPES = join(GOLD, 'domain-duplicates.json')

interface Flagged {
  id: string
  name: string
  domain: string
  slug: string | null
  jobUrl: string | null
  confidence: string | null
  discoveredFrom: string
  labelOk: boolean
  reason: string
}

const shortError = (err: unknown) => String((err as { message?: string })?.message ?? err).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').slice(0, 140)

async function withRetry<T>(run: () => PromiseLike<{ data: T; error: unknown }>): Promise<T> {
  for (let attempt = 0; ; attempt += 1) {
    const { data, error } = await run()
    if (!error) return data
    if (attempt >= 5) throw new Error(shortError(error))
    await new Promise((r) => setTimeout(r, 8000 * (attempt + 1)))
  }
}

async function audit() {
  const rows: { id: string; name: string; domain: string; facts_confidence: string | null; discovered_from: string }[] = []
  for (let from = 0; ; from += 1000) {
    const page = await withRetry(() => db.from('companies').select('id, name, domain, facts_confidence, discovered_from').eq('status', 'active').order('id').range(from, from + 999))
    rows.push(...(page ?? []))
    if ((page ?? []).length < 1000) break
  }
  console.log(`${rows.length} active companies`)

  const out: Flagged[] = []
  let labelOk = 0
  await mapLimit(rows, 8, async (c) => {
    const job = await withRetry(() => db.from('jobs').select('url').eq('company_id', c.id).limit(1))
    const jobUrl = job?.[0]?.url ?? null
    const slug = atsSlug(jobUrl)
    const ok = labelMatches([c.name, slug], c.domain)
    if (ok) labelOk += 1
    const uncertain = c.facts_confidence === 'low' || c.facts_confidence === 'medium'
    // YC publishes the website itself, so a label mismatch there is a rebrand (Anysphere → cursor.com) rather than a bad guess.
    const trusted = c.discovered_from === 'yc' && ok
    if (!ok || (uncertain && !trusted)) {
      out.push({ id: c.id, name: c.name, domain: c.domain, slug, jobUrl, confidence: c.facts_confidence, discoveredFrom: c.discovered_from, labelOk: ok, reason: !ok ? (uncertain ? 'name≠domain, uncertain facts' : 'name≠domain') : 'uncertain facts' })
    }
  })
  mkdirSync(GOLD, { recursive: true })
  writeFileSync(AUDIT, JSON.stringify(out, null, 1))

  const by = (f: (x: Flagged) => string) => {
    const m = new Map<string, number>()
    for (const x of out) m.set(f(x), (m.get(f(x)) ?? 0) + 1)
    return [...m.entries()].map(([k, n]) => `${k} ${n}`).join(' · ')
  }
  console.log(`name matches domain: ${labelOk}/${rows.length}`)
  console.log(`flagged for verification: ${out.length}`)
  console.log(`  by reason: ${by((x) => x.reason)}`)
  console.log(`  by source: ${by((x) => x.discoveredFrom)}`)
  console.log(`  by confidence: ${by((x) => x.confidence ?? 'none')}`)
  console.log(`wrote ${AUDIT}`)
  for (const x of out.filter((f) => !f.labelOk).slice(0, 25)) console.log(`  ${x.name.padEnd(28).slice(0, 28)} ${x.domain.padEnd(30)} ${x.slug ?? ''}`)
}

const ANSWER = /^DOMAIN:\s*(\S+)/im

/** Asks a search-grounded model for the company's own website. Returns null when it cannot tell. */
async function lookup(c: Flagged, titles: string[]): Promise<{ domain: string | null; same: boolean; raw: string }> {
  const { text } = await generateText({
    model: fastModel(),
    temperature: 0,
    maxRetries: 1,
    tools: { google_search: google.tools.googleSearch({}) },
    providerOptions: { google: { thinkingConfig: { thinkingLevel: 'minimal' } } },
    prompt: [
      `Find the official company website for the employer below. It currently has the website "${c.domain}", which may be wrong: automated matching sometimes picked an unrelated company with a similar name.`,
      `Company name: ${c.name}`,
      c.slug ? `Its job board is named "${c.slug}" (${c.jobUrl}).` : c.jobUrl ? `A job posting: ${c.jobUrl}` : '',
      titles.length ? `It is hiring for: ${titles.slice(0, 8).join('; ')}` : '',
      '',
      `Search the web. Reply with exactly one line and nothing else:`,
      `DOMAIN: <the company's own main website domain, e.g. example.com>`,
      `or DOMAIN: UNKNOWN if you cannot identify it with confidence. Never answer with a job board, social network, directory or news site.`,
    ]
      .filter(Boolean)
      .join('\n'),
  })
  const m = text.match(ANSWER)
  const answer = m?.[1].replace(/^https?:\/\//, '').replace(/[/,.;)]+$/, '').toLowerCase()
  if (!answer || answer === 'unknown') return { domain: null, same: false, raw: text.trim().slice(0, 120) }
  const root = rootDomain(answer)
  return { domain: root, same: root === c.domain, raw: text.trim().slice(0, 120) }
}

const BAD_HOSTS = /(^|\.)(linkedin\.com|facebook\.com|twitter\.com|x\.com|instagram\.com|crunchbase\.com|wikipedia\.org|glassdoor\.com|indeed\.com|ziprecruiter\.com|github\.com|youtube\.com|greenhouse\.io|lever\.co|ashbyhq\.com|workable\.com|smartrecruiters\.com|bamboohr\.com|myworkdayjobs\.com|zoominfo\.com|pitchbook\.com|bloomberg\.com|reuters\.com)$/i

/** A replacement has to be a real, reachable site. */
async function reachable(domain: string): Promise<boolean> {
  try {
    const res = await fetchHtml(`https://${domain}`, { retries: 0, timeoutMs: 10_000 })
    if (res.body.length > 200) return true
  } catch {
    // Many real sites refuse our fetch; a domain that resolves in DNS is enough.
  }
  return dnsLookup(domain).then(() => true, () => false)
}

async function verify() {
  if (!existsSync(AUDIT)) throw new Error('Run `npm run domains -- audit` first.')
  let todo: Flagged[] = JSON.parse(readFileSync(AUDIT, 'utf8'))
  const done = new Set<string>((existsSync(FIXES) ? (JSON.parse(readFileSync(FIXES, 'utf8')) as { id: string }[]) : []).map((f) => f.id))
  todo = todo.filter((c) => !done.has(c.id)).slice(0, num('limit', todo.length))
  console.log(`${todo.length} flagged companies · ${fastModelId()} + Google Search · ${flag('write') ? 'WRITING' : 'dry run'}\n`)

  const fixes: { id: string; name: string; from: string; to: string }[] = existsSync(FIXES) ? JSON.parse(readFileSync(FIXES, 'utf8')) : []
  const tally = { same: 0, changed: 0, unknown: 0, unreachable: 0, taken: 0, failed: 0 }
  const lines: string[] = []
  const dupes: Record<string, unknown>[] = []

  let quotaErrors = 0
  await mapLimit(todo, num('concurrency', 6), async (c) => {
    if (quotaErrors >= 3) return
    try {
      const titles = (await withRetry(() => db.from('jobs').select('title').eq('company_id', c.id).eq('status', 'active').limit(8)))?.map((j) => j.title) ?? []
      const r = await lookup(c, titles)
      if (!r.domain) {
        tally.unknown += 1
        lines.push(`? ${c.name.padEnd(26).slice(0, 26)} ${c.domain.padEnd(28)} (unknown)`)
        return
      }
      if (r.same) {
        tally.same += 1
        return
      }
      // A search-confirmed domain whose name matches the company is trusted even if the site blocks our fetch.
      if (BAD_HOSTS.test(r.domain) || !(labelMatches([c.name, c.slug], r.domain) || (await reachable(r.domain)))) {
        tally.unreachable += 1
        lines.push(`! ${c.name.padEnd(26).slice(0, 26)} ${c.domain.padEnd(28)} → ${r.domain} (rejected)`)
        return
      }
      const taken = await withRetry(() => db.from('companies').select('id, name, status, active_job_count').eq('domain', r.domain!).neq('id', c.id).limit(1))
      if (taken?.length) {
        tally.taken += 1
        const { data: own } = await db.from('companies').select('status, active_job_count').eq('id', c.id).single()
        dupes.push({ wrongId: c.id, wrongName: c.name, wrongDomain: c.domain, wrongStatus: own?.status, wrongJobs: own?.active_job_count, rightId: taken[0].id, rightName: taken[0].name, rightDomain: r.domain, rightStatus: taken[0].status, rightJobs: taken[0].active_job_count })
        lines.push(`= ${c.name.padEnd(26).slice(0, 26)} ${c.domain.padEnd(28)} → ${r.domain} (already ${taken[0].name})`)
        return
      }
      tally.changed += 1
      lines.push(`✓ ${c.name.padEnd(26).slice(0, 26)} ${c.domain.padEnd(28)} → ${r.domain}`)
      if (flag('write')) {
        await withRetry(() =>
          db
            .from('companies')
            .update({ domain: r.domain!, website: `https://${r.domain}`, logo_url: null, facts_confidence: null, facts_at: null })
            .eq('id', c.id)
            .select('id'),
        )
        fixes.push({ id: c.id, name: c.name, from: c.domain, to: r.domain })
        writeFileSync(FIXES, JSON.stringify(fixes, null, 1))
      }
    } catch (err) {
      tally.failed += 1
      // Out of search quota: every remaining lookup would fail the same way after three slow retries, so stop.
      if (/quota|RESOURCE_EXHAUSTED|429/i.test(String(err))) quotaErrors += 1
      lines.push(`x ${c.name}: ${shortError(err)}`)
    }
  })

  console.log(lines.sort().join('\n'))
  if (dupes.length) writeFileSync(DUPES, JSON.stringify(dupes, null, 1))
  console.log(`\nunchanged ${tally.same} · changed ${tally.changed} · unknown ${tally.unknown} · rejected ${tally.unreachable} · already tracked ${tally.taken} · failed ${tally.failed}`)
  if (flag('write') && tally.changed) console.log('\nNext: `npm run facts -- companies --all --write` re-reads the fixed companies (their facts were cleared).')
}

/**
 * Resolves the companies whose correct domain is already held by another row. By construction one side of each pair has
 * no jobs: if the wrong-domain row has jobs it takes over the right domain and the empty holder is deleted (a copy is
 * saved first); if it has none it is a junk duplicate and is rejected.
 */
async function dedupe() {
  if (!existsSync(DUPES)) throw new Error('No scripts/gold/domain-duplicates.json: run `verify` first.')
  type Pair = { wrongId: string; wrongName: string; wrongDomain: string; rightId: string; rightName: string; rightDomain: string }
  const pairs: Pair[] = JSON.parse(readFileSync(DUPES, 'utf8'))
  const backups: unknown[] = []
  const log: string[] = []
  let swapped = 0
  let rejected = 0
  let skipped = 0
  for (const p of pairs) {
    const { count: wrongJobs } = await db.from('jobs').select('id', { count: 'exact', head: true }).eq('company_id', p.wrongId)
    const { count: rightJobs } = await db.from('jobs').select('id', { count: 'exact', head: true }).eq('company_id', p.rightId)
    if ((wrongJobs ?? 0) > 0 && (rightJobs ?? 0) > 0) {
      skipped += 1
      log.push(`skip   ${p.wrongName} / ${p.rightName}: both have jobs`)
    } else if ((wrongJobs ?? 0) > 0) {
      const { data: holder } = await db.from('companies').select('*').eq('id', p.rightId).single()
      backups.push(holder)
      if (flag('write')) {
        await withRetry(() => db.from('companies').delete().eq('id', p.rightId).select('id'))
        await withRetry(() =>
          db.from('companies').update({ domain: p.rightDomain, website: `https://${p.rightDomain}`, logo_url: null, facts_confidence: null, facts_at: null }).eq('id', p.wrongId).select('id'),
        )
      }
      swapped += 1
      log.push(`swap   ${p.wrongName.padEnd(26).slice(0, 26)} ${p.wrongDomain.padEnd(28)} → ${p.rightDomain} (empty duplicate "${p.rightName}" removed)`)
    } else {
      if (flag('write')) {
        await withRetry(() => db.from('companies').update({ status: 'rejected', review_reason: `wrong domain; duplicate of ${p.rightName} (${p.rightDomain})` }).eq('id', p.wrongId).select('id'))
      }
      rejected += 1
      log.push(`reject ${p.wrongName.padEnd(26).slice(0, 26)} ${p.wrongDomain.padEnd(28)} (duplicate of ${p.rightName}, ${p.rightDomain})`)
    }
  }
  if (flag('write') && backups.length) writeFileSync(join(GOLD, 'domain-removed-companies.json'), JSON.stringify(backups, null, 1))
  console.log(log.join('\n'))
  console.log(`\nswapped ${swapped} · rejected ${rejected} · skipped ${skipped} · ${flag('write') ? 'WRITTEN' : 'dry run'}`)
}

if (command === 'audit') await audit()
else if (command === 'dedupe') await dedupe()
else if (command === 'verify') await verify()
else console.log('usage: npm run domains -- audit | verify | dedupe [--limit N] [--concurrency N] [--write]')
