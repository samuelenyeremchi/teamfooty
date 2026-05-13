// Maps the current pathname to the help-copy key used by HelpButton.
// Used by the top-chrome help icon (Navbar mobile, Sidebar desktop)
// so a single instance shows the right modal for each page.

export function helpKeyForPathname(pathname: string | null | undefined): string {
  if (!pathname) return "home"
  if (pathname.startsWith("/team")) return "team"
  if (pathname.startsWith("/marketplace")) return "marketplace"
  if (pathname.startsWith("/leaderboard")) return "leaderboard"
  if (pathname.startsWith("/profile")) return "profile"
  if (pathname.startsWith("/rules")) return "rules"
  if (pathname.startsWith("/burn")) return "forge"
  if (pathname.startsWith("/cards")) return "cards"
  if (pathname.startsWith("/shop")) return "shop"
  if (pathname.startsWith("/how-to-play")) return "how-to-play"
  if (pathname.startsWith("/settings")) return "profile"
  return "home"
}
