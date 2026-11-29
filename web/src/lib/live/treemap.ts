export interface TreemapRect {
  x: number
  y: number
  w: number
  h: number
}

/**
 * Tile weight for the company map. Area follows open roles, but is capped so one very large employer cannot swallow
 * the grid, and floored so a company with a single opening is still a tile you can see and hover. A power below 1
 * compresses the range further while keeping bigger employers visibly bigger.
 */
export function tileWeight(openRoles: number, { min = 6, max = 160, power = 0.8 } = {}): number {
  return Math.pow(Math.min(max, Math.max(min, openRoles)), power)
}

/**
 * Squarified treemap (Bruls, Huizing, van Wijk). Lays `items` out inside a width x height box so each rectangle's
 * area is proportional to its value and the rectangles stay close to square. Returns rectangles in the same units as
 * the box, largest first. Pure and deterministic, so it can run on the server and the client.
 */
export function treemap<T extends { value: number }>(items: readonly T[], width: number, height: number): (T & TreemapRect)[] {
  const sorted = items.filter((i) => i.value > 0).sort((a, b) => b.value - a.value)
  const total = sorted.reduce((s, i) => s + i.value, 0)
  if (!sorted.length || total <= 0 || width <= 0 || height <= 0) return []

  const scale = (width * height) / total
  const nodes = sorted.map((item) => ({ item, area: item.value * scale }))
  const out: (T & TreemapRect)[] = []
  let box: TreemapRect = { x: 0, y: 0, w: width, h: height }

  /** Worst aspect ratio in a row if it were laid along a side of length `side`. */
  const worst = (row: { area: number }[], side: number) => {
    const sum = row.reduce((s, n) => s + n.area, 0)
    const max = Math.max(...row.map((n) => n.area))
    const min = Math.min(...row.map((n) => n.area))
    return Math.max((side * side * max) / (sum * sum), (sum * sum) / (side * side * min))
  }

  const place = (row: typeof nodes) => {
    const sum = row.reduce((s, n) => s + n.area, 0)
    if (box.w >= box.h) {
      // Column on the left edge, items stacked top to bottom.
      const colW = sum / box.h
      let y = box.y
      for (const n of row) {
        const h = n.area / colW
        out.push({ ...n.item, x: box.x, y, w: colW, h })
        y += h
      }
      box = { x: box.x + colW, y: box.y, w: box.w - colW, h: box.h }
    } else {
      // Row along the top edge, items left to right.
      const rowH = sum / box.w
      let x = box.x
      for (const n of row) {
        const w = n.area / rowH
        out.push({ ...n.item, x, y: box.y, w, h: rowH })
        x += w
      }
      box = { x: box.x, y: box.y + rowH, w: box.w, h: box.h - rowH }
    }
  }

  let row: typeof nodes = []
  for (const node of nodes) {
    const side = Math.min(box.w, box.h)
    if (!row.length || worst([...row, node], side) <= worst(row, side)) row.push(node)
    else {
      place(row)
      row = [node]
    }
  }
  if (row.length) place(row)
  return out
}

/** Deterministic PRNG so a "random" selection stays stable for a day instead of reshuffling on every refresh. */
export function seededRandom(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export function shuffled<T>(items: readonly T[], random: () => number): T[] {
  const out = [...items]
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1))
    ;[out[i], out[j]] = [out[j], out[i]]
  }
  return out
}
