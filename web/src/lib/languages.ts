/**
 * Human languages, compared by one canonical lowercase name. Postings and resumes say the same language many ways
 * ("Chinese", "Mandarin Chinese", "中文", "Filipino", "Tagalog"), and matching drops a job on a language gap, so both
 * sides must be reduced to the same key before they are compared.
 */

const ALIASES: Record<string, string> = {
  chinese: 'mandarin',
  'mandarin chinese': 'mandarin',
  putonghua: 'mandarin',
  '中文': 'mandarin',
  '普通话': 'mandarin',
  '普通話': 'mandarin',
  '國語': 'mandarin',
  '华语': 'mandarin',
  'simplified chinese': 'mandarin',
  'traditional chinese': 'mandarin',
  'cantonese chinese': 'cantonese',
  '廣東話': 'cantonese',
  '广东话': 'cantonese',
  '粵語': 'cantonese',
  filipino: 'tagalog',
  'bahasa indonesia': 'indonesian',
  'bahasa melayu': 'malay',
  'bahasa malaysia': 'malay',
  'brazilian portuguese': 'portuguese',
  castellano: 'spanish',
  castilian: 'spanish',
  deutsch: 'german',
  francais: 'french',
  'français': 'french',
  espanol: 'spanish',
  'español': 'spanish',
  portugues: 'portuguese',
  'português': 'portuguese',
  nederlands: 'dutch',
  italiano: 'italian',
  polski: 'polish',
  svenska: 'swedish',
  farsi: 'persian',
  '日本語': 'japanese',
  '한국어': 'korean',
}

/** The comparison key for a language name, or '' when there is nothing to compare. */
export function canonicalLanguage(name: string | null | undefined): string {
  const key = (name ?? '').replace(/\s*\([^)]*\)/g, '').replace(/\s+/g, ' ').trim().toLowerCase()
  return ALIASES[key] ?? key
}

export function canonicalLanguages(list: readonly string[] | null | undefined): string[] {
  const out = new Set<string>()
  for (const l of list ?? []) {
    const c = canonicalLanguage(l)
    if (c) out.add(c)
  }
  return [...out]
}

/** Letters in a text that fall in a script, as a share of all letters. */
function share(text: string, script: RegExp): number {
  const letters = text.match(/\p{L}/gu)?.length ?? 0
  if (letters < 40) return 0
  return (text.match(script)?.length ?? 0) / letters
}

/**
 * Languages a text is written in, judged by script. A posting written in Japanese, Korean or Thai never has to say
 * "Japanese required" for the language to be required, so named-in-text checks alone would throw those requirements
 * away. Only scripts that identify one language are used; Latin and Cyrillic text is left to the named-language check.
 */
export function scriptLanguages(text: string): string[] {
  const out: string[] = []
  const kana = share(text, /[\u3040-\u30ff]/gu)
  const hangul = share(text, /[\uac00-\ud7af\u1100-\u11ff]/gu)
  const han = share(text, /[\u4e00-\u9fff]/gu)
  if (kana >= 0.1) out.push('japanese')
  else if (han >= 0.3) out.push('mandarin')
  if (hangul >= 0.2) out.push('korean')
  if (share(text, /[\u0e00-\u0e7f]/gu) >= 0.3) out.push('thai')
  if (share(text, /[\u0600-\u06ff]/gu) >= 0.3) out.push('arabic')
  if (share(text, /[\u0900-\u097f]/gu) >= 0.3) out.push('hindi')
  if (share(text, /[\u0590-\u05ff]/gu) >= 0.3) out.push('hebrew')
  return out
}

/**
 * Each language, written the ways postings write it: English names, and the language's own name for itself and for
 * English ("Deutschkenntnisse", "anglais courant", "engelska"). Stems that take endings end in `\w*`.
 */
