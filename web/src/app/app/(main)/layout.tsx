/** The onboarding check lives in each page (see requireOnboardedCandidate) so this layout never blocks rendering. */
export default function MainLayout({ children }: { children: React.ReactNode }) {
  return <main className="mx-auto max-w-7xl px-4 py-6 sm:px-5 sm:py-8">{children}</main>
}
