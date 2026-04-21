import type { Metadata } from "next";
import { Inter, Space_Grotesk } from "next/font/google";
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

// Display face — used for ratings, scorelines, hero headlines. The
// `.font-display` utility class in globals.css opts a surface into it.
// Geometric and slightly industrial, which lands closer to broadcast
// sports aesthetics than Inter alone.
const spaceGrotesk = Space_Grotesk({
  subsets: ["latin"],
  variable: "--font-display",
  display: "swap",
});

export const metadata: Metadata = {
  title: "TeamFooty | Fantasy Football with Tradeable Players",
  description:
    "Claim your free pack of player cards. Build your dream squad. Trade on the marketplace. Compete for exclusive cards. FIFA World Cup 2026.",
  keywords: [
    "fantasy football",
    "world cup 2026",
    "tradeable players",
    "player cards",
    "FIFA",
    "fantasy sports",
  ],
  metadataBase: new URL("https://teamfooty.vercel.app"),
  icons: {
    icon: "/icon.svg",
  },
  openGraph: {
    title: "TeamFooty | Fantasy Football World Cup 2026",
    description:
      "Claim your free pack. Build your squad. Trade on the marketplace. Compete for exclusive Elite cards.",
    type: "website",
    siteName: "TeamFooty",
    url: "https://teamfooty.vercel.app",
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
    <html lang="en" className={`h-full antialiased ${inter.variable} ${spaceGrotesk.variable}`}>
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
