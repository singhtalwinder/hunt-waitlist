/**
 * A small, dependency-free markdown subset for the blog.
 *
 * Supported: frontmatter, ## / ### headings, paragraphs, bullet and numbered lists, > callouts,
 * pipe tables, --- rules, a [[cta]] marker, and inline **bold**, *italic*, `code` and [links](url).
 * Output is a plain block tree that React renders without dangerouslySetInnerHTML.
 */

export type Inline =
  | { type: 'text'; text: string }
  | { type: 'bold'; children: Inline[] }
  | { type: 'italic'; children: Inline[] }
  | { type: 'code'; text: string }
  | { type: 'link'; href: string; children: Inline[] }

export type Block =
  | { type: 'heading'; level: 2 | 3; id: string; text: string; children: Inline[] }
  | { type: 'paragraph'; children: Inline[] }
  | { type: 'list'; ordered: boolean; items: Inline[][] }
  | { type: 'callout'; children: Inline[][] }
  | { type: 'table'; header: Inline[][]; rows: Inline[][][] }
  | { type: 'image'; src: string; alt: string; caption: string }
  | { type: 'rule' }
  | { type: 'cta' }

export interface Frontmatter {
  [key: string]: string
}

export interface FaqItem {
  question: string
  answer: string
}

export interface TocItem {
  id: string
  text: string
}

export function parseFrontmatter(source: string): { data: Frontmatter; body: string } {
  const normalized = source.replace(/\r\n/g, '\n')
  const match = normalized.match(/^---\n([\s\S]*?)\n---\n?/)
  if (!match) return { data: {}, body: normalized }

  const data: Frontmatter = {}
  for (const line of match[1].split('\n')) {
    const idx = line.indexOf(':')
    if (idx === -1) continue
    const key = line.slice(0, idx).trim()
    let value = line.slice(idx + 1).trim()
    if (
      (value.startsWith('"') && value.endsWith('"') && value.length >= 2) ||
      (value.startsWith("'") && value.endsWith("'") && value.length >= 2)
    ) {
      value = value.slice(1, -1)
    }
    if (key) data[key] = value
  }
  return { data, body: normalized.slice(match[0].length) }
}

const INLINE_PATTERN = /(\*\*[^*]+\*\*|`[^`]+`|\[[^\]]+\]\([^)\s]+\)|\*[^*\s](?:[^*]*[^*\s])?\*)/

export function parseInline(input: string): Inline[] {
  const out: Inline[] = []
  let rest = input
  while (rest) {
    const m = INLINE_PATTERN.exec(rest)
    if (!m) {
      out.push({ type: 'text', text: rest })
      break
    }
    if (m.index > 0) out.push({ type: 'text', text: rest.slice(0, m.index) })
    const token = m[0]
    if (token.startsWith('**')) {
      out.push({ type: 'bold', children: parseInline(token.slice(2, -2)) })
    } else if (token.startsWith('`')) {
      out.push({ type: 'code', text: token.slice(1, -1) })
    } else if (token.startsWith('[')) {
      const close = token.indexOf('](')
      out.push({
        type: 'link',
        href: token.slice(close + 2, -1),
        children: parseInline(token.slice(1, close)),
      })
    } else {
      out.push({ type: 'italic', children: parseInline(token.slice(1, -1)) })
    }
    rest = rest.slice(m.index + token.length)
  }
  return out
}

export function inlineToText(nodes: Inline[]): string {
  return nodes
    .map((n) => {
      if (n.type === 'text' || n.type === 'code') return n.text
      return inlineToText(n.children)
    })
    .join('')
}

