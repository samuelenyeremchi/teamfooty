import type { Metadata } from "next";
import { PrivyProvider } from "@/components/providers/privy-provider";
import "./globals.css";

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
    <html lang="en" className="h-full antialiased dark">
      <body className="min-h-full flex flex-col bg-background text-foreground font-sans">
        <PrivyProvider>
          {children}
        </PrivyProvider>
      </body>
    </html>
  );
}
