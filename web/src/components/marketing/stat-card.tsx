/** Card shell shared by the 2x2 stat grid so all four blocks line up and match in size. */
export function StatCard({ title, subtitle, children }: { title: string; subtitle?: string; children: React.ReactNode }) {
  return (
    <section className="flex h-full flex-col rounded-2xl border border-gray-200 bg-white p-6">
      <h3 className="font-hunt text-lg font-bold text-black">{title}</h3>
      {subtitle && <p className="mt-1 text-sm text-gray-500">{subtitle}</p>}
      <div className="mt-5 flex flex-1 flex-col">{children}</div>
    </section>
  )
}
