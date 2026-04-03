import type { Metadata } from "next";
import { PrivyProvider } from "@/components/providers/privy-provider";
import "./globals.css";

export const metadata: Metadata = {
  title: "TeamFooty | Fantasy Football with Tradeable Players",
  description:
    "Claim your free pack of player cards. Build your dream squad. Trade on the marketplace. Compete for the prize pool. FIFA World Cup 2026.",
  keywords: [
    "fantasy football",
    "world cup 2026",
    "tradeable players",
    "player cards",
    "FIFA",
    "fantasy sports",
  ],
  openGraph: {
    title: "TeamFooty | Fantasy Football with Tradeable Players",
    description:
      "Claim your free pack. Build. Trade. Win. FIFA World Cup 2026.",
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
    title: "TeamFooty | Fantasy Football with Tradeable Players",
    description:
      "Claim your free pack. Build. Trade. Win. FIFA World Cup 2026.",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="h-full antialiased dark">
      <body className="min-h-full flex flex-col bg-background text-foreground font-sans">
        <PrivyProvider>
          {children}
        </PrivyProvider>
      </body>
    </html>
  );
}
