import { ago, PageHeader, Table, Td } from '@/components/admin/ui'
import { createServiceClient } from '@/lib/supabase/service'

export default async function WaitlistPage() {
  const db = createServiceClient()
  const [{ data: rows, count }, { data: users }] = await Promise.all([
    db
      .from('waitlist')
      .select('id, name, email, created_at, waitlist_details(field, seniority, country, work_type, role_type, expected_pay)', { count: 'exact' })
      .order('created_at', { ascending: false })
      .limit(500),
    db.from('profiles').select('email'),
  ])
  const signedUp = new Set((users ?? []).map((u) => u.email.toLowerCase()))

  return (
    <>
      <PageHeader title="Waitlist" description={`${count ?? 0} people. Showing the newest 500.`}>
        <a href="/admin/waitlist/export" className="rounded-md border border-slate-200 bg-white px-3 py-1.5 text-sm hover:bg-slate-50">
          Export CSV
        </a>
      </PageHeader>
      <Table head={['Name', 'Email', 'Field', 'Seniority', 'Country', 'Work type', 'Account', 'Joined']} empty="No signups yet.">
        {(rows ?? []).map((r) => {
          const d = (Array.isArray(r.waitlist_details) ? r.waitlist_details[0] : r.waitlist_details) as {
            field: string | null
            seniority: string | null
            country: string | null
            work_type: string[] | null
          } | null
          return (
            <tr key={r.id}>
              <Td className="font-medium">{r.name}</Td>
              <Td className="text-slate-600">{r.email}</Td>
              <Td>{d?.field}</Td>
              <Td>{d?.seniority}</Td>
              <Td>{d?.country}</Td>
              <Td className="text-xs">{d?.work_type?.join(', ')}</Td>
              <Td>{signedUp.has(r.email.toLowerCase()) ? <span className="text-emerald-700">yes</span> : ''}</Td>
              <Td className="whitespace-nowrap text-slate-500">{ago(r.created_at)}</Td>
            </tr>
          )
        })}
      </Table>
    </>
  )
}
