/**
 * Generates the blog's SVG diagrams into public/blog/*.svg.
 *
 *   npm run blog:diagrams
 *
 * Diagrams are plain SVG files (not inline React) so search engines can index them as images and
 * other sites can embed them. To add one: add an entry to DIAGRAMS, run the script, commit the SVG,
 * and reference it from a post with ![alt text](/blog/name.svg "Caption").
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'

const W = 1200
const PAD = 48
const FONT = "Inter, 'Segoe UI', -apple-system, Helvetica, Arial, sans-serif"

const C = {
  ink: '#111111',
  gray: '#57534e',
  mute: '#78716c',
  line: '#e7e5e4',
  panel: '#fafaf9',
  orange: '#FF4500',
  orangeSoft: '#FFF1EB',
  green: '#15803d',
  greenSoft: '#ecfdf3',
  red: '#b91c1c',
  redSoft: '#fef2f2',
  amber: '#b45309',
  amberSoft: '#fffbeb',
}

type Tone = 'neutral' | 'accent' | 'good' | 'bad' | 'warn'
const TONES: Record<Tone, { fill: string; stroke: string; ink: string }> = {
  neutral: { fill: C.panel, stroke: C.line, ink: C.ink },
  accent: { fill: C.orangeSoft, stroke: C.orange, ink: C.ink },
  good: { fill: C.greenSoft, stroke: C.green, ink: C.ink },
  bad: { fill: C.redSoft, stroke: C.red, ink: C.ink },
  warn: { fill: C.amberSoft, stroke: C.amber, ink: C.ink },
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

/** Rough text measurement: good enough to wrap labels inside boxes. */
function wrap(text: string, maxWidth: number, size: number, bold = false): string[] {
  const char = size * (bold ? 0.6 : 0.55)
  const perLine = Math.max(4, Math.floor(maxWidth / char))
  const words = text.split(' ')
  const lines: string[] = []
  let cur = ''
  for (const w of words) {
    const next = cur ? `${cur} ${w}` : w
    if (next.length > perLine && cur) {
      lines.push(cur)
      cur = w
    } else cur = next
  }
  if (cur) lines.push(cur)
  return lines
}

interface TextOpts {
  size?: number
  weight?: number
  fill?: string
  anchor?: 'start' | 'middle' | 'end'
  lineHeight?: number
}

/** Multi-line text block. Returns the svg and the height it occupies. */
function block(x: number, y: number, lines: string[], o: TextOpts = {}): { svg: string; height: number } {
  const size = o.size ?? 22
  const lh = (o.lineHeight ?? 1.32) * size
  const svg = lines
    .map(
      (l, i) =>
        `<text x="${x}" y="${(y + size + i * lh).toFixed(1)}" font-family="${FONT}" font-size="${size}" font-weight="${o.weight ?? 400}" fill="${o.fill ?? C.ink}" text-anchor="${o.anchor ?? 'start'}">${esc(l)}</text>`,
    )
    .join('')
  return { svg, height: lines.length * lh + (size - lh > 0 ? 0 : 0) }
}

function textHeight(lines: number, size: number, lineHeight = 1.32): number {
  return lines * size * lineHeight
}

function headerHeight(title: string, subtitle?: string): number {
  const t = wrap(title, W - PAD * 2, 36, true).length
  const s = subtitle ? wrap(subtitle, W - PAD * 2, 22).length : 0
  return Math.round(36 + textHeight(t, 36) + (s ? 6 + textHeight(s, 22) : 0) + 30)
}

function frame(title: string, subtitle: string | undefined, bodyHeight: number, body: string, note?: string) {
  const headerH = headerHeight(title, subtitle)
  const H = headerH + bodyHeight + 72
  const titleLines = wrap(title, W - PAD * 2, 36, true)
  let header = block(PAD, 36, titleLines, { size: 36, weight: 800 }).svg
  const titleH = textHeight(titleLines.length, 36)
  if (subtitle) header += block(PAD, 36 + titleH + 6, wrap(subtitle, W - PAD * 2, 22), { size: 22, fill: C.gray }).svg
  const footY = H - 26
  const foot =
    (note
      ? `<text x="${PAD}" y="${footY}" font-family="${FONT}" font-size="18" fill="${C.mute}" font-style="italic">${esc(note)}</text>`
      : '') +
    `<text x="${W - PAD}" y="${footY}" font-family="${FONT}" font-size="20" font-weight="800" fill="${C.ink}" text-anchor="end">hunt<tspan fill="${C.orange}">.</tspan>careers</text>`
  return { H, svg: { header, body, foot } }
}

