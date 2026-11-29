import { requireAdmin } from '@/lib/auth'
import { selectAll } from '@/lib/db/paginate'
import { createServiceClient } from '@/lib/supabase/service'

function csvCell(value: unknown): string {
  const s = Array.isArray(value) ? value.join('; ') : value === null || value === undefined ? '' : String(value)
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

export async function GET() {
  await requireAdmin()
  const db = createServiceClient()
  type Row = { name: string; email: string; created_at: string; waitlist_details: Record<string, unknown>[] | Record<string, unknown> | null }
  const rows = await selectAll<Row>((from, to) =>
    db
      .from('waitlist')
      .select('name, email, created_at, waitlist_details(field, seniority, country, work_type, role_type, expected_pay)')
      .order('created_at')
      .range(from, to),
  )
  const header = ['name', 'email', 'joined', 'field', 'seniority', 'country', 'work_type', 'role_type', 'expected_pay']
  const lines = rows.map((r) => {
    const d = (Array.isArray(r.waitlist_details) ? r.waitlist_details[0] : r.waitlist_details) ?? {}
    return [r.name, r.email, r.created_at, d.field, d.seniority, d.country, d.work_type, d.role_type, d.expected_pay].map(csvCell).join(',')
  })
  return new Response([header.join(','), ...lines].join('\n'), {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="hunt-waitlist-${new Date().toISOString().slice(0, 10)}.csv"`,
    },
  })
}
