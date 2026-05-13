import { redirect } from "next/navigation"

// Pack page superseded by /shop — all pack claiming + future paid pack
// purchases live there. Keep this route as a permanent redirect for any
// external bookmarks pointing at the old URL.
export default function PackPage() {
  redirect("/shop")
}
