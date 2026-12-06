import { ROLE_FAMILY_LABELS } from '@/lib/candidate/profile'
import { INDUSTRY_LABELS } from '@/lib/social/segments'
import { countryName } from '@/lib/social/places'

export const SITE = 'hunt.careers'

export function familyLabel(key: string): string {
  return (ROLE_FAMILY_LABELS as Record<string, string>)[key] ?? key.replace(/_/g, ' ')
}

export function industryLabel(key: string): string {
  return INDUSTRY_LABELS[key] ?? key.replace(/_/g, ' ')
}

export function countryLabel(code: string): string {
  const name = countryName(code)
  if (code === 'US') return 'the US'
  if (code === 'GB') return 'the UK'
  return name
}

/** Name without the article, for chart labels. */
export function countryShort(code: string): string {
  if (code === 'US') return 'United States'
  if (code === 'GB') return 'United Kingdom'
  return countryName(code)
}

const SENIORITY: Record<string, string> = {
  intern: 'Intern',
  junior: 'Junior & entry level',
  mid: 'Mid level',
  senior: 'Senior',
  staff: 'Staff',
  principal: 'Principal',
  manager: 'Manager',
  director: 'Director',
  executive: 'Executive',
}
export const seniorityLabel = (key: string) => SENIORITY[key] ?? key

export function int(n: number): string {
  return Math.round(n).toLocaleString('en-US')
}

/** 1,234 → "1.2k" for chart axes and tight labels. */
export function compact(n: number): string {
  const a = Math.abs(n)
  if (a >= 1_000_000) return `${(n / 1_000_000).toFixed(a >= 10_000_000 ? 0 : 1).replace(/\.0$/, '')}M`
  if (a >= 10_000) return `${Math.round(n / 1000)}k`
  if (a >= 1000) return `${(n / 1000).toFixed(1).replace(/\.0$/, '')}k`
  return String(Math.round(n))
}

/** $142,500 style, rounded to the nearest $500 so a median does not look falsely precise. */
export function usd(n: number): string {
  return `$${int(Math.round(n / 500) * 500)}`
}

export function usdShort(n: number): string {
  return `$${compact(Math.round(n / 500) * 500)}`
}

/** A chart value as a chart shows it: counts in full (or 12k), shares to a tenth below 10%, dollars to the nearest $500. */
export function chartValue(unit: 'count' | 'percent' | 'usd', v: number): string {
  if (unit === 'percent') return pct(v, v < 0.1 ? 1 : 0)
  if (unit === 'usd') return usdShort(v)
  return v >= 10_000 ? compact(v) : int(v)
}

export function pct(ratio: number, digits = 0): string {
  return `${(ratio * 100).toFixed(digits)}%`
}

const letters = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '')

/**
 * Employer names are scraped from page titles, so some are slogans ("Grocery Delivery Near You", "Connect with a
 * Chase..."). When the name shares no word with the employer's domain, a card shows the domain's name instead
 * ("Albertsons"). Names that do relate to the domain are kept as written.
 */
export function employerName(name: string, domain: string | null): string {
  const clean = name.trim().replace(/\s+/g, ' ')
  if (!domain) return clean.slice(0, 40)
  const host = domain.toLowerCase().replace(/^www\./, '')
  const labels = host.split('.')
  // "jobs.example.co.uk" -> "example"
  const root = labels.length > 2 && labels[labels.length - 2].length <= 3 ? labels[labels.length - 3] : labels.length > 1 ? labels[labels.length - 2] : labels[0]
  const flat = letters(clean)
  const related = flat.includes(root) || root.includes(flat) || clean.split(/[\s,&|-]+/).some((w) => letters(w).length >= 4 && root.includes(letters(w)))
  const words = clean.split(' ').length
  if (related && words <= 4 && clean.length <= 32) return clean
  return root.charAt(0).toUpperCase() + root.slice(1)
}

/** Title-case the first letter only; leaves acronyms alone. */
export function sentence(s: string): string {
  return s ? s[0].toUpperCase() + s.slice(1) : s
}

/**
 * Collects every figure that goes into a headline and hands back its text. `check` then confirms the finished
 * headline contains no number that did not come through the bag, which stops a hand-typed or stale figure
 * slipping into published copy.
 */
export class NumberBag {
  private tokens = new Set<string>()
  readonly values: Record<string, number | string | null> = {}

  private add(name: string, raw: number | string | null, text: string): string {
    this.values[name] = raw
    for (const m of text.matchAll(/\d+(?:,\d{3})*(?:\.\d+)?/g)) this.tokens.add(m[0])
    return text
  }

  int(name: string, n: number): string {
    return this.add(name, n, int(n))
  }
  compact(name: string, n: number): string {
    return this.add(name, n, compact(n))
  }
  usd(name: string, n: number): string {
    return this.add(name, n, usd(n))
  }
  usdShort(name: string, n: number): string {
    return this.add(name, n, usdShort(n))
  }
  pct(name: string, ratio: number, digits = 0): string {
    return this.add(name, ratio, pct(ratio, digits))
  }
  /** Percentage-point change with a sign: "+0.7 pts". */
  pts(name: string, ratioDelta: number): string {
    const v = ratioDelta * 100
    const text = `${v >= 0 ? '+' : '−'}${Math.abs(v).toFixed(1)} pts`
    return this.add(name, v, text)
  }
  /** Relative change: "up 6%" / "down 12%". */
  change(name: string, ratio: number): string {
    const v = Math.round(Math.abs(ratio) * 100)
    return this.add(name, ratio, `${ratio >= 0 ? 'up' : 'down'} ${v}%`)
  }
  /** Multiple: "3.4x". */
  times(name: string, ratio: number): string {
    return this.add(name, ratio, `${ratio >= 10 ? Math.round(ratio) : ratio.toFixed(1).replace(/\.0$/, '')}x`)
  }
  text(name: string, s: string): string {
    return this.add(name, s, s)
  }

  /** Throws when `text` holds a figure that was not produced by this bag. */
  check(text: string): void {
    for (const m of text.matchAll(/\d+(?:,\d{3})*(?:\.\d+)?/g)) {
      if (!this.tokens.has(m[0])) throw new Error(`Untraceable figure "${m[0]}" in: ${text}`)
    }
  }
}