function wrapSvg(title: string, desc: string, rawH: number, inner: string): string {
  const H = Math.ceil(rawH)
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-labelledby="t d">
<title id="t">${esc(title)}</title>
<desc id="d">${esc(desc)}</desc>
<rect x="1" y="1" width="${W - 2}" height="${H - 2}" rx="24" fill="#ffffff" stroke="${C.line}" stroke-width="2"/>
${inner}
</svg>
`
}

function offsetBody(frameInfo: ReturnType<typeof frame>, bodyTop: number): string {
  return frameInfo.svg.body.replace('__TOP__', String(bodyTop))
}

const arrow = (x1: number, y1: number, x2: number, y2: number, color = C.mute) => {
  const a = Math.atan2(y2 - y1, x2 - x1)
  const h = 10
  const p1 = [x2 - h * Math.cos(a - 0.45), y2 - h * Math.sin(a - 0.45)]
  const p2 = [x2 - h * Math.cos(a + 0.45), y2 - h * Math.sin(a + 0.45)]
  return `<line x1="${x1}" y1="${y1}" x2="${x2 - 4 * Math.cos(a)}" y2="${y2 - 4 * Math.sin(a)}" stroke="${color}" stroke-width="3" stroke-linecap="round"/><polygon points="${x2},${y2} ${p1[0].toFixed(1)},${p1[1].toFixed(1)} ${p2[0].toFixed(1)},${p2[1].toFixed(1)}" fill="${color}"/>`
}

// ---------------------------------------------------------------------------
// Templates
// ---------------------------------------------------------------------------

interface Step {
  title: string
  body: string
  tone?: Tone
}
interface StepsSpec {
  title: string
  subtitle?: string
  steps: Step[]
  note?: string
  alt: string
}

function steps(spec: StepsSpec): string {
  const n = spec.steps.length
  const gap = 40
  const boxW = (W - PAD * 2 - gap * (n - 1)) / n
  const innerW = boxW - 32
  const headerH = headerHeight(spec.title, spec.subtitle)
  const titleSize = n >= 5 ? 22 : 24
  const bodySize = n >= 5 ? 19 : 21
  const cards = spec.steps.map((s) => ({
    s,
    tl: wrap(s.title, innerW, titleSize, true),
    bl: wrap(s.body, innerW, bodySize),
  }))
  const contentH = Math.max(...cards.map((c) => 56 + textHeight(c.tl.length, titleSize) + 10 + textHeight(c.bl.length, bodySize))) + 24
  const f = frame(spec.title, spec.subtitle, contentH, '', spec.note)
  const top = headerH
  let body = ''
  cards.forEach((c, i) => {
    const x = PAD + i * (boxW + gap)
    const t = TONES[c.s.tone ?? 'neutral']
    body += `<rect x="${x}" y="${top}" width="${boxW}" height="${contentH}" rx="18" fill="${t.fill}" stroke="${t.stroke}" stroke-width="2.5"/>`
    body += `<circle cx="${x + 36}" cy="${top + 36}" r="18" fill="${c.s.tone === 'good' ? C.green : C.orange}"/><text x="${x + 36}" y="${top + 43}" font-family="${FONT}" font-size="20" font-weight="800" fill="#fff" text-anchor="middle">${i + 1}</text>`
    const ty = top + 62
    body += block(x + 16, ty, c.tl, { size: titleSize, weight: 800 }).svg
    body += block(x + 16, ty + textHeight(c.tl.length, titleSize) + 6, c.bl, { size: bodySize, fill: C.gray }).svg
    if (i < n - 1) body += arrow(x + boxW + 6, top + contentH / 2, x + boxW + gap - 6, top + contentH / 2)
  })
  return wrapSvg(spec.title, spec.alt, f.H, f.svg.header + body + f.svg.foot)
}

interface Zone {
  from: number
  to: number
  label: string
  tone: Tone
}
interface Marker {
  at: number
  title: string
  body?: string
}
interface TimelineSpec {
  title: string
  subtitle?: string
  zones: Zone[]
  markers: Marker[]
  note?: string
  alt: string
}

function timeline(spec: TimelineSpec): string {
  const x0 = 140
  const x1 = W - 140
  const headerH = headerHeight(spec.title, spec.subtitle)
  const markerW = 200
  const ml = spec.markers.map((m) => ({ m, tl: wrap(m.title, markerW, 22, true), bl: wrap(m.body ?? '', markerW, 19) }))
  const labelsH = Math.max(...ml.map((c) => textHeight(c.tl.length, 22) + (c.m.body ? 8 + textHeight(c.bl.length, 19) : 0)))
  const zoneH = Math.max(78, ...spec.zones.map((z) => textHeight(wrap(z.label, (z.to - z.from) * (x1 - x0) - 24, 21, true).length, 21) + 28))
  const bodyH = zoneH + 70 + 20 + labelsH
  const f = frame(spec.title, spec.subtitle, bodyH, '', spec.note)
  const zy = headerH
  const ay = zy + zoneH + 52
  const px = (p: number) => x0 + p * (x1 - x0)
  let body = ''
  for (const z of spec.zones) {
    const t = TONES[z.tone]
    const zx = px(z.from)
    const zw = px(z.to) - px(z.from)
    body += `<rect x="${zx}" y="${zy}" width="${zw}" height="${zoneH}" rx="14" fill="${t.fill}" stroke="${t.stroke}" stroke-width="2.5"/>`
    const lines = wrap(z.label, zw - 24, 21, true)
    const ty = zy + (zoneH - textHeight(lines.length, 21)) / 2 - 2
    body += block(zx + zw / 2, ty, lines, { size: 21, weight: 800, anchor: 'middle' }).svg
  }
  body += `<line x1="${x0 - 40}" y1="${ay}" x2="${x1 + 40}" y2="${ay}" stroke="${C.gray}" stroke-width="4" stroke-linecap="round"/>`
  body += arrow(x1 + 20, ay, x1 + 48, ay, C.gray)
  for (const c of ml) {
    const x = px(c.m.at)
    body += `<circle cx="${x}" cy="${ay}" r="13" fill="${C.orange}" stroke="#fff" stroke-width="4"/>`
    body += `<line x1="${x}" y1="${zy + zoneH}" x2="${x}" y2="${ay - 14}" stroke="${C.line}" stroke-width="2" stroke-dasharray="4 5"/>`
    body += block(x, ay + 30, c.tl, { size: 22, weight: 800, anchor: 'middle' }).svg
    if (c.m.body) body += block(x, ay + 30 + textHeight(c.tl.length, 22) + 6, c.bl, { size: 19, fill: C.gray, anchor: 'middle' }).svg
  }
  return wrapSvg(spec.title, spec.alt, f.H, f.svg.header + body + f.svg.foot)
}

interface FunnelRow {
  stage: string
  width: number
  b: string
  c: string
  tone?: Tone
}
interface FunnelSpec {
  title: string
  subtitle?: string
  headers: [string, string, string]
  rows: FunnelRow[]
  note?: string
  alt: string
}

function funnel(spec: FunnelSpec): string {
  const colA = { x: PAD, w: 330 }
  const colB = { x: 420, w: 350 }
  const colC = { x: 810, w: W - PAD - 810 }
  const headerH = headerHeight(spec.title, spec.subtitle)
  const rows = spec.rows.map((r) => {
    const bl = wrap(r.b, colB.w, 21)
    const cl = wrap(r.c, colC.w, 21)
    const sl = wrap(r.stage, colA.w * r.width - 28, 21, true)
    const h = Math.max(textHeight(bl.length, 21), textHeight(cl.length, 21), textHeight(sl.length, 21) + 24, 72) + 20
    return { r, bl, cl, sl, h }
  })
  const bodyH = 48 + rows.reduce((a, r) => a + r.h + 14, 0)
  const f = frame(spec.title, spec.subtitle, bodyH, '', spec.note)
  let body = ''
  const heads = spec.headers
  ;[colA, colB, colC].forEach((col, i) => {
    body += `<text x="${col.x}" y="${headerH + 24}" font-family="${FONT}" font-size="18" font-weight="800" fill="${C.mute}" letter-spacing="1.5">${esc(heads[i].toUpperCase())}</text>`
  })
  let y = headerH + 48
  for (const row of rows) {
    const t = TONES[row.r.tone ?? 'accent']
    const bw = colA.w * row.r.width
    const bx = colA.x + (colA.w - bw) / 2
    body += `<rect x="${bx}" y="${y}" width="${bw}" height="${row.h}" rx="14" fill="${C.orange}" opacity="${0.55 + 0.45 * row.r.width}"/>`
    const sy = y + (row.h - textHeight(row.sl.length, 21)) / 2 - 3
    body += block(colA.x + colA.w / 2, sy, row.sl, { size: 21, weight: 800, fill: '#fff', anchor: 'middle' }).svg
    body += `<rect x="${colB.x - 14}" y="${y}" width="${colB.w + 28}" height="${row.h}" rx="14" fill="${C.panel}" stroke="${C.line}" stroke-width="2"/>`
    body += block(colB.x, y + (row.h - textHeight(row.bl.length, 21)) / 2 - 3, row.bl, { size: 21, fill: C.gray }).svg
    body += `<rect x="${colC.x - 14}" y="${y}" width="${colC.w + 28}" height="${row.h}" rx="14" fill="${t.fill}" stroke="${t.stroke}" stroke-width="2"/>`
    body += block(colC.x, y + (row.h - textHeight(row.cl.length, 21)) / 2 - 3, row.cl, { size: 21, weight: 600 }).svg
    y += row.h + 14
  }
  return wrapSvg(spec.title, spec.alt, f.H, f.svg.header + body + f.svg.foot)
}

interface Card {
  head: string
  sub?: string
  bullets: string[]
  tone?: Tone
}
interface CardsSpec {
  title: string
  subtitle?: string
  cards: Card[]
  note?: string
  alt: string
}

function cards(spec: CardsSpec): string {
  const n = spec.cards.length
  const gap = 28
  const cw = (W - PAD * 2 - gap * (n - 1)) / n
  const headerH = headerHeight(spec.title, spec.subtitle)
  const bullet = n >= 3 ? 20 : 22
  const laid = spec.cards.map((c) => {
    const hl = wrap(c.head, cw - 40, 26, true)
    const sl = c.sub ? wrap(c.sub, cw - 40, 19) : []
    const bl = c.bullets.map((b) => wrap(b, cw - 76, bullet))
    const h =
      28 + textHeight(hl.length, 26) + (sl.length ? 6 + textHeight(sl.length, 19) : 0) + 20 + bl.reduce((a, l) => a + textHeight(l.length, bullet) + 12, 0) + 16
    return { c, hl, sl, bl, h }
  })
  const contentH = Math.max(...laid.map((l) => l.h))
  const f = frame(spec.title, spec.subtitle, contentH, '', spec.note)
  let body = ''
  laid.forEach((l, i) => {
    const x = PAD + i * (cw + gap)
    const t = TONES[l.c.tone ?? 'neutral']
    body += `<rect x="${x}" y="${headerH}" width="${cw}" height="${contentH}" rx="18" fill="${t.fill}" stroke="${t.stroke}" stroke-width="2.5"/>`
    let y = headerH + 22
    body += block(x + 20, y, l.hl, { size: 26, weight: 800 }).svg
    y += textHeight(l.hl.length, 26)
    if (l.sl.length) {
      y += 6
      body += block(x + 20, y, l.sl, { size: 19, fill: C.mute }).svg
      y += textHeight(l.sl.length, 19)
    }
    y += 20
    for (const b of l.bl) {
      body += `<circle cx="${x + 28}" cy="${y + bullet * 0.62}" r="5" fill="${C.orange}"/>`
      body += block(x + 48, y, b, { size: bullet, fill: C.gray }).svg
      y += textHeight(b.length, bullet) + 12
    }
  })
  return wrapSvg(spec.title, spec.alt, f.H, f.svg.header + body + f.svg.foot)
}

interface QItem {
  label: string
  x: number
  y: number
  tone?: Tone
  dx?: number
  dy?: number
  anchor?: 'start' | 'middle' | 'end'
}
interface QuadSpec {
  title: string
  subtitle?: string
  xLabels: [string, string]
  yLabels: [string, string]
  items: QItem[]
  note?: string
  alt: string
}

function quadrant(spec: QuadSpec): string {
  const headerH = headerHeight(spec.title, spec.subtitle)
  const px0 = 150
  const px1 = W - 60
  const plotH = 470
  const py0 = headerH + 10
  const py1 = py0 + plotH
  const f = frame(spec.title, spec.subtitle, plotH + 70, '', spec.note)
  let body = ''
  body += `<rect x="${px0}" y="${py0}" width="${px1 - px0}" height="${plotH}" rx="14" fill="${C.panel}" stroke="${C.line}" stroke-width="2"/>`
  body += `<line x1="${(px0 + px1) / 2}" y1="${py0}" x2="${(px0 + px1) / 2}" y2="${py1}" stroke="${C.line}" stroke-width="2" stroke-dasharray="6 6"/>`
  body += `<line x1="${px0}" y1="${(py0 + py1) / 2}" x2="${px1}" y2="${(py0 + py1) / 2}" stroke="${C.line}" stroke-width="2" stroke-dasharray="6 6"/>`
  body += `<text x="${px0}" y="${py1 + 36}" font-family="${FONT}" font-size="20" font-weight="700" fill="${C.gray}">${esc(spec.xLabels[0])}</text>`
  body += `<text x="${px1}" y="${py1 + 36}" font-family="${FONT}" font-size="20" font-weight="700" fill="${C.gray}" text-anchor="end">${esc(spec.xLabels[1])}</text>`
  body += `<text x="${px0 - 18}" y="${py0 + 22}" font-family="${FONT}" font-size="20" font-weight="700" fill="${C.gray}" text-anchor="end">${esc(spec.yLabels[0])}</text>`
  body += `<text x="${px0 - 18}" y="${py1 - 4}" font-family="${FONT}" font-size="20" font-weight="700" fill="${C.gray}" text-anchor="end">${esc(spec.yLabels[1])}</text>`
  for (const it of spec.items) {
    const cx = px0 + it.x * (px1 - px0)
    const cy = py1 - it.y * plotH
    const t = TONES[it.tone ?? 'neutral']
    const fill = it.tone === 'accent' ? C.orange : it.tone === 'good' ? C.green : C.gray
    body += `<circle cx="${cx}" cy="${cy}" r="14" fill="${fill}" stroke="#fff" stroke-width="4"/>`
    void t
    body += `<text x="${cx + (it.dx ?? 24)}" y="${cy + (it.dy ?? 7)}" font-family="${FONT}" font-size="22" font-weight="700" fill="${C.ink}" text-anchor="${it.anchor ?? 'start'}">${esc(it.label)}</text>`
  }
  return wrapSvg(spec.title, spec.alt, f.H, f.svg.header + body + f.svg.foot)
}

interface Question {
  q: string
  /** Which answer is the problem. */
  bad: 'yes' | 'no'
  outcome: string
}
interface CheckSpec {
  title: string
  subtitle?: string
  questions: Question[]
  final: string
  note?: string
  alt: string
}

function checkflow(spec: CheckSpec): string {
  const headerH = headerHeight(spec.title, spec.subtitle)
  const qx = PAD
  const qw = 640
  const ox = qx + qw + 70
  const ow = W - PAD - ox
  const rows = spec.questions.map((q) => {
    const ql = wrap(q.q, qw - 96, 23, true)
    const ol = wrap(q.outcome, ow - 70, 20)
    const h = Math.max(textHeight(ql.length, 23) + 30, textHeight(ol.length, 20) + 30, 78)
    return { q, ql, ol, h }
  })
  const finalLines = wrap(spec.final, W - PAD * 2 - 60, 24, true)
  const finalH = textHeight(finalLines.length, 24) + 36
  const gap = 36
  const bodyH = rows.reduce((a, r) => a + r.h + gap, 0) + finalH
  const f = frame(spec.title, spec.subtitle, bodyH, '', spec.note)
  let body = ''
  let y = headerH
  rows.forEach((r, i) => {
    body += `<rect x="${qx}" y="${y}" width="${qw}" height="${r.h}" rx="16" fill="#fff" stroke="${C.ink}" stroke-width="2.5"/>`
    body += `<circle cx="${qx + 38}" cy="${y + r.h / 2}" r="18" fill="${C.orange}"/><text x="${qx + 38}" y="${y + r.h / 2 + 7}" font-family="${FONT}" font-size="20" font-weight="800" fill="#fff" text-anchor="middle">${i + 1}</text>`
    body += block(qx + 76, y + (r.h - textHeight(r.ql.length, 23)) / 2 - 3, r.ql, { size: 23, weight: 800 }).svg
    // Exit branch.
    const badLabel = r.q.bad === 'no' ? 'No' : 'Yes'
    const goodLabel = r.q.bad === 'no' ? 'Yes' : 'No'
    body += arrow(qx + qw + 4, y + r.h / 2, ox - 6, y + r.h / 2, C.red)
    body += `<text x="${qx + qw + 36}" y="${y + r.h / 2 - 10}" font-family="${FONT}" font-size="18" font-weight="800" fill="${C.red}" text-anchor="middle">${badLabel}</text>`
    body += `<rect x="${ox}" y="${y}" width="${ow}" height="${r.h}" rx="16" fill="${C.redSoft}" stroke="${C.red}" stroke-width="2.5"/>`
    body += block(ox + 20, y + (r.h - textHeight(r.ol.length, 20)) / 2 - 3, r.ol, { size: 20, weight: 600 }).svg
    // Continue downward.
    body += arrow(qx + qw / 2, y + r.h + 2, qx + qw / 2, y + r.h + gap - 4, C.green)
    body += `<text x="${qx + qw / 2 + 16}" y="${y + r.h + gap - 10}" font-family="${FONT}" font-size="18" font-weight="800" fill="${C.green}">${goodLabel}</text>`
    y += r.h + gap
  })
  body += `<rect x="${qx}" y="${y}" width="${W - PAD * 2}" height="${finalH}" rx="16" fill="${C.greenSoft}" stroke="${C.green}" stroke-width="2.5"/>`
  body += block(W / 2, y + (finalH - textHeight(finalLines.length, 24)) / 2 - 3, finalLines, { size: 24, weight: 800, anchor: 'middle' }).svg
  return wrapSvg(spec.title, spec.alt, f.H, f.svg.header + body + f.svg.foot)
}

void offsetBody

// ---------------------------------------------------------------------------
// Diagrams
// ---------------------------------------------------------------------------

const DIAGRAMS: Record<string, string> = {
  'application-timing-window': timeline({
    title: 'Why applying late gets silence: the hiring window',
    subtitle: 'Where your application lands in a typical hiring process',
    zones: [
      { from: 0, to: 0.3, label: 'Best odds: applications read as they arrive', tone: 'good' },
      { from: 0.3, to: 0.62, label: 'Pipeline narrowing: shortlist forming', tone: 'warn' },
      { from: 0.62, to: 1, label: 'Often too late: team is interviewing', tone: 'bad' },
    ],
    markers: [
      { at: 0, title: 'Job posted', body: 'Recruiter starts reviewing' },
      { at: 0.3, title: 'Shortlist built', body: 'Screening calls booked' },
      { at: 0.62, title: 'Interviews', body: 'Hiring team meets the shortlist' },
      { at: 1, title: 'Offer', body: 'Search closes' },
    ],
    note: 'Illustrative. Timing varies by company, role and seniority.',
    alt: 'Timeline of a hiring process from job posted to offer, showing that applying in the first days has the best odds and applying once interviews begin is often too late.',
  }),

  'what-an-ats-does': steps({
    title: 'What an ATS does, and who actually decides',
    subtitle: 'Most applicant tracking systems organize applications. People make the call.',
    steps: [
      { title: 'You apply', body: 'Resume plus form answers go in.' },
      { title: 'ATS stores it', body: 'It parses details and lets recruiters search and sort.' },
      { title: 'Knockout questions', body: 'Employer-set rules, such as work authorization or location.', tone: 'warn' },
      { title: 'Recruiter reviews', body: 'A person reads for fit with the requirements.' },
      { title: 'A human decides', body: 'Who moves on is a people decision.', tone: 'good' },
    ],
    note: 'Some employers add AI ranking tools; they still try to estimate fit.',
    alt: 'Five-step flow showing an application passing through an ATS that stores it, optional knockout questions, then a recruiter and a human decision.',
  }),

  'how-recruiters-screen': steps({
    title: 'The first-pass skim: four checks recruiters run in seconds',
    subtitle: 'Fit they can defend to a hiring manager',
    steps: [
      { title: 'Recent role match?', body: 'Title, scope and level of your latest work.' },
      { title: 'Must-haves present?', body: 'The core skills and tools in the posting.' },
      { title: 'Does the story make sense?', body: 'Progression, tenure and why this role is next.' },
      { title: 'Any blockers?', body: 'Location, authorization, salary, seniority.', tone: 'warn' },
      { title: 'Maybe pile', body: 'Passes all four: gets a closer read.', tone: 'good' },
    ],
    note: 'Based on how recruiters describe first-pass screening.',
    alt: 'Flow of four checks a recruiter runs on a resume: recent role match, must-haves, story, blockers, leading to the maybe pile.',
  }),

  'spray-vs-targeted': cards({
    title: 'Spray and pray vs. targeted: what the recruiter sees',
    cards: [
      {
        head: 'Spray and pray',
        sub: 'Dozens of applications a week',
        tone: 'bad',
        bullets: [
          'Several unrelated roles at the same company',
          'Generic resume, no clear match',
          'Applied weeks after the posting',
          'Reads as: will take anything',
        ],
      },
      {
        head: 'Targeted',
        sub: 'A handful of applications a week',
        tone: 'good',
        bullets: [
          'One or two roles that fit, per company',
          'Most relevant work first',
          'Applied in the first days',
          'Reads as: chose this role on purpose',
        ],
      },
    ],
    alt: 'Two-column comparison of mass applying versus targeted applying and the signal each sends to a recruiter.',
  }),

  'same-title-different-job': cards({
    title: 'Same title, different job: "Operations"',
    subtitle: 'Job boards file all three under one category. Recruiters do not.',
    cards: [
      {
        head: 'Marketplace',
        sub: 'Operations',
        tone: 'accent',
        bullets: ['Balancing supply and demand', 'Trust, safety and disputes', 'Logistics between two sides'],
      },
      {
        head: 'Payments',
        sub: 'Operations',
        tone: 'accent',
        bullets: ['Risk and compliance', 'Payment partner management', 'Reconciliation and disputes'],
      },
      {
        head: 'SaaS startup',
        sub: 'Business operations',
        tone: 'accent',
        bullets: ['Planning and reporting', 'Finance and sales partnering', 'Internal tools and process'],
      },
    ],
    note: 'Examples. Scope varies by company.',
    alt: 'Three columns showing that operations at a marketplace, a payments company and a SaaS startup are different jobs with different responsibilities.',
  }),

  'is-this-job-real': checkflow({
    title: 'Is this job real? A 60-second check',
    subtitle: 'No single sign proves a ghost job. Several together are a strong hint.',
    questions: [
      { q: "Is it on the company's own career page?", bad: 'no', outcome: 'Be cautious: the company may not be actively running it.' },
      { q: 'Was it posted in the last few days?', bad: 'no', outcome: 'Older postings go stale. Check for reposts.' },
      { q: 'Does it name a team, manager or project?', bad: 'no', outcome: 'Vague text can mean a resume-collecting listing.' },
      { q: 'Recent layoffs or a hiring freeze at the company?', bad: 'yes', outcome: 'The headcount may not be funded.' },
    ],
    final: 'Probably real: apply early, and only if you fit the role.',
    alt: 'Four-question flowchart for spotting ghost jobs: on the career page, recently posted, names a team, no layoffs or freeze; failing a check flags caution, passing all means likely real.',
  }),

  'should-i-apply-flow': checkflow({
    title: 'Should I apply? The fit check in four questions',
    subtitle: 'Do it in five minutes, before you spend time on a resume',
    questions: [
      { q: 'Can I point to resume evidence for the core requirement?', bad: 'no', outcome: 'Skip it. No edit fixes a missing core.' },
      { q: 'Do I meet most of the must-haves?', bad: 'no', outcome: 'Probably skip, or apply only with a believable bridge.' },
      { q: "Is there a blocker I can't change?", bad: 'yes', outcome: 'Skip: location, authorization, level or salary.' },
      { q: 'Can I explain any gap in one sentence?', bad: 'no', outcome: 'Think twice: the gap will be the first question.' },
    ],
    final: 'Apply. Lead with your strongest evidence, and apply early.',
    alt: 'Flowchart of four questions to decide whether to apply to a job: core requirement evidence, must-haves, blockers and explaining gaps.',
  }),

  'hiring-pipeline-narrows': funnel({
    title: 'How the pipeline narrows, and where you stand',
    subtitle: 'The earlier you apply, the wider the pool you are reviewed in',
    headers: ['Stage', "What's happening", 'Where you stand'],
    rows: [
      { stage: 'Applications arrive', width: 1, b: 'Recruiter reviews as they come in.', c: 'Best position: closest read.', tone: 'good' },
      { stage: 'Recruiter review', width: 0.85, b: 'Strong fits are flagged.', c: 'Still good: pipeline is open.', tone: 'good' },
      { stage: 'Shortlist and screens', width: 0.7, b: 'Calls are booked with the shortlist.', c: 'Narrowing: later applicants compete for what is left.', tone: 'warn' },
      { stage: 'Interviews', width: 0.55, b: 'Hiring team meets finalists.', c: 'Low odds unless the role is hard to fill.', tone: 'bad' },
    ],
    note: 'Illustrative. Real processes differ by company.',
    alt: 'Funnel showing hiring stages from applications arriving to interviews, with your position being strongest early and weakest once interviews have started.',
  }),

  'where-jobs-appear': steps({
    title: 'Where a job shows up first',
    subtitle: 'The company career page is the source. Job boards come later, or never.',
    steps: [
      { title: 'Recruiter opens the role', body: 'Created in the company ATS.' },
      { title: 'Career page goes live', body: 'Earliest public listing, direct from the employer.', tone: 'good' },
      { title: 'Boards pick it up', body: 'Aggregators and job boards list it later.' },
      { title: 'Some never get posted', body: 'Not every company pays to advertise on big boards.', tone: 'warn' },
    ],
    alt: 'Four-step flow showing a job appearing first on the company career page, later on job boards, and sometimes never on big boards.',
  }),

  'job-sources-compared': quadrant({
    title: 'Job sources compared: earliness vs. effort',
    subtitle: 'A qualitative view, not measured data',
    xLabels: ['Low effort', 'High effort'],
    yLabels: ['Early', 'Late'],
    items: [
      { label: 'Matching tool (career pages)', x: 0.12, y: 0.86, tone: 'accent', dx: 24 },
      { label: 'Company career pages', x: 0.82, y: 0.9, tone: 'good', dx: -24, anchor: 'end' },
      { label: 'Referrals', x: 0.9, y: 0.7, tone: 'good', dx: -24, anchor: 'end' },
      { label: 'Recruiters', x: 0.2, y: 0.48, dx: 24 },
      { label: 'Niche boards', x: 0.55, y: 0.38, dx: 24 },
      { label: 'General boards', x: 0.36, y: 0.14, dx: 24 },
    ],
    note: 'Qualitative placement based on how each source typically works.',
    alt: 'Quadrant chart placing job sources by effort and earliness: matching tools and company career pages are early, general job boards are later.',
  }),

  'easy-apply-or-direct': checkflow({
    title: 'Easy Apply or the company page?',
    subtitle: 'One-click is a tool with a narrow sweet spot',
    questions: [
      { q: 'Do I clearly fit the core requirements?', bad: 'no', outcome: 'Skip it, whichever button you would use.' },
      { q: 'Was the role posted in the last day or two?', bad: 'no', outcome: 'Competition is likely high. Prefer a referral or skip.' },
      { q: "Is it also on the company's own career page?", bad: 'yes', outcome: 'Apply there: smaller pool and more control.' },
    ],
    final: 'Easy Apply is fine: tailor the resume, answer screening questions, then follow up.',
    alt: 'Flowchart helping decide between LinkedIn Easy Apply and the company career page: fit, freshness and whether the role is on the company site.',
  }),

  'follow-up-timeline': timeline({
    title: 'A follow-up cadence that does not annoy anyone',
    zones: [
      { from: 0, to: 0.27, label: 'Wait', tone: 'neutral' },
      { from: 0.27, to: 0.62, label: 'Follow up, once or twice', tone: 'good' },
      { from: 0.62, to: 1, label: 'Move on', tone: 'warn' },
    ],
    markers: [
      { at: 0, title: 'Day 0', body: 'Apply, ideally in the first days' },
      { at: 0.27, title: 'About day 7', body: 'Short note to recruiter or manager' },
      { at: 0.62, title: 'About day 14', body: 'One last check-in' },
      { at: 1, title: 'Day 21', body: 'Assume no, keep applying' },
    ],
    note: 'A rule of thumb, not a rule. If they gave you a timeline, follow theirs.',
    alt: 'Timeline of follow-up timing after applying: wait to about day 7, follow up once or twice by about day 14, then move on around day 21.',
  }),

  'master-resume-to-tailored': steps({
    title: 'Tailoring in 15 minutes: from master resume to tailored version',
    steps: [
      { title: 'Master resume', body: 'Every role, project and result you have.' },
      { title: 'Pick 3 to 5 core requirements', body: 'From the posting, not the wish list.' },
      { title: 'Match real evidence', body: 'Specific work that proves each one.' },
      { title: 'Reorder and reword', body: 'Best evidence first, posting language where true.', tone: 'accent' },
      { title: 'Tailored version', body: 'Cut the rest. Save one per company.', tone: 'good' },
    ],
    alt: 'Five-step process for tailoring a resume: start from a master resume, pick core requirements, match evidence, reorder and reword, and save a tailored version.',
  }),

  'why-hiring-takes-weeks': steps({
    title: 'Why hiring takes weeks: where the delays hide',
    subtitle: 'Each stage has its own wait, and none of them is personal',
    steps: [
      { title: 'Headcount approved', body: 'Budgets get reviewed and shifted.', tone: 'warn' },
      { title: 'Recruiter screens', body: 'One recruiter, many open roles.', tone: 'warn' },
      { title: 'Interviews', body: 'Aligning four or five calendars.', tone: 'warn' },
      { title: 'Team debrief', body: 'Waiting to compare more candidates.', tone: 'warn' },
      { title: 'Offer and checks', body: 'Approvals, references and background checks.', tone: 'warn' },
    ],
    note: 'Keep applying while you wait.',
    alt: 'Five hiring stages, headcount approval, recruiter screens, interviews, team debrief and offer checks, each with a common cause of delay.',
  }),

  'job-search-funnel-diagnosis': funnel({
    title: 'Where is your job search leaking?',
    subtitle: 'Find the stage with the biggest drop and fix that first',
    headers: ['Stage', 'If it leaks, it usually means', 'Fix first'],
    rows: [
      { stage: 'Applications to replies', width: 1, b: 'Applying late, weak fit, or applying to too many roles.', c: 'Apply earlier, narrow to roles you fit.', tone: 'accent' },
      { stage: 'Replies to interviews', width: 0.82, b: 'Resume promises more than you can discuss; mismatched expectations.', c: 'Prepare a 60-second pitch, align on salary and location early.', tone: 'accent' },
      { stage: 'Interviews to final rounds', width: 0.64, b: 'Thin evidence, little preparation for the role.', c: 'Rehearse stories with results. Research the team.', tone: 'accent' },
      { stage: 'Finals to offers', width: 0.5, b: 'Small gaps: motivation, references, expectations.', c: 'Show impact and enthusiasm. Keep other processes alive.', tone: 'accent' },
    ],
    note: 'Track one change at a time so you learn what worked.',
    alt: 'Four-stage job search funnel with the usual cause of a leak and the first fix at each stage, from applications to replies through to offers.',
  }),
}

const out = path.join(process.cwd(), 'public', 'blog')
mkdirSync(out, { recursive: true })
for (const [name, svg] of Object.entries(DIAGRAMS)) {
  writeFileSync(path.join(out, `${name}.svg`), svg)
  console.log(`wrote public/blog/${name}.svg`)
}
