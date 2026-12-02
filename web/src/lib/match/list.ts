import { convertAmount, type Rates } from '@/lib/currency'

export const SORTS = [
  { id: 'match', label: 'Best match' },
  { id: 'newest', label: 'Newest' },
  { id: 'salary', label: 'Highest salary' },
] as const
export type SortId = (typeof SORTS)[number]['id']

export const FITS = [
  { id: 'strong', label: 'Strong fit' },
  { id: 'stretch', label: 'Stretch' },
] as const
export type FitId = (typeof FITS)[number]['id']

export const PLACES = [
  { id: 'remote', label: 'Remote' },
  { id: 'hybrid', label: 'Hybrid' },
  { id: 'onsite', label: 'On-site' },
] as const
export type PlaceId = (typeof PLACES)[number]['id']

export const POSTED = [
  { id: 'today', label: 'Today', days: 1 },
  { id: 'week', label: 'This week', days: 7 },
  { id: 'month', label: 'Past month', days: 30 },
] as const
export type PostedId = (typeof POSTED)[number]['id']

export type MatchQuery = {
  sort: SortId
  fit: FitId | null
  places: PlaceId[]
  posted: PostedId | null
  unseen: boolean
  salary: boolean
}

export const DEFAULT_QUERY: MatchQuery = { sort: 'match', fit: null, places: [], posted: null, unseen: false, salary: false }

/** Cookie that keeps New badges visible for the rest of this visit after we mark them shown. */
export const NEW_MATCHES_COOKIE = 'hunt_new_matches'

export type ListableMatch = {
  id: string
  score: number
  verdict: string
  isNew: boolean
  workplace: string | null
  postedMs: number | null
  salaryValue: number | null
}

const one = (params: object, key: string): string | undefined => {
  const v = (params as Record<string, unknown>)[key]
  if (Array.isArray(v)) return typeof v[0] === 'string' ? v[0] : undefined
  return typeof v === 'string' ? v : undefined
}

const isSort = (v: string | undefined): v is SortId => SORTS.some((s) => s.id === v)
const isFit = (v: string | undefined): v is FitId => FITS.some((f) => f.id === v)
const isPlace = (v: string): v is PlaceId => PLACES.some((p) => p.id === v)
const isPosted = (v: string | undefined): v is PostedId => POSTED.some((p) => p.id === v)

export function parseMatchQuery(params: object): MatchQuery {
  const sort = one(params, 'sort')
  const fit = one(params, 'fit')
  const posted = one(params, 'posted')
  const places = (one(params, 'place') ?? '').split(',').filter(isPlace)
  return {
    sort: isSort(sort) ? sort : 'match',
    fit: isFit(fit) ? fit : null,
    places: PLACES.map((p) => p.id).filter((id) => places.includes(id)),
    posted: isPosted(posted) ? posted : null,
    unseen: one(params, 'unseen') === '1',
    salary: one(params, 'salary') === '1',
  }
}

export function parseNewMatchIds(cookie: string | undefined): Set<string> {
  if (!cookie) return new Set()
  return new Set(cookie.split(',').filter((id) => id.length > 0 && id.length <= 64))
}

export function queryHasFilters(q: MatchQuery): boolean {
  return q.fit != null || q.places.length > 0 || q.posted != null || q.unseen || q.salary
}

export function parseSelectedMatch(params: object): string | null {
  const v = one(params, 'job')
  return v && v.length > 0 && v.length <= 64 ? v : null
}

export function matchesHref(tab: string, q: MatchQuery, jobId?: string | null): string {
  const params = new URLSearchParams()
  if (tab !== 'new') params.set('tab', tab)
  if (q.sort !== 'match') params.set('sort', q.sort)
  if (q.fit) params.set('fit', q.fit)
  if (q.places.length) params.set('place', q.places.join(','))
  if (q.posted) params.set('posted', q.posted)
  if (q.unseen) params.set('unseen', '1')
  if (q.salary) params.set('salary', '1')
  if (jobId) params.set('job', jobId)
  const s = params.toString()
  return s ? `/app/matches?${s}` : '/app/matches'
}

export function setSort(q: MatchQuery, sort: SortId): MatchQuery {
  return { ...q, sort }
}

export function toggleFit(q: MatchQuery, fit: FitId): MatchQuery {
  return { ...q, fit: q.fit === fit ? null : fit }
}

export function togglePlace(q: MatchQuery, place: PlaceId): MatchQuery {
  const on = q.places.includes(place)
  const next = on ? q.places.filter((p) => p !== place) : [...q.places, place]
  return { ...q, places: PLACES.map((p) => p.id).filter((id) => next.includes(id)) }
}

export function togglePosted(q: MatchQuery, posted: PostedId): MatchQuery {
  return { ...q, posted: q.posted === posted ? null : posted }
}

export function toggleUnseen(q: MatchQuery): MatchQuery {
  return { ...q, unseen: !q.unseen }
}

export function toggleSalary(q: MatchQuery): MatchQuery {
  return { ...q, salary: !q.salary }
}

export function clearFilters(q: MatchQuery): MatchQuery {
  return { ...q, fit: null, places: [], posted: null, unseen: false, salary: false }
}

export function salarySortValue(
  min: number | null,
  max: number | null,
  from: string | null,
  target: string | null,
  rates: Rates,
): number | null {
  const amount = max ?? min
  if (!amount) return null
  if (!from || !target) return amount
  return convertAmount(amount, from, target, rates) ?? amount
}

export function postedMs(postedAt: string | null, firstSeenAt: string | null, createdAt: string | null, now = Date.now()): number | null {
  const iso = postedAt ?? firstSeenAt ?? createdAt
  if (!iso) return null
  const t = new Date(iso).getTime()
  return Number.isFinite(t) ? t : now
}

export function applyMatchQuery<T extends ListableMatch>(rows: T[], q: MatchQuery, now = Date.now()): T[] {
  const days = POSTED.find((p) => p.id === q.posted)?.days
  const filtered = rows.filter((m) => {
    if (q.fit && m.verdict !== q.fit) return false
    if (q.places.length && !q.places.includes(m.workplace as PlaceId)) return false
    if (q.unseen && !m.isNew) return false
    if (q.salary && m.salaryValue == null) return false
    if (days != null) {
      if (m.postedMs == null) return false
      if (now - m.postedMs > days * 864e5) return false
    }
    return true
  })
  const ranked = [...filtered]
  ranked.sort((a, b) => {
    if (q.sort === 'newest') return (b.postedMs ?? 0) - (a.postedMs ?? 0)
    if (q.sort === 'salary') return (b.salaryValue ?? -1) - (a.salaryValue ?? -1)
    return b.score - a.score
  })
  return ranked
}
