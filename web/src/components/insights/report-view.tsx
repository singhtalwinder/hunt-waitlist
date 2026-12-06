 
import Link from 'next/link'
import { ArrowRight, Download } from 'lucide-react'
import { Chart, StatBlock, Tiles } from './chart'
import { chartValue, int, usd } from '@/lib/insights/format'
import type { ReportRow } from '@/lib/insights/report-types'
import { cardImagePath, ctaHref } from '@/lib/insights/seo'
import type { ChartSpec, Finding } from '@/lib/insights/types'

/** Exact figures for the table (the chart labels are shortened to fit). */
const tableValue = (unit: 'count' | 'percent' | 'usd', v: number) => (unit === 'count' ? int(v) : unit === 'usd' ? usd(v) : chartValue(unit, v))

/** The numbers behind a chart as a real table: readable by screen readers, search engines and answer engines. */
function ChartTable({ chart }: { chart: ChartSpec }) {
  const cell = 'px-3 py-2 text-sm'
  const head = 'px-3 py-2 text-left text-xs font-semibold uppercase tracking-wider text-gray-500'
  let header: string[] = []
  let rows: string[][] = []
  switch (chart.type) {
    case 'bars':
      header = ['', chart.unit === 'percent' ? 'Share' : chart.unit === 'usd' ? 'Median (USD)' : 'Roles']
      rows = chart.rows.map((r) => [r.label, tableValue(chart.unit, r.value)])
      break
    case 'range':
      header = ['', 'Lower quartile', 'Median', 'Upper quartile', 'Roles with pay']
      rows = chart.rows.map((r) => [r.label, usd(r.p25), usd(r.p50), usd(r.p75), int(r.n)])
      break
    case 'logos':
      header = ['Employer', 'New roles']
      rows = chart.rows.map((r) => [r.label, int(r.value)])
      break
    case 'map':
      header = ['Country', 'New roles']
      rows = chart.rows.map((r) => [r.label, int(r.value)])
      break
    case 'trend':
      header = ['', 'Value']
      rows = chart.points.map((p) => [p.label, tableValue(chart.unit, p.value)])
      break
  }
  return (
    <div className="overflow-x-auto rounded-xl border border-gray-200">
      <table className="w-full min-w-[20rem] border-collapse">
        <caption className="sr-only">{chart.title}</caption>
        <thead className="bg-gray-50">
          <tr>
            {header.map((h, i) => (
              <th key={i} scope="col" className={head}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-gray-100">
          {rows.map((r, i) => (
            <tr key={i}>
              {r.map((c, j) => (
                <td key={j} className={j === 0 ? `${cell} font-medium text-gray-900` : `${cell} text-gray-700`}>
                  {c}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

const slug = (id: string) => id.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').toLowerCase()

function FindingSection({ row, finding }: { row: ReportRow; finding: Finding }) {
  const cardId = slug(finding.id)
  const card = row.payload.cards.find((c) => c.id === cardId)
  return (
    <section id={cardId} className="scroll-mt-24 border-t border-gray-100 py-10">
      <h2 className="font-hunt mb-4 text-2xl font-bold leading-snug text-black">{finding.headline}</h2>
      {finding.detail && <p className="mb-5 leading-relaxed text-gray-600">{finding.detail}</p>}
      <figure className="mb-5">
        {finding.chart ? <Chart chart={finding.chart} /> : <StatBlock stat={finding.stat} />}
        <figcaption className="mt-2 flex items-center justify-between gap-4 text-sm text-gray-500">
          <span>{row.payload.frame.footer}</span>
          {card && (
            <a
              href={`${cardImagePath(row.kind, row.period_key, card.id)}${cardImagePath(row.kind, row.period_key, card.id).includes('?') ? '&' : '?'}download=1`}
              className="inline-flex items-center gap-1.5 font-medium text-primary hover:underline"
            >
              <Download className="h-4 w-4" aria-hidden="true" /> Download image
            </a>
          )}
        </figcaption>
      </figure>
      {finding.implication && (
        <p className="mb-5 rounded-xl bg-gray-50 px-4 py-3 leading-relaxed text-gray-700">
          <span className="font-semibold text-gray-900">What it suggests. </span>
          {finding.implication}
        </p>
      )}
      {finding.chart && (
        <details className="mb-4">
          <summary className="mb-3 cursor-pointer text-sm font-semibold text-gray-700">The data behind this chart</summary>
          <ChartTable chart={finding.chart} />
        </details>
      )}
      {finding.link && (
        <Link href={finding.link.href} className="inline-flex items-center gap-1.5 text-sm font-semibold text-primary hover:underline">
          {finding.link.label} <ArrowRight className="h-4 w-4" aria-hidden="true" />
        </Link>
      )}
    </section>
  )
}

/** The body of a report page. Used by the public page and the admin preview. */
export function ReportView({ row }: { row: ReportRow }) {
  const p = row.payload
  const base = `/insights/${row.kind}/${row.period_key}`
  return (
    <article>
      <header className="mb-8">
        <p className="mb-3 text-xs font-semibold uppercase tracking-wider text-primary">{p.frame.kicker}</p>
        <h1 className="font-hunt mb-4 text-4xl font-bold leading-[1.15] text-black md:text-5xl">{p.title}</h1>
        <p className="text-sm text-gray-500">
          {int(p.coverage.roles)} new {p.coverage.country ? `${p.coverage.country} ` : ''}roles at {int(p.coverage.employers)} employers
          {row.published_at && (
            <>
              {' '}
              · Published <time dateTime={row.published_at}>{new Date(row.published_at).toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC' })}</time>
            </>
          )}
        </p>
      </header>

      <section aria-label="Short answer" className="mb-8 rounded-2xl border border-gray-200 bg-gray-50 px-6 py-5">
        <p className="mb-1.5 text-xs font-semibold uppercase tracking-wider text-gray-500">The short answer</p>
        <p className="text-lg font-medium leading-8 text-gray-900">{p.tldr}</p>
      </section>

      <p className="mb-8 text-sm leading-relaxed text-gray-500">
        This is what Hunt sees: roles posted by the {int(p.coverage.employers)} employers it tracked in this period, counted from their career pages. It is not a census of {p.coverage.country === 'US' ? 'US' : 'all'} hiring,
        so each finding also says what it suggests for the wider market, and what it cannot show.{' '}
        <Link href="/insights/methodology" className="underline hover:text-primary">
          How we count
        </Link>
        .
      </p>

      {p.cards[0]?.template === 'cover' && p.cards[0].tiles && <Tiles tiles={p.cards[0].tiles} />}

      {p.findings.map((f) => (
        <FindingSection key={f.id} row={row} finding={f} />
      ))}

      {p.dataset && p.dataset.length > 0 && (
        <section id="data" className="scroll-mt-24 border-t border-gray-100 py-10">
          <h2 className="font-hunt mb-3 text-2xl font-bold text-black">Download the data</h2>
          <p className="mb-5 leading-relaxed text-gray-600">
            The tables behind this report, free to use with attribution to Hunt. Each figure is a count of job postings, not people.
          </p>
          <ul className="mb-4 flex flex-wrap gap-3">
            <li>
              <a href={`${base}/dataset?format=json`} className="inline-flex items-center gap-1.5 rounded-full bg-black px-4 py-2 text-sm font-medium text-white hover:bg-gray-800">
                <Download className="h-4 w-4" aria-hidden="true" /> All tables (JSON)
              </a>
            </li>
            {p.dataset.map((t) => (
              <li key={t.name}>
                <a href={`${base}/dataset?format=csv&table=${t.name}`} className="inline-flex items-center gap-1.5 rounded-full border border-gray-300 px-4 py-2 text-sm font-medium text-gray-700 hover:border-primary hover:text-primary">
                  <Download className="h-4 w-4" aria-hidden="true" /> {t.name.replace(/_/g, ' ')} (CSV)
                </a>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section id="method" className="scroll-mt-24 border-t border-gray-100 py-10">
        <h2 className="font-hunt mb-3 text-2xl font-bold text-black">How this was counted</h2>
        <ul className="mb-4 list-disc space-y-2 pl-5 leading-relaxed text-gray-600">
          {p.notes.map((n) => (
            <li key={n}>{n}</li>
          ))}
          <li>
            Compared with {p.coverage.baselineLabel}. Pay is the middle value of roles that state it, not an average, and only roles that
            state pay are included ({int(p.coverage.salaryRoles)} here).
          </li>
        </ul>
        <Link href="/insights/methodology" className="inline-flex items-center gap-1.5 text-sm font-semibold text-primary hover:underline">
          Read the full method <ArrowRight className="h-4 w-4" aria-hidden="true" />
        </Link>
      </section>

      <section className="rounded-2xl bg-black p-8 text-white">
        <h2 className="font-hunt mb-2 text-2xl font-bold">See the roles behind the numbers</h2>
        <p className="mb-5 text-gray-400">Hunt reads your resume, watches career pages directly and shows you the jobs you actually fit.</p>
        <Link href={ctaHref(row.kind, 'report')} className="inline-flex items-center gap-2 rounded-full bg-primary px-6 py-3 font-semibold text-white hover:bg-orange-600">
          Find jobs I actually fit <ArrowRight className="h-4 w-4" aria-hidden="true" />
        </Link>
      </section>
    </article>
  )
}
