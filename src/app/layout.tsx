import type { Metadata } from "next";
import { Anton, Inter, Instrument_Serif, JetBrains_Mono } from "next/font/google";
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

// Italic editorial serif — used specifically for the "Zero" lockup on
// the Season Zero pack artwork (and any other editorial accents that
// want a high-contrast italic). Loaded with `style: italic` only so we
// don't ship the upright we never use.
const instrumentSerif = Instrument_Serif({
  subsets: ["latin"],
  weight: "400",
  style: "italic",
  variable: "--font-editorial",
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
    "Claim your pack. Build your squad. Trade for unnoticed gems. Compete for exclusive cards. Fantasy football for the FIFA World Cup 2026 — with cards you actually own.",
  keywords: [
    "fantasy football",
    "world cup 2026",
    "tradeable players",
    "player cards",
    "FIFA",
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
      "Claim your pack. Build your squad. Trade for unnoticed gems. Compete for exclusive Elite cards.",
    type: "website",
    siteName: "TeamFooty",
    url: "https://teamfooty.app",
  },
  twitter: {
    card: "summary_large_image",
    title: "TeamFooty | Fantasy Football World Cup 2026",
    description:
      "Claim your free pack. Build. Trade. Compete. FIFA World Cup 2026.",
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
    <html lang="en" className={`h-full antialiased ${inter.variable} ${anton.variable} ${instrumentSerif.variable} ${jetbrainsMono.variable}`}>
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
