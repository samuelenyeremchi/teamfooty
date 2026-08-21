import type { Metadata } from "next";
import { Anton, Inter, JetBrains_Mono } from "next/font/google";
import { PrivyProvider } from "@/components/providers/privy-provider";
import { ThemeProvider, THEME_BOOT_SCRIPT } from "@/components/providers/theme-provider";
import "./globals.css";

// Body / UI typeface. Variable weight keeps the JS payload small while
// giving us every weight from 300–700 for hierarchy. Optimised by
// next/font — served from our origin, not Google.
const inter = Inter({
  subsets: ["latin"],
  variable: "--font-text",
  display: "swap",
});

// Display face (v3 Stadium) — Anton condensed sans for ALL-CAPS page
// titles, wordmark, scoreboard headlines. Replaces the editorial italic
// serif as the primary display voice. Opt-in via `.font-display`.
const anton = Anton({
  subsets: ["latin"],
  weight: "400",
  variable: "--font-display",
  display: "swap",
});

// Mono face — numeric labels, prices, stat columns, eyebrow metadata.
// Tabular by default with zero-slashed glyphs turned on in the `.mono`
// utility, so columns of stats align without needing per-element tweaks.
const jetbrainsMono = JetBrains_Mono({
  subsets: ["latin"],
  variable: "--font-mono-text",
  display: "swap",
});

export const metadata: Metadata = {
  title: "TeamFooty | Play Fantasy. Own Your Players.",
  description:
    "Grab a pack. Build your squad. Trade for unnoticed gems. Compete across six competitions for a share of the rewards pool — with cards you actually own.",
  keywords: [
    "fantasy football",
    "premier league",
    "champions league",
    "tradeable players",
    "player cards",
    "fantasy sports",
  ],
  metadataBase: new URL("https://teamfooty.app"),
  // Icons are picked up via Next's file conventions:
  //   src/app/icon.png         — favicon (auto-resampled across sizes)
  //   src/app/apple-icon.png   — iOS home screen
  //   src/app/manifest.ts      — PWA install with maskable icons
  // Don't add an explicit `icons:` block here — it would override the
  // convention and hide the manifest icons from PWA installers.
  openGraph: {
    title: "TeamFooty | Play Fantasy. Own Your Players.",
    description:
      "Grab a pack. Build your squad. Trade for unnoticed gems. Compete for a share of the rewards pool.",
    type: "website",
    siteName: "TeamFooty",
    url: "https://teamfooty.app",
  },
  twitter: {
    card: "summary_large_image",
    title: "TeamFooty | Fantasy football, cards you own",
    description:
      "Grab a pack. Build. Trade. Compete. 2026/27 season.",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    // No hard-coded `dark` class; the boot script flips data-theme
    // based on the stored choice / prefers-color-scheme before paint.
    // `suppressHydrationWarning` is required because that inline boot
    // script sets `data-theme` on this element BEFORE React hydrates —
    // React's own snapshot of the SSR'd `<html>` doesn't carry the
    // attribute, so without the suppression directive every page logs
    // a hydration mismatch on the html node.
    <html
      lang="en"
      className={`h-full antialiased ${inter.variable} ${anton.variable} ${jetbrainsMono.variable}`}
      suppressHydrationWarning
    >
      <head>
        {/* Runs synchronously before React hydrates — eliminates the
            flash of the wrong theme. Content is a tiny IIFE defined in
            the ThemeProvider module so it can't drift out of sync. */}
        <script dangerouslySetInnerHTML={{ __html: THEME_BOOT_SCRIPT }} />
      </head>
      <body className="min-h-full flex flex-col bg-background text-foreground font-sans">
        <ThemeProvider>
          <PrivyProvider>
            {children}
          </PrivyProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
