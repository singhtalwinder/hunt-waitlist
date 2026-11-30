import { redirect } from 'next/navigation'

/** No lookup here: the matches page already sends anyone who has not finished onboarding to /app/onboarding. */
export default function AppHome() {
  redirect('/app/matches')
}
