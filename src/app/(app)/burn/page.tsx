import { redirect } from "next/navigation"

// /burn is superseded by the Forge tab on the profile page.
// Keep this route as a permanent redirect for any external bookmarks.
export default function BurnRedirect() {
  redirect("/profile?tab=forge")
}
