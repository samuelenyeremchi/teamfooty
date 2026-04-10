import { redirect } from "next/navigation"

// Pack page merged into profile — all pack claiming happens there now
export default function PackPage() {
  redirect("/profile")
}
