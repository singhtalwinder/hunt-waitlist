const PAGE_SIZE = 1000

/**
 * PostgREST puts `.in()` values in the query string. Supabase Warp closes the connection
 * once request headers look like an attack ("Request headers too large"), so each filter
 * stays around 100 UUIDs (~4 KB).
 */
export const IN_FILTER_CHUNK = 100

/**
 * PostgREST caps responses at 1000 rows. Pages through a query built by `build(from, to)` until exhausted.
 * The builder must apply a stable order so pages don't overlap.
 */
export async function selectAll<T>(
  build: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown }>,
  max = 100_000,
): Promise<T[]> {
  const out: T[] = []
  for (let from = 0; from < max; from += PAGE_SIZE) {
    const { data, error } = await build(from, from + PAGE_SIZE - 1)
    if (error) throw error
    if (!data?.length) break
    out.push(...data)
    if (data.length < PAGE_SIZE) break
  }
  return out
}

export function chunk<T>(items: readonly T[], size: number): T[][] {
  const out: T[][] = []
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size))
  return out
}

/** Runs `query` once per id chunk so a large `.in()` never exceeds Warp's header limit. */
export async function selectIn<T>(
  ids: readonly string[],
  query: (chunkIds: string[]) => PromiseLike<{ data: T[] | null; error: unknown }>,
  size = IN_FILTER_CHUNK,
): Promise<T[]> {
  if (!ids.length) return []
  const out: T[] = []
  for (const part of chunk(ids, size)) {
    const { data, error } = await query(part)
    if (error) throw error
    if (data?.length) out.push(...data)
  }
  return out
}