const NAMED: Array<[string, string]> = [
  ['english', 'english|englisch\\w*|engels\\w*|engelsk\\w*|engelska|engelse|anglais\\w*|ingl[eé]s|inglese|angielski\\w*'],
  ['german', 'german|deutsch\\w*|allemand\\w*|alem[aá]n|tedesco|duits\\w*|tyska|tysk'],
  ['french', 'french|fran[cç]ais\\w*|franz[oö]sisch\\w*|frans\\w*|franc[eé]s|francese|franska|fransk'],
  ['dutch', 'dutch|nederland\\w*|niederl[aä]ndisch\\w*|n[eé]erlandais\\w*|holland\\w*'],
  ['spanish', 'spanish|spanisch\\w*|espa[nñ]ol\\w*|espagnol\\w*|castellano|castilian|spaanse?|spanska'],
  ['italian', 'italian|italiano|italienisch\\w*|italien\\w*'],
  ['portuguese', 'portuguese|portugu[eê]s|portugiesisch\\w*|portugais\\w*|brazilian'],
  ['swedish', 'swedish|svenska|flytande svenska|schwedisch\\w*|su[eé]dois'],
  ['norwegian', 'norwegian|norsk\\w*|norwegisch\\w*'],
  ['danish', 'danish|dansk\\w*|d[aä]nisch\\w*'],
  ['finnish', 'finnish|suomi|finnisch\\w*|finska'],
  ['polish', 'polish|polski\\w*|polnisch\\w*'],
  ['czech', 'czech|[cč]e[sš]tina|tschechisch\\w*'],
  ['slovak', 'slovak|slovensk\\w*'],
  ['hungarian', 'hungarian|magyar|ungarisch\\w*'],
  ['romanian', 'romanian|rom[aâ]n[aă]|rum[aä]nisch\\w*'],
  ['bulgarian', 'bulgarian|bulgarisch\\w*'],
  ['greek', 'greek|griechisch\\w*|ελληνικ\\w*'],
  ['turkish', 'turkish|t[uü]rk[cç]e|t[uü]rkisch\\w*'],
  ['russian', 'russian|russisch\\w*|русск\\w*'],
  ['ukrainian', 'ukrainian|ukrainisch\\w*'],
  ['arabic', 'arabic|arabisch\\w*|العربية'],
  ['hebrew', 'hebrew|ivrit|hebr[aä]isch\\w*'],
  ['persian', 'persian|farsi'],
  ['hindi', 'hindi'],
  ['bengali', 'bengali|bangla'],
  ['urdu', 'urdu'],
  ['tamil', 'tamil'],
  ['mandarin', 'mandarin|putonghua|chinese|中文|普通话'],
  ['cantonese', 'cantonese'],
  ['japanese', 'japanese|nihongo|japanisch\\w*|日本語'],
  ['korean', 'korean|koreanisch\\w*|한국어'],
  ['thai', 'thai'],
  ['vietnamese', 'vietnamese'],
  ['indonesian', 'indonesian|bahasa indonesia'],
  ['malay', 'malay|bahasa melayu|bahasa malaysia'],
  ['tagalog', 'tagalog|filipino'],
  ['swahili', 'swahili|kiswahili'],
  ['afrikaans', 'afrikaans'],
  ['catalan', 'catalan|catal[aà]'],
  ...['lithuanian', 'latvian', 'estonian', 'serbian', 'croatian', 'slovenian', 'bosnian', 'macedonian', 'albanian', 'icelandic', 'maltese', 'irish', 'welsh', 'basque', 'galician', 'georgian', 'armenian', 'kazakh', 'mongolian', 'burmese', 'khmer', 'lao', 'nepali', 'punjabi', 'telugu', 'marathi', 'gujarati', 'kannada', 'malayalam', 'sinhala', 'amharic', 'hausa', 'yoruba', 'zulu', 'somali', 'pashto', 'kurdish', 'uzbek', 'azerbaijani'].map((l): [string, string] => [l, l]),
]
const NAMED_RES: Array<[string, RegExp]> = NAMED.map(([name, pattern]) => [name, new RegExp(`(?<![\\p{L}])(?:${pattern})(?![\\p{L}])`, 'iu')])

/**
 * The languages a phrase names: "fluent German" → german, "english/french" → english and french, "Deutsch auf C2-Niveau" →
 * german, "local language" → none. Postings word language requirements as free text, so only a name we recognise counts.
 */
export function languagesIn(phrase: string | null | undefined): string[] {
  const text = (phrase ?? '').toLowerCase()
  const out: string[] = []
  for (const [name, re] of NAMED_RES) if (re.test(text) && !out.includes(name)) out.push(name)
  return out
}
