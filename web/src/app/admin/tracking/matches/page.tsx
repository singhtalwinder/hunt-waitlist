import Link from 'next/link'
import { ago, Pill, Stat } from '@/components/admin/ui'
import { Input } from '@/components/ui/input'
import { parseRange, rangeSince, type RangeId } from '@/lib/analytics/range'
import { selectAll } from '@/lib/db/paginate'
import type { Json } from '@/lib/db/database.types'
import type { Explanation } from '@/lib/match/score'
import { createServiceClient } from '@/lib/supabase/service'

export const dynamic = 'force-dynamic'

const MATCH_COLUMNS =
  'id, candidate_id, score, verdict, state, explanation, model, created_at, jobs!inner(id, title, location_raw, workplace, seniority, url, status, companies(id, name))'

const LIKELIHOOD: Record<string, string> = {
  high: 'Good chance of an interview',
  medium: 'Fair chance of an interview',
  low: 'Long shot',
}

const VERDICTS = [
  { id: '', label: 'All fits' },
  { id: 'strong', label: 'Strong' },
  { id: 'stretch', label: 'Stretch' },
] as const

type JobEmbed = {
  id: string
  title: string
  location_raw: string | null
  workplace: string | null
  seniority: string | null
  url: string
  status: string
  companies: { id: string; name: string } | { id: string; name: string }[] | null
}

type MatchRow = {
  id: string
  candidate_id: string
  score: number
  verdict: string
  state: string
  explanation: Json
  model: string | null
  created_at: string
  jobs: JobEmbed | JobEmbed[] | null
}

function one<T>(value: T | T[] | null | undefined): T | null {
  if (!value) return null
  return Array.isArray(value) ? (value[0] ?? null) : value
}

function param(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value)?.trim() ?? ''
}

function href(range: RangeId, patch: { user?: string; q?: string; verdict?: string }): string {
  const params = new URLSearchParams()
  if (range !== '7d') params.set('range', range)
  if (patch.user) params.set('user', patch.user)
  if (patch.q) params.set('q', patch.q)
  if (patch.verdict) params.set('verdict', patch.verdict)
  const s = params.toString()
  return s ? `/admin/tracking/matches?${s}` : '/admin/tracking/matches'
}

function readExplanation(value: Json): {
  why: string
  strengths: string[]
  stretches: string[]
  interviewLikelihood: Explanation['interviewLikelihood'] | null
  similarity: number | null
  source: Explanation['source'] | null
} {
  const e = value && typeof value === 'object' && !Array.isArray(value) ? value : {}
  const list = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && x.trim().length > 0) : [])
  const likelihood = e.interviewLikelihood
  const source = e.source
  return {
    why: typeof e.why === 'string' ? e.why : '',
    strengths: list(e.strengths),
    stretches: list(e.stretches),
    interviewLikelihood: likelihood === 'low' || likelihood === 'medium' || likelihood === 'high' ? likelihood : null,
    similarity: typeof e.similarity === 'number' ? e.similarity : null,
    source: source === 'llm' || source === 'heuristic' ? source : null,
  }
}

