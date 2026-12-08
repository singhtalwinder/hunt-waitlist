/**
 * Grades the matches two versions of the rules would show, with a reader that is not the matcher: it gets the whole
 * posting (not an excerpt, and not the structured facts the matcher is given) and the candidate's actual resume file.
 *
 *   npm run match:grade             grades every job any saved preview (and what they were really shown) put in a list
 *   npm run match:grade -- report   prints the comparison from the grades already saved
 *
 * Reads /tmp/matchreview/{replay-set,preview_before,preview_after}.json and <slug>.json / <slug>.pdf, caches grades in
 * grades.json (one per person and job, so a job is graded once however many versions list it). Writes nothing to the
 * database. It is the same model family as the judge, so treat it as a second opinion, not ground truth.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { generateText, Output } from 'ai'
import { z } from 'zod'
import { smartModel, smartProviderOptions } from '../src/lib/ai/models'
import { readPreferences, readProfile } from '../src/lib/candidate/profile'
import { chunk } from '../src/lib/db/paginate'
import { mapLimit } from '../src/lib/engine/http'
import { fetchJobsById } from '../src/lib/match/match'
import { createServiceClient } from '../src/lib/supabase/service'

const DIR = process.env.MATCH_REVIEW_DIR ?? '/tmp/matchreview'
const load = <T,>(name: string, fallback: T): T => (existsSync(`${DIR}/${name}`) ? (JSON.parse(readFileSync(`${DIR}/${name}`, 'utf8')) as T) : fallback)

type Row = { jobId: string; title: string; company: string; verdict: 'strong' | 'stretch' | 'skip'; unread?: boolean; held?: string; source?: string }
type Preview = Record<string, { fresh: { rows: Row[] }; replay: { rows: Row[] } }>
type ReplaySet = Record<string, { jobIds: string[]; stored: Record<string, { verdict: string; score: number; state: string }> }>
type Grade = { label: 'good' | 'borderline' | 'bad'; reasons: string[]; note: string }

const before = load<Preview>('preview_before.json', {})
const after = load<Preview>('preview_after.json', {})
const replaySet = load<ReplaySet>('replay-set.json', {})
const gradesFile = `${DIR}/grades.json`
const grades = load<Record<string, Grade>>('grades.json', {})
const key = (slug: string, jobId: string) => `${slug}|${jobId}`

const REASONS = ['wrong_field', 'wrong_level', 'years_gap', 'missing_credential', 'missing_skills', 'wrong_location', 'language', 'visa', 'junk_posting', 'dealbreaker', 'step_down', 'none'] as const
const schema = z.object({
  results: z.array(
    z.object({
      n: z.number().int(),
      label: z.enum(['good', 'borderline', 'bad']).describe('good = they should apply and would plausibly get an interview; borderline = a real gap but worth a look; bad = they should not be shown this'),
      reasons: z.array(z.enum(REASONS)).describe('Why it is not good. ["none"] when good.'),
      note: z.string().describe('One short sentence citing the posting and the resume'),
    }),
  ),
})

const PROMPT = [
  'You are an experienced recruiter reviewing, for one candidate, a list of jobs a matching tool put in front of them.',
  'Read the whole resume (attached, or given as text) and each full posting. Judge each job as if you were their career adviser: should this person apply, and would they plausibly be interviewed?',
  'Use the label strictly: "good" only if the work is the kind they do or want, the level is right, the requirements the posting states (years, skills, licences, languages) are shown on the resume, and the location works for where they live or want to work. "bad" if the field or level is wrong, a stated must-have (a licence, a stack, many more years) is missing, the location cannot work, or the posting is not a real job. Otherwise "borderline".',
  'Where they live and the countries they want to work in are facts: a job on-site in another country is bad unless they said they would relocate. Remote roles limited to a country or region they are not in are bad.',
  'Return one result per job number. Do not be generous: say what is missing.',
].join('\n')

const db = createServiceClient()

async function gradeBatch(slug: string, ctxText: string, pdf: Uint8Array | null, jobs: Array<{ id: string; text: string }>) {
  const content = [
    { type: 'text' as const, text: `${PROMPT}\n\n## Candidate\n${ctxText}\n\n## Jobs\n${jobs.map((j, i) => `### Job ${i + 1}\n${j.text}`).join('\n\n')}` },
    ...(pdf ? [{ type: 'file' as const, data: pdf, mediaType: 'application/pdf', filename: 'resume.pdf' }] : []),
  ]
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const { output } = await generateText({ model: smartModel(), providerOptions: smartProviderOptions(), output: Output.object({ schema }), temperature: 0, messages: [{ role: 'user', content }] })
      for (const r of output.results) {
        const job = jobs[r.n - 1]
        if (job) grades[key(slug, job.id)] = { label: r.label, reasons: r.reasons, note: r.note }
      }
      return
    } catch (err) {
      if (attempt === 2) console.error(`batch failed for ${slug}`, err instanceof Error ? err.message : err)
    }
  }
}

async function gradeAll() {
  const slugs = Object.keys(replaySet)
  await mapLimit(slugs, 4, async (slug) => {
    const person = load<{ profile: unknown; prefs: Record<string, unknown>; hasResume: boolean }>(`${slug}.json`, null as never)
    if (!person) return
    const ids = new Set<string>()
    for (const [id, s] of Object.entries(replaySet[slug].stored)) if (s.verdict !== 'skip') ids.add(id)
    for (const version of [before, after]) for (const part of [version[slug]?.fresh, version[slug]?.replay]) for (const r of part?.rows ?? []) if (r.verdict !== 'skip') ids.add(r.jobId)
    const todo = [...ids].filter((id) => !grades[key(slug, id)])
    if (!todo.length) return
    const pdfPath = `${DIR}/${slug}.pdf`
    const pdf = existsSync(pdfPath) ? new Uint8Array(readFileSync(pdfPath)) : null
    // As matching reads them, so answers saved before the location questions were split still show what they meant.
    const p = readPreferences(person.prefs, readProfile(person.profile)) as unknown as Record<string, unknown>
    const ctxText = [
      pdf ? 'Resume: attached PDF.' : `No resume file. Their parsed profile:\n${JSON.stringify(person.profile)}`,
      `Stated preferences: ${JSON.stringify({ homeCountry: p.homeCountry, workCountries: p.workCountries, homePlace: p.homePlace, remoteCountries: p.remoteCountries, relocation: p.relocation, relocateCountries: p.relocateCountries, sponsorship: p.sponsorship, workplaces: p.workplaces, targetRoles: p.targetRoles, track: p.track, direction: p.direction, careerChange: p.careerChange, seniorities: p.seniorities, avoid: p.avoid, minSalary: p.minSalary, notes: p.notes })}`,
    ].join('\n')
    const jobs = await fetchJobsById(db, todo)
    const texts = jobs.map((j) => ({
      id: j.id,
      text: [`${j.title} at ${j.companies?.name ?? ''}`, `Location: ${j.location_raw ?? 'n/a'} (listed as ${j.workplace ?? 'unknown'})`, '', (j.description ?? '').replace(/\s+/g, ' ').slice(0, 7000)].join('\n'),
    }))
    await mapLimit(chunk(texts, 6), 3, (part) => gradeBatch(slug, ctxText, pdf, part))
    writeFileSync(gradesFile, JSON.stringify(grades))
    console.log(`${slug.padEnd(20)} graded ${texts.length}`)
  })
  writeFileSync(gradesFile, JSON.stringify(grades))
}

// ---- the comparison -------------------------------------------------------------------------------------------------------

interface Tally { n: number; good: number; borderline: number; bad: number; ungraded: number; reasons: Record<string, number>; unread: number; heuristic: number }
const empty = (): Tally => ({ n: 0, good: 0, borderline: 0, bad: 0, ungraded: 0, reasons: {}, unread: 0, heuristic: 0 })
function add(t: Tally, slug: string, jobId: string, extra?: { unread?: boolean; source?: string }) {
  t.n += 1
  const g = grades[key(slug, jobId)]
  if (extra?.unread) t.unread += 1
  if (extra?.source === 'heuristic') t.heuristic += 1
  if (!g) return void (t.ungraded += 1)
  t[g.label] += 1
  if (g.label !== 'good') for (const r of g.reasons) t.reasons[r] = (t.reasons[r] ?? 0) + 1
}
const pct = (a: number, b: number) => (b ? `${Math.round((100 * a) / b)}%` : '-')

function report() {
  const slugs = Object.keys(replaySet).sort()
  const sets: Record<string, (slug: string) => Array<{ jobId: string; verdict: string; unread?: boolean; source?: string }>> = {
    'shown (stored)': (s) => Object.entries(replaySet[s].stored).map(([jobId, v]) => ({ jobId, verdict: v.verdict })),
    'before, replay': (s) => before[s]?.replay.rows ?? [],
    'after, replay': (s) => after[s]?.replay.rows ?? [],
    'before, fresh': (s) => before[s]?.fresh.rows ?? [],
    'after, fresh': (s) => after[s]?.fresh.rows ?? [],
  }
  console.log('\nPrecision of what would be shown. "strong" row: share graded good / borderline / bad by the independent reader.\n')
  const header = ['set'.padEnd(16), 'verdict', 'rows', 'good', 'border', 'bad', 'ungr', 'unread', 'heur-only']
  console.log(header.join('\t'))
  const perUser: Record<string, Record<string, Record<string, Tally>>> = {}
  for (const [name, rowsOf] of Object.entries(sets)) {
    for (const verdict of ['strong', 'stretch']) {
      const t = empty()
      for (const slug of slugs) {
        const ut = ((perUser[slug] ??= {})[name] ??= {})[verdict] ?? (perUser[slug][name][verdict] = empty())
        for (const r of rowsOf(slug)) if (r.verdict === verdict) { add(t, slug, r.jobId, r); add(ut, slug, r.jobId, r) }
      }
      console.log([name.padEnd(16), verdict, t.n, pct(t.good, t.n - t.ungraded), pct(t.borderline, t.n - t.ungraded), pct(t.bad, t.n - t.ungraded), t.ungraded, t.unread, t.heuristic].join('\t'))
      const top = Object.entries(t.reasons).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([r, c]) => `${r} ${c}`).join(', ')
      if (top && verdict === 'strong') console.log(`    why not good: ${top}`)
    }
  }
  console.log('\nPer person, strong rows (replay): shown → before → after, as rows (good share)\n')
  for (const slug of slugs) {
    const cell = (name: string) => {
      const t = perUser[slug][name].strong
      return `${String(t.n).padStart(3)} (${pct(t.good, t.n - t.ungraded)})`
    }
    console.log(`${slug.padEnd(20)} shown ${cell('shown (stored)')}   before ${cell('before, replay')}   after ${cell('after, replay')}   fresh before ${cell('before, fresh')}   fresh after ${cell('after, fresh')}`)
  }
  // What the change did to individual jobs, judged by the reader.
  const move = { removedBad: 0, removedGood: 0, removedBorder: 0, addedBad: 0, addedGood: 0, addedBorder: 0 }
  for (const slug of slugs) {
    const b = new Map((before[slug]?.replay.rows ?? []).map((r) => [r.jobId, r.verdict]))
    for (const r of after[slug]?.replay.rows ?? []) {
      const was = b.get(r.jobId)
      const g = grades[key(slug, r.jobId)]?.label
      if (was === 'strong' && r.verdict !== 'strong' && g) move[g === 'good' ? 'removedGood' : g === 'bad' ? 'removedBad' : 'removedBorder'] += 1
      if (was !== 'strong' && r.verdict === 'strong' && g) move[g === 'good' ? 'addedGood' : g === 'bad' ? 'addedBad' : 'addedBorder'] += 1
    }
    for (const r of before[slug]?.replay.rows ?? []) {
      const now = after[slug]?.replay.rows.find((x) => x.jobId === r.jobId)
      const g = grades[key(slug, r.jobId)]?.label
      if (r.verdict === 'strong' && !now && g) move[g === 'good' ? 'removedGood' : g === 'bad' ? 'removedBad' : 'removedBorder'] += 1
    }
  }
  console.log('\nJobs that left "strong" (replay), by the reader:', JSON.stringify({ bad: move.removedBad, borderline: move.removedBorder, good: move.removedGood }))
  console.log('Jobs that became "strong" (replay), by the reader:', JSON.stringify({ bad: move.addedBad, borderline: move.addedBorder, good: move.addedGood }))
}

if (process.argv[2] !== 'report') await gradeAll()
report()
