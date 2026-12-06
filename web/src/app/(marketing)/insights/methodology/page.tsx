import type { Metadata } from 'next'
import Link from 'next/link'
import { CORRECTIONS } from '@/lib/insights/corrections'

const TITLE = 'How Hunt Insights counts hiring | Hunt'
const DESCRIPTION = 'What Hunt Insights counts, what it leaves out, how pay and changes are calculated, and how corrections are handled.'

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: '/insights/methodology' },
  openGraph: { title: TITLE, description: DESCRIPTION, url: '/insights/methodology', siteName: 'Hunt', type: 'article' },
}

const h2 = 'font-hunt mb-3 mt-10 text-2xl font-bold text-black'
const p = 'mb-4 leading-relaxed text-gray-700'
const ul = 'mb-4 list-disc space-y-2 pl-5 leading-relaxed text-gray-700'

export default function MethodologyPage() {
  return (
    <main>
      <div className="mx-auto max-w-3xl px-6 pb-20 pt-12 md:pt-16">
        <p className="mb-3 text-xs font-semibold uppercase tracking-wider text-primary">Method</p>
        <h1 className="font-hunt mb-6 text-4xl font-bold leading-tight text-black md:text-5xl">How Hunt Insights counts hiring</h1>
        <p className="mb-4 text-lg leading-relaxed text-gray-700">
          Hunt reads company career pages and applicant tracking systems directly. Every figure in an insight is a count of job postings
          found that way, never a count of people hired, and never a survey.
        </p>

        <h2 className={h2}>What this is, and is not</h2>
        <p className={p}>
          These are findings about the employers Hunt tracks, not statistics about the whole US labor market. Hunt follows thousands of
          employers through their career pages, which leans toward companies that post openly online and toward the applicant tracking
          systems Hunt reads best. Small employers, and employers that hire by word of mouth or through agencies, are under-represented.
        </p>
        <p className={p}>
          So every finding is stated as what is true on Hunt, followed by what it suggests for the wider market and what it cannot show.
          The suggestions are deliberately hedged: a pattern across many employers is a signal worth watching, not a measurement of US
          hiring. Government surveys such as JOLTS count openings, hires and quits across the whole economy and remain the reference for
          that.
        </p>

        <h2 className={h2}>What is counted</h2>
        <ul className={ul}>
          <li>
            <strong>Roles located in the United States.</strong> A role listed in several countries counts if the US is one of them.
            Other countries are left out because pay, remote share and role mix are not comparable across them, and most outside-US
            roles have no stated pay.
          </li>
          <li>
            <strong>By the date the employer posted the role.</strong> A role Hunt first found today but the employer posted three
            weeks ago belongs to the earlier period. Hunt is new, so its own first-seen date says nothing about the market.
          </li>
          <li>
            <strong>Roles Hunt had found by the time the report was built.</strong> A role posted on Sunday and found on Tuesday is not
            in the weekly report built on Monday. Reports are not revised for late finds; see corrections below.
          </li>
          <li>
            <strong>Employers, not agencies.</strong> Staffing and recruitment firms are excluded, because they post on behalf of other
            employers and would distort volume, pay and who is hiring.
          </li>
        </ul>

        <h2 className={h2}>How changes are measured</h2>
        <p className={p}>
          Hunt keeps adding employers, so this week&rsquo;s raw count would beat last week&rsquo;s even if hiring were flat. Every change
          compares only employers Hunt was already tracking before the earlier period began, in both periods. Shares (for example,
          the share of roles that are remote) are calculated over the whole period.
        </p>

        <h2 className={h2}>How pay is calculated</h2>
        <ul className={ul}>
          <li>Only roles that state pay are included. About one role in ten does, so pay figures describe those roles, not all roles.</li>
          <li>Pay is the midpoint of the stated range, converted to US dollars at the exchange rates recorded with the report. Only plausible annual figures between $10,000 and $1,000,000 are used; hourly rates and placeholders are left out.</li>
          <li>Identical pay for the same job title at one employer counts once, and one employer adds at most three pay figures per role family, so a single employer posting hundreds of the same role cannot set the median.</li>
          <li>Figures are medians and quartiles, never averages. A pay figure needs at least 15 roles behind it, a share at least 20.</li>
        </ul>

        <h2 className={h2}>What &ldquo;listed&rdquo; does and does not mean</h2>
        <p className={p}>
          Nobody tells Hunt who was hired. When a role stays on a careers page for a long time, is re-listed, or is edited, Hunt can see
          that, and reports it in neutral terms: listed, stayed up, re-listed, taken down. These are signals about postings. They are
          not evidence that an employer cannot hire, and they are reported only in aggregate. Roles are also left up for ordinary
          reasons, including pipeline hiring and administrative delay. Workday postings are left out of these figures because Workday
          shows only relative dates (&ldquo;posted 30+ days ago&rdquo;).
        </p>

        <h2 className={h2}>Other rules</h2>
        <ul className={ul}>
          <li>Job titles must appear at five or more employers before they are listed, so one employer&rsquo;s repeated postings do not set a trend.</li>
          <li>General applications, talent pools and a title repeated ten or more times by one employer are not counted as open roles in listing-time figures.</li>
          <li>Reports are frozen when built. The numbers on a published page do not change when Hunt later finds more roles.</li>
        </ul>

        <h2 className={h2}>Using the data</h2>
        <p className={p}>
          Monthly, quarterly and yearly reports include downloadable tables. You are welcome to quote and chart them with attribution to
          Hunt (hunt.careers) and a link to the report. Questions or corrections: reply to any Hunt email or find us on X.
        </p>

        <h2 className={h2}>Corrections</h2>
        {CORRECTIONS.length === 0 ? (
          <p className={p}>No corrections so far. If a published figure is wrong, it is fixed in place and listed here.</p>
        ) : (
          <ul className={ul}>
            {CORRECTIONS.map((c) => (
              <li key={`${c.date}-${c.report}`}>
                <time dateTime={c.date}>{c.date}</time> · <Link href={`/insights/${c.report}`} className="text-primary hover:underline">{c.report}</Link>: {c.note}
              </li>
            ))}
          </ul>
        )}

        <p className="mt-10 text-sm text-gray-500">
          <Link href="/insights" className="font-medium text-primary hover:underline">
            Back to insights
          </Link>
        </p>
      </div>
    </main>
  )
}
