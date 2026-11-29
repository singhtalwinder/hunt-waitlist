import { describe, expect, it } from 'vitest'
import { extractFaq, parseBlocks, parseFrontmatter, parseInline, slugify, tableOfContents } from './markdown'

describe('parseFrontmatter', () => {
  it('reads key/value pairs and strips quotes', () => {
    const { data, body } = parseFrontmatter('---\ntitle: "Hello: world"\norder: 2\n---\nBody here')
    expect(data).toEqual({ title: 'Hello: world', order: '2' })
    expect(body).toBe('Body here')
  })

  it('returns the whole source when there is no frontmatter', () => {
    expect(parseFrontmatter('Just text').body).toBe('Just text')
  })
})

describe('parseInline', () => {
  it('parses bold, italic, code and links', () => {
    expect(parseInline('a **b** *c* `d` [e](/f)')).toEqual([
      { type: 'text', text: 'a ' },
      { type: 'bold', children: [{ type: 'text', text: 'b' }] },
      { type: 'text', text: ' ' },
      { type: 'italic', children: [{ type: 'text', text: 'c' }] },
      { type: 'text', text: ' ' },
      { type: 'code', text: 'd' },
      { type: 'text', text: ' ' },
      { type: 'link', href: '/f', children: [{ type: 'text', text: 'e' }] },
    ])
  })

  it('does not treat a lone asterisk as italics', () => {
    expect(parseInline('5 * 3 = 15')).toEqual([{ type: 'text', text: '5 * 3 = 15' }])
  })
})

describe('parseBlocks', () => {
  it('parses headings with unique ids', () => {
    const blocks = parseBlocks('## Same\n\n## Same\n\n### Third one')
    expect(blocks.map((b) => (b.type === 'heading' ? b.id : null))).toEqual(['same', 'same-2', 'third-one'])
  })

  it('parses lists, tables, callouts and the cta marker', () => {
    const blocks = parseBlocks(
      ['- one', '- two', '', '1. first', '2. second', '', '| A | B |', '| --- | --- |', '| 1 | 2 |', '', '> **Tip:** hi', '', '[[cta]]'].join('\n'),
    )
    expect(blocks.map((b) => b.type)).toEqual(['list', 'list', 'table', 'callout', 'cta'])
    const table = blocks[2]
    expect(table.type === 'table' && table.rows).toHaveLength(1)
    expect(blocks[1].type === 'list' && blocks[1].ordered).toBe(true)
  })

  it('ends a paragraph where a list starts', () => {
    const blocks = parseBlocks('Intro line\n- item')
    expect(blocks.map((b) => b.type)).toEqual(['paragraph', 'list'])
  })
})

describe('extractFaq', () => {
  it('pairs each ### question with its answer, only inside the FAQ section', () => {
    const blocks = parseBlocks(
      ['## Other', '### Not a question', 'Ignore me.', '## Frequently asked questions', '### Why?', 'Because **reasons**.', '### How?', 'Like this.'].join('\n'),
    )
    expect(extractFaq(blocks)).toEqual([
      { question: 'Why?', answer: 'Because reasons.' },
      { question: 'How?', answer: 'Like this.' },
    ])
  })
})

describe('helpers', () => {
  it('slugifies', () => {
    expect(slugify("Why doesn't anyone respond?")).toBe('why-doesnt-anyone-respond')
  })

  it('builds a table of contents from h2s only', () => {
    expect(tableOfContents(parseBlocks('## A\n### B\n## C')).map((t) => t.id)).toEqual(['a', 'c'])
  })
})
