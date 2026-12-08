/**
 * Compare versions of the matching rules on real users without changing anything they have been shown.
 *
 *   npm run match:preview -- before            run the current code, save /tmp/matchreview/preview_before.json
 *   npm run match:preview -- after             run it again (after a change), save preview_after.json
 *   npm run match:preview -- before --only ruham88,davenewman
 *
 * For each onboarded candidate (minus EXCLUDE_EMAILS) it records two things, both read-only on `matches`:
 *   fresh    what the next run would produce (nearest jobs they have no match for yet).
 *   replay   a fixed sample of the jobs they were already shown (strong and stretch), put through the rules and the
 *            judge again. The sample is drawn once and kept in replay-set.json so before and after see the same jobs.
 * Posting reads are cached in `job_facts` as in a normal run. Nothing is written to matches, candidates or analytics.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { selectAll } from '../src/lib/db/paginate'
import { mapLimit } from '../src/lib/engine/http'
import { previewMatches } from '../src/lib/match/preview'
import { createServiceClient } from '../src/lib/supabase/service'

const DIR = process.env.MATCH_REVIEW_DIR ?? '/tmp/matchreview'
const EXCLUDE_EMAILS = new Set((process.env.EXCLUDE_EMAILS ?? 'tal@hunt.careers,talwinder2295@gmail.com,talwinder@dilivrit.com,agent-test-admin@hunt.careers').split(','))
const label = process.argv[2]
if (!label) throw new Error('usage: match-preview.mts <label> [--only slug,slug]')
const onlyArg = process.argv.indexOf('--only')
const only = onlyArg > 0 ? new Set(process.argv[onlyArg + 1].split(',')) : null

const db = createServiceClient()
const { data: users } = await db.auth.admin.listUsers({ perPage: 1000 })
const email = new Map(users.users.map((u) => [u.id, u.email!]))
const { data: cands } = await db.from('candidates').select('id, user_id, onboarding_completed_at')
const targets = (cands ?? [])
  .filter((c) => c.onboarding_completed_at && !EXCLUDE_EMAILS.has(email.get(c.user_id)!))
  .map((c) => ({ id: c.id, slug: email.get(c.user_id)!.split('@')[0] }))
  .filter((t) => !only || only.has(t.slug))

const setFile = `${DIR}/replay-set.json`
const replaySet: Record<string, { jobIds: string[]; stored: Record<string, { verdict: string; score: number; state: string }> }> = existsSync(setFile) ? JSON.parse(readFileSync(setFile, 'utf8')) : {}

let seed = 7
const rnd = () => ((seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296)
const sample = <T,>(xs: T[], n: number) => [...xs].sort(() => rnd() - 0.5).slice(0, n)

const outFile = `${DIR}/preview_${label}.json`
// A run limited with --only adds to what an earlier run saved instead of replacing it.
const out: Record<string, unknown> = only && existsSync(outFile) ? JSON.parse(readFileSync(outFile, 'utf8')) : {}
await mapLimit(targets, 3, async (t) => {
  if (!replaySet[t.slug]) {
    const rows = await selectAll<{ job_id: string; verdict: string; score: number; state: string }>(
      (from, to) => db.from('matches').select('job_id, verdict, score, state').eq('candidate_id', t.id).neq('verdict', 'skip').order('id').range(from, to) as never,
      20_000,
    )
    const picked = [...sample(rows.filter((r) => r.verdict === 'strong'), 100), ...sample(rows.filter((r) => r.verdict === 'stretch'), 50)]
    replaySet[t.slug] = { jobIds: picked.map((r) => r.job_id), stored: Object.fromEntries(picked.map((r) => [r.job_id, { verdict: r.verdict, score: r.score, state: r.state }])) }
  }
  const started = Date.now()
  const fresh = await previewMatches(db, t.id, { mode: 'fresh' })
  const replay = await previewMatches(db, t.id, { mode: 'replay', jobIds: replaySet[t.slug].jobIds })
  const count = (rows: { verdict: string }[], v: string) => rows.filter((r) => r.verdict === v).length
  console.log(
    `${t.slug.padEnd(20)} fresh strong/stretch/skip ${count(fresh.rows, 'strong')}/${count(fresh.rows, 'stretch')}/${count(fresh.rows, 'skip')} of ${fresh.rows.length} · replay of ${replaySet[t.slug].jobIds.length}: strong/stretch/skip ${count(replay.rows, 'strong')}/${count(replay.rows, 'stretch')}/${count(replay.rows, 'skip')} (${replay.rows.length} passed the rules) · ${Math.round((Date.now() - started) / 1000)}s`,
  )
  out[t.slug] = { fresh, replay }
})
writeFileSync(setFile, JSON.stringify(replaySet))
writeFileSync(outFile, JSON.stringify(out))
console.log(`saved ${outFile}`)
