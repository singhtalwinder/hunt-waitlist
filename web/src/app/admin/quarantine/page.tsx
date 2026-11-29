import Link from 'next/link'
import { ActionForm } from '@/components/admin/action-form'
import { ago, PageHeader, Table, Td } from '@/components/admin/ui'
import { createServiceClient } from '@/lib/supabase/service'
import { resolveQuarantine } from '../actions'

export default async function QuarantinePage({ searchParams }: PageProps<'/admin/quarantine'>) {
  const { company } = (await searchParams) as { company?: string }
  const db = createServiceClient()
  let query = db
    .from('quarantine')
    .select('id, reason, payload, created_at, company_id, companies(id, name)')
    .is('resolved_at', null)
    .order('created_at', { ascending: false })
    .limit(100)
  if (company) query = query.eq('company_id', company)
  const { data: rows } = await query

  return (
    <>
      <PageHeader
        title="Quarantine"
        description="Rows an extractor produced that failed validation. They never reach users; a spike usually means a site changed its markup."
      >
        {!!rows?.length && (
          <ActionForm
            action={resolveQuarantine}
            fields={company ? { companyId: company } : {}}
            label={company ? 'Resolve all for this company' : 'Resolve all'}
            confirm="Mark every open row as resolved?"
          />
        )}
      </PageHeader>
      <Table head={['Company', 'Reason', 'Payload', 'When', '']} empty="Nothing in quarantine.">
        {(rows ?? []).map((r) => {
          const c = r.companies as { id: string; name: string } | null
          const payload = r.payload as Record<string, unknown>
          return (
            <tr key={r.id}>
              <Td>
                {c && (
                  <Link href={`/admin/companies/${c.id}`} className="font-medium hover:underline">
                    {c.name}
                  </Link>
                )}
              </Td>
              <Td className="max-w-xs text-xs text-red-700">{r.reason}</Td>
              <Td className="max-w-md">
                <div className="text-xs font-medium">{String(payload.title ?? '(no title)')}</div>
                <div className="truncate text-xs text-slate-500">{String(payload.url ?? '')}</div>
              </Td>
              <Td className="whitespace-nowrap text-slate-500">{ago(r.created_at)}</Td>
              <Td>
                <ActionForm action={resolveQuarantine} fields={{ id: r.id }} label="Resolve" variant="ghost" />
              </Td>
            </tr>
          )
        })}
      </Table>
    </>
  )
}