export default async function TrackingMatchesPage({
  searchParams,
}: {
  searchParams: Promise<{ range?: string | string[]; user?: string | string[]; q?: string | string[]; verdict?: string | string[] }>
}) {
  const search = await searchParams
  const range = parseRange(search.range)
  const requestedUser = param(search.user)
  const userId = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(requestedUser) ? requestedUser : ''
  const q = param(search.q)
  const verdict = param(search.verdict)
  const fit = verdict === 'strong' || verdict === 'stretch' ? verdict : ''
  const db = createServiceClient()
  const since = rangeSince(range)

  const [{ data: profiles }, { data: candidates }] = await Promise.all([
    db.from('profiles').select('id, email, full_name').eq('exclude_from_tracking', false),
    db.from('candidates').select('id, user_id'),
  ])
  const people = new Map((profiles ?? []).map((p) => [p.id, p]))
  const candidateUser = new Map((candidates ?? []).map((c) => [c.id, c.user_id]))
  const candidateId = userId ? (candidates ?? []).find((c) => c.user_id === userId)?.id : null
  const rows =
    userId && !candidateId
      ? []
      : await selectAll<MatchRow>(
          (from, to) => {
            let query = db
              .from('matches')
              .select(MATCH_COLUMNS)
              .neq('verdict', 'skip')
              .gte('created_at', since)
              .order('created_at', { ascending: false })
              .order('id', { ascending: false })
              .range(from, to)
            if (candidateId) query = query.eq('candidate_id', candidateId)
            if (fit) query = query.eq('verdict', fit)
            return query as unknown as PromiseLike<{ data: MatchRow[] | null; error: unknown }>
          },
          20_000,
        )

  const needle = q.toLowerCase()
  const grouped = new Map<
    string,
    {
      userId: string
      name: string
      email: string
      matches: { row: MatchRow; job: JobEmbed; company: { id: string; name: string } | null; explanation: ReturnType<typeof readExplanation> }[]
    }
  >()

  for (const row of rows) {
    const job = one(row.jobs)
    const profile = people.get(candidateUser.get(row.candidate_id) ?? '')
    if (!job || !profile) continue
    if (needle && !profile.email.toLowerCase().includes(needle) && !(profile.full_name ?? '').toLowerCase().includes(needle)) continue
    const current = grouped.get(profile.id) ?? {
      userId: profile.id,
      name: profile.full_name || profile.email,
      email: profile.email,
      matches: [],
    }
    current.matches.push({ row, job, company: one(job.companies), explanation: readExplanation(row.explanation) })
    grouped.set(profile.id, current)
  }

  const groups = [...grouped.values()].map((g) => ({
    ...g,
    matches: [...g.matches].sort((a, b) => b.row.score - a.row.score || b.row.created_at.localeCompare(a.row.created_at)),
  }))
  groups.sort((a, b) => (b.matches[0]?.row.created_at ?? '').localeCompare(a.matches[0]?.row.created_at ?? ''))

  const focusedPerson = userId ? people.get(userId) : null
  const focused = groups[0] ?? (focusedPerson ? { name: focusedPerson.full_name || focusedPerson.email, email: focusedPerson.email } : null)
  const focusedView = !!userId
  const total = groups.reduce((n, g) => n + g.matches.length, 0)
  const strong = groups.reduce((n, g) => n + g.matches.filter((m) => m.row.verdict === 'strong').length, 0)
  const stretch = total - strong

  return (
    <>
      <div className="mb-6 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="People matched" value={groups.length} hint={focusedView && focused ? focused.email : 'With at least one role in this range'} />
        <Stat label="Jobs matched" value={total.toLocaleString()} hint={`${strong} strong · ${stretch} stretch`} />
        <Stat label="Strong" value={strong} />
        <Stat label="Stretch" value={stretch} />
      </div>

      <div className="mb-4 flex flex-wrap items-center gap-2 text-sm">
        {VERDICTS.map((v) => (
          <Link
            key={v.id || 'all'}
            href={href(range, { user: userId, q, verdict: v.id })}
            className={`rounded-full px-3 py-1 ${fit === v.id ? 'bg-slate-900 text-white' : 'bg-white ring-1 ring-slate-200'}`}
          >
            {v.label}
          </Link>
        ))}
        <form className="ml-auto flex items-center gap-2" action="/admin/tracking/matches">
          {range !== '7d' && <input type="hidden" name="range" value={range} />}
          {userId && <input type="hidden" name="user" value={userId} />}
          {fit && <input type="hidden" name="verdict" value={fit} />}
          <Input name="q" defaultValue={q} placeholder="Search name or email" className="h-8 w-56 bg-white" />
        </form>
      </div>

      {focusedView && focused && (
        <p className="mb-4 text-sm text-slate-600">
          Showing {focused.name}
          {' · '}
          <Link href={href(range, { q, verdict: fit })} className="underline decoration-slate-300 underline-offset-2 hover:decoration-slate-700">
            All people
          </Link>
        </p>
      )}

      {groups.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white px-3 py-10 text-center text-slate-400">
          {userId ? 'This person has no matches in this range.' : q ? 'No matches for that search.' : 'No matches in this range.'}
        </div>
      ) : (
        <div className="space-y-3">
          {groups.map((group) => {
            const strongN = group.matches.filter((m) => m.row.verdict === 'strong').length
            return (
              <section key={group.userId} className="overflow-hidden rounded-xl border border-slate-200 bg-white">
                <header className="flex flex-wrap items-baseline justify-between gap-2 px-4 py-3">
                  <div>
                    <div className="font-medium text-slate-900">{group.name}</div>
                    <div className="text-xs text-slate-500">{group.email}</div>
                  </div>
                  <div className="text-xs text-slate-500">
                    {group.matches.length} {group.matches.length === 1 ? 'match' : 'matches'}
                    {strongN ? ` · ${strongN} strong` : ''}
                  </div>
                </header>
                <div className="divide-y divide-slate-100 border-t border-slate-100">
                  {group.matches.map(({ row, job, company, explanation }) => {
                    const source = row.model && row.model !== 'heuristic' ? row.model : explanation.source
                    const similar = explanation.similarity != null ? `${Math.round(explanation.similarity * 100)}% similar` : null
                    return (
                      <article key={row.id} className="grid gap-3 px-4 py-4 lg:grid-cols-[minmax(0,16rem)_1fr]">
                        <div>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <Pill value={row.verdict} />
                            <span className="text-sm font-semibold tabular-nums text-slate-900">{row.score}</span>
                            {row.state !== 'new' && <Pill value={row.state} />}
                          </div>
                          <h3 className="mt-2 font-medium text-slate-900">
                            <Link href={`/admin/jobs/${job.id}`} className="hover:underline">
                              {job.title}
                            </Link>
                          </h3>
                          <p className="text-sm text-slate-600">
                            {company ? (
                              <Link href={`/admin/companies/${company.id}`} className="hover:underline">
                                {company.name}
                              </Link>
                            ) : (
                              'Unknown company'
                            )}
                          </p>
                          <p className="mt-1 text-xs text-slate-500">
                            {[job.location_raw, job.workplace && job.workplace !== 'unknown' ? job.workplace.replace(/_/g, ' ') : null, job.seniority]
                              .filter(Boolean)
                              .join(' · ')}
                          </p>
                          <p className="mt-1 text-xs text-slate-400">
                            {[ago(row.created_at), source, similar, job.status === 'closed' ? 'no longer listed' : null].filter(Boolean).join(' · ')}
                          </p>
                          <p className="mt-2">
                            <a href={job.url} target="_blank" rel="noreferrer" className="text-xs text-slate-500 hover:text-slate-800 hover:underline">
                              Listing ↗
                            </a>
                          </p>
                        </div>
                        <div className="min-w-0">
                          {explanation.why ? (
                            <p className="text-sm leading-relaxed text-slate-800">{explanation.why}</p>
                          ) : (
                            <p className="text-sm text-slate-400">No rationale stored for this match.</p>
                          )}
                          {(explanation.strengths.length > 0 || explanation.stretches.length > 0) && (
                            <div className="mt-3 grid gap-3 sm:grid-cols-2">
                              {explanation.strengths.length > 0 && (
                                <div>
                                  <h4 className="mb-1 text-[11px] font-medium uppercase tracking-wide text-slate-400">Strengths</h4>
                                  <ul className="space-y-1 text-sm text-emerald-800">
                                    {explanation.strengths.map((s) => (
                                      <li key={s}>{s}</li>
                                    ))}
                                  </ul>
                                </div>
                              )}
                              {explanation.stretches.length > 0 && (
                                <div>
                                  <h4 className="mb-1 text-[11px] font-medium uppercase tracking-wide text-slate-400">Stretches</h4>
                                  <ul className="space-y-1 text-sm text-amber-800">
                                    {explanation.stretches.map((s) => (
                                      <li key={s}>{s}</li>
                                    ))}
                                  </ul>
                                </div>
                              )}
                            </div>
                          )}
                          {explanation.interviewLikelihood && (
                            <p className="mt-3 text-xs text-slate-500">{LIKELIHOOD[explanation.interviewLikelihood]}</p>
                          )}
                        </div>
                      </article>
                    )
                  })}
                </div>
              </section>
            )
          })}
        </div>
      )}
    </>
  )
}
