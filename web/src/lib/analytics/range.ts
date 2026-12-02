export const RANGES = [
  { id: '24h', label: '24 hours', ms: 864e5 },
  { id: '7d', label: '7 days', ms: 7 * 864e5 },
  { id: '30d', label: '30 days', ms: 30 * 864e5 },
  { id: 'all', label: 'All time', ms: null },
] as const

export type RangeId = (typeof RANGES)[number]['id']

export function parseRange(value: string | string[] | undefined): RangeId {
  const requested = Array.isArray(value) ? value[0] : value
  return requested === '24h' || requested === '30d' || requested === 'all' ? requested : '7d'
}

export function rangeSince(id: RangeId): string {
  const spec = RANGES.find((r) => r.id === id) ?? RANGES[1]
  if (!spec.ms) return '1970-01-01T00:00:00.000Z'
  return new Date(Date.now() - spec.ms).toISOString()
}

export function rangeQuery(id: RangeId): string {
  return id === '7d' ? '' : `?range=${id}`
}