export function slugify(text: string): string {
  return (
    text
      .toLowerCase()
      .replace(/['’]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 80) || 'section'
  )
}

function splitRow(line: string): string[] {
  return line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((c) => c.trim())
}

const isTableDivider = (line: string) => /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(line) && line.includes('|')

export function parseBlocks(body: string): Block[] {
  const lines = body.replace(/\r\n/g, '\n').split('\n')
  const blocks: Block[] = []
  const usedIds = new Map<string, number>()
  let i = 0

  const uniqueId = (text: string) => {
    const base = slugify(text)
    const n = usedIds.get(base) ?? 0
    usedIds.set(base, n + 1)
    return n === 0 ? base : `${base}-${n + 1}`
  }

  const isBlockStart = (line: string, next: string | undefined) =>
    /^#{2,3}\s/.test(line) ||
    /^\s*[-*]\s+/.test(line) ||
    /^\s*\d+\.\s+/.test(line) ||
    /^>\s?/.test(line) ||
    /^---+\s*$/.test(line) ||
    /^\[\[cta\]\]\s*$/.test(line) ||
    /^!\[[^\]]*\]\(\S+/.test(line) ||
    (line.includes('|') && next !== undefined && isTableDivider(next))

  while (i < lines.length) {
    const line = lines[i]

    if (!line.trim()) {
      i++
      continue
    }

    const heading = line.match(/^(#{2,3})\s+(.+?)\s*#*\s*$/)
    if (heading) {
      const text = heading[2]
      blocks.push({
        type: 'heading',
        level: heading[1].length as 2 | 3,
        id: uniqueId(inlineToText(parseInline(text))),
        text: inlineToText(parseInline(text)),
        children: parseInline(text),
      })
      i++
      continue
    }

    const image = line.match(/^!\[([^\]]*)\]\((\S+?)(?:\s+"([^"]*)")?\)\s*$/)
    if (image) {
      blocks.push({ type: 'image', alt: image[1], src: image[2], caption: image[3] ?? '' })
      i++
      continue
    }

    if (/^---+\s*$/.test(line)) {
      blocks.push({ type: 'rule' })
      i++
      continue
    }

    if (/^\[\[cta\]\]\s*$/.test(line)) {
      blocks.push({ type: 'cta' })
      i++
      continue
    }

    if (line.includes('|') && i + 1 < lines.length && isTableDivider(lines[i + 1])) {
      const header = splitRow(line).map(parseInline)
      i += 2
      const rows: Inline[][][] = []
      while (i < lines.length && lines[i].includes('|') && lines[i].trim()) {
        rows.push(splitRow(lines[i]).map(parseInline))
        i++
      }
      blocks.push({ type: 'table', header, rows })
      continue
    }

    if (/^>\s?/.test(line)) {
      const paras: Inline[][] = []
      let current: string[] = []
      while (i < lines.length && /^>/.test(lines[i])) {
        const content = lines[i].replace(/^>\s?/, '')
        if (!content.trim()) {
          if (current.length) paras.push(parseInline(current.join(' ')))
          current = []
        } else {
          current.push(content.trim())
        }
        i++
      }
      if (current.length) paras.push(parseInline(current.join(' ')))
      blocks.push({ type: 'callout', children: paras })
      continue
    }

    const bullet = /^\s*[-*]\s+/
    const numbered = /^\s*\d+\.\s+/
    if (bullet.test(line) || numbered.test(line)) {
      const ordered = numbered.test(line)
      const marker = ordered ? numbered : bullet
      const items: Inline[][] = []
      while (i < lines.length && marker.test(lines[i])) {
        let text = lines[i].replace(marker, '').trim()
        i++
        // Indented continuation lines belong to the same item.
        while (i < lines.length && /^\s{2,}\S/.test(lines[i]) && !marker.test(lines[i])) {
          text += ` ${lines[i].trim()}`
          i++
        }
        items.push(parseInline(text))
      }
      blocks.push({ type: 'list', ordered, items })
      continue
    }

    const para: string[] = [line.trim()]
    i++
    while (i < lines.length && lines[i].trim() && !isBlockStart(lines[i], lines[i + 1])) {
      para.push(lines[i].trim())
      i++
    }
    blocks.push({ type: 'paragraph', children: parseInline(para.join(' ')) })
  }

  return blocks
}

export function blocksToText(blocks: Block[]): string {
  const parts: string[] = []
  for (const b of blocks) {
    if (b.type === 'heading' || b.type === 'paragraph') parts.push(inlineToText(b.children))
    else if (b.type === 'image') parts.push(b.caption)
    else if (b.type === 'list') parts.push(...b.items.map(inlineToText))
    else if (b.type === 'callout') parts.push(...b.children.map(inlineToText))
    else if (b.type === 'table') {
      parts.push(b.header.map(inlineToText).join(' '))
      for (const r of b.rows) parts.push(r.map(inlineToText).join(' '))
    }
  }
  return parts.join('\n')
}

export function countWords(blocks: Block[]): number {
  const text = blocksToText(blocks)
  return text.split(/\s+/).filter(Boolean).length
}

export function tableOfContents(blocks: Block[]): TocItem[] {
  return blocks
    .filter((b): b is Extract<Block, { type: 'heading' }> => b.type === 'heading' && b.level === 2)
    .map((b) => ({ id: b.id, text: b.text }))
}

const FAQ_HEADING = /^(frequently asked questions|faqs?)\b/i

/** Q&A pairs from an "## Frequently asked questions" section: each ### is a question, the blocks that follow are the answer. */
export function extractFaq(blocks: Block[]): FaqItem[] {
  const faqs: FaqItem[] = []
  let inFaq = false
  let question: string | null = null
  let answer: string[] = []

  const flush = () => {
    if (question && answer.length) faqs.push({ question, answer: answer.join(' ').trim() })
    question = null
    answer = []
  }

  for (const b of blocks) {
    if (b.type === 'heading' && b.level === 2) {
      flush()
      inFaq = FAQ_HEADING.test(b.text)
      continue
    }
    if (!inFaq) continue
    if (b.type === 'heading' && b.level === 3) {
      flush()
      question = b.text
    } else if (question) {
      answer.push(blocksToText([b]).replace(/\n/g, ' '))
    }
  }
  flush()
  return faqs
}
