import type { MetadataRoute } from "next"

// Web App Manifest — pairs with `public/sw.js` to make TeamFooty
// installable as a PWA on iOS / Android home screens. Icons live in
// `public/icon-{192,512}.png`; regenerate via
// `python3 scripts/logo-render/render.py`.
//
// Brand tokens are duplicated here (not imported) because manifest
// values are emitted at build time and can't read from CSS custom
// properties. Keep in sync with `--ink` and `--brand` in globals.css.
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "TeamFooty",
    short_name: "TeamFooty",
    description:
      "Year-round fantasy football with cards you own. Grab a Starter Pack, build a squad, trade for unnoticed gems.",
    start_url: "/",
    display: "standalone",
    orientation: "portrait",
    background_color: "#0b0b0c",
    theme_color: "#d6ff32",
    categories: ["sports", "games", "entertainment"],
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  }
}
