import { redirect } from "next/navigation"

// /burn is superseded by the Forge tab on /cards (post-IA-pivot
// home for asset-management surfaces). Keep this route as a
// permanent redirect for any external bookmarks pointing at the
// legacy URL.
export default function BurnRedirect() {
  redirect("/cards?tab=forge")
}
