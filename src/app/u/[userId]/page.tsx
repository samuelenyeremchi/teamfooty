import type { Metadata } from "next"
import { PublicProfile } from "@/components/profile/public-profile"

// Public profiles are noindex by default. A user can flip this opt-in
// later via a profile setting if we want indexable cards; for the 2026/27 season
// we keep them out of search engines.
export const metadata: Metadata = {
  robots: { index: false, follow: false },
  title: "TeamFooty player profile",
}

export default async function PublicProfilePage({
  params,
}: {
  params: Promise<{ userId: string }>
}) {
  const { userId } = await params
  return <PublicProfile userId={userId} />
}
