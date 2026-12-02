export type TallyRow = { label: string; n: number; users: number }

/** Group event properties by a key, with unique people. Missing values land in Unknown. */
export function tally(rows: { user_id: string | null; properties: Record<string, unknown> | null }[], key: string): TallyRow[] {
  const map = new Map<string, { n: number; users: Set<string> }>()
  for (const row of rows) {
    const raw = row.properties?.[key]
    const label = typeof raw === 'string' && raw.trim() ? raw.trim() : 'Unknown'
    const cur = map.get(label) ?? { n: 0, users: new Set() }
    cur.n += 1
    if (row.user_id) cur.users.add(row.user_id)
    map.set(label, cur)
  }
  return [...map.entries()]
    .map(([label, v]) => ({ label, n: v.n, users: v.users.size }))
    .sort((a, b) => b.n - a.n || a.label.localeCompare(b.label))
}

export function latestByUser<T extends { user_id: string | null; created_at: string }>(rows: T[]): Map<string, T> {
  const out = new Map<string, T>()
  for (const row of rows) {
    if (!row.user_id) continue
    const prev = out.get(row.user_id)
    if (!prev || row.created_at > prev.created_at) out.set(row.user_id, row)
  }
  return out
}
