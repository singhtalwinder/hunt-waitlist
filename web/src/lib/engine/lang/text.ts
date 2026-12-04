/**
 * Shared plumbing for the multilingual classifiers: folding text so accents, full-width forms and gender
 * suffixes don't matter, and compiling term lists into matchers that respect how each script is written.
 *
 * JavaScript's `\b` only knows ASCII word characters, so it can't be used for Cyrillic, and it is useless for
 * scripts that don't put spaces between words. Terms are therefore matched one of two ways:
 * - spaceless scripts (CJK, Thai, Arabic, Hebrew, Devanagari): plain substring match on the text with spaces removed;
 * - alphabetic scripts (Latin, Cyrillic): whole-word match with script-aware boundaries, where a trailing `*`
 *   means "any ending" (so `desarrollador*` covers desarrolladora and desarrolladores).
 */

const SPACELESS = /[\u0590-\u05ff\u0600-\u06ff\u0750-\u077f\u0900-\u097f\u0e00-\u0e7f\u1100-\u11ff\u3040-\u30ff\u3130-\u318f\u3400-\u4dbf\u4e00-\u9fff\uac00-\ud7af\uf900-\ufaff]/

/** "(m/w/d)", "(f/h/x)", "(all genders)", "(男女)" and a bare "m/f/d" at the end of a title. */
const GENDER_SUFFIX = /[([]\s*(?:[mwfdhxi*][/|:.-]\s*)+[mwfdhxi*]\s*[)\]]|\b[mwfdh]\/[mwfdhx](?:\/[mwfdhx])?\b|[([]\s*(?:gn|all genders|男女|男性|女性)\s*[)\]]/giu

const LETTER_MAP: Record<string, string> = { ł: 'l', đ: 'd', ø: 'o', ı: 'i', æ: 'ae', œ: 'oe', ß: 'ss' }

/**
 * Lower-cases and flattens a title for matching: NFKC (full-width Latin becomes ASCII, half-width katakana
 * becomes full-width), gender suffixes removed, accents stripped from Latin letters only (so Cyrillic "й" and
 * Hangul survive intact), Arabic diacritics and alef variants unified, hyphens and dots between kana dropped.
 */
export function foldText(input: string): string {
  let s = input.normalize('NFKC').toLowerCase()
  s = s.replace(GENDER_SUFFIX, ' ')
  s = s.replace(/[’‘`´ʼ]/g, "'")
  s = s.replace(/[łđøıæœß]/g, (m) => LETTER_MAP[m])
  s = s.normalize('NFD').replace(/([a-z])[\u0300-\u036f]+/g, '$1').normalize('NFC')
  s = s.replace(/ё/g, 'е')
  s = s.replace(/[\u064b-\u065f\u0640\u0670]/g, '').replace(/[أإآٱ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه')
  s = s.replace(/[・･·]/g, '').replace(/[【】〔〕〈〉《》「」『』“”"]/g, ' ')
  s = s.replace(/[-‐‑‒–—―−_]+/g, ' ')
  return s.replace(/[\s\u3000]+/g, ' ').trim()
}

export const compactText = (folded: string) => folded.replace(/\s+/g, '')

export interface FoldedTitle {
  folded: string
  compact: string
}

export function foldTitle(input: string): FoldedTitle {
  const folded = foldText(input)
  return { folded, compact: compactText(folded) }
}

const escapeRegex = (s: string) => s.replace(/[.+?^${}()|[\]\\]/g, '\\$&')

function alphaSource(term: string): string {
  const startAnchor = term.startsWith('^')
  const endAnchor = term.endsWith('$')
  const body = term.slice(startAnchor ? 1 : 0, endAnchor ? -1 : undefined)
  const script = /\p{Script=Cyrillic}/u.test(body) ? 'Cyrillic' : 'Latin'
  const klass = `[\\p{Script=${script}}\\p{N}]`
  const tokens = body.split(' ').map((token) => {
    const wild = token.endsWith('*')
    const text = escapeRegex(wild ? token.slice(0, -1) : token)
    return wild ? `${text}[\\p{Script=${script}}]*` : text
  })
  return `${startAnchor ? '^' : `(?<!${klass})`}${tokens.join('\\s+')}${endAnchor ? '$' : `(?!${klass})`}`
}

export type Matcher = (title: FoldedTitle) => boolean

/** Splits on pipes that are not inside parentheses. */
function splitTerms(list: string): string[] {
  const out: string[] = []
  let depth = 0
  let current = ''
  for (const ch of list) {
    if (ch === '(') depth += 1
    if (ch === ')') depth -= 1
    if (ch === '|' && depth === 0) {
      out.push(current)
      current = ''
    } else current += ch
  }
  out.push(current)
  return out
}

/** Expands "ingenieur (ia|ml)" into "ingenieur ia" and "ingenieur ml". */
function expandGroups(term: string): string[] {
  const open = term.indexOf('(')
  if (open === -1) return [term]
  const close = term.indexOf(')', open)
  if (close === -1) return [term]
  const options = term.slice(open + 1, close).split('|')
  return options.flatMap((option) => expandGroups(term.slice(0, open) + option + term.slice(close + 1)))
}

/**
 * Compiles pipe-separated term lists (one string per language) into one matcher. Terms are folded the same way
 * as titles, so they can be written naturally, with accents and capitals.
 */
export function compileTerms(lists: readonly string[]): Matcher {
  const alpha: string[] = []
  const spaceless: string[] = []
  for (const list of lists) {
    for (const raw of splitTerms(list).flatMap(expandGroups)) {
      const term = foldText(raw)
      if (!term) continue
      if (SPACELESS.test(term)) spaceless.push(escapeRegex(term.replace(/[\s*]+/g, '')))
      else alpha.push(alphaSource(term))
    }
  }
  const alphaRe = alpha.length ? new RegExp(alpha.join('|'), 'u') : null
  const spacelessRe = spaceless.length ? new RegExp(spaceless.join('|'), 'u') : null
  return ({ folded, compact }) => (alphaRe?.test(folded) ?? false) || (spacelessRe?.test(compact) ?? false)
}

/** Whether the text contains any non-ASCII letters. Pure ASCII English titles can skip some work. */
export const hasNonAscii = (s: string) => /[^\u0000-\u007f]/.test(s)
