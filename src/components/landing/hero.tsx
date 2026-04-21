"use client"

import Link from "next/link"
import { Button } from "@/components/ui/button"
import { Countdown } from "./countdown"
import { PlayerCardComponent } from "@/components/ui/player-card"
import { WORLD_CLASS_PLAYERS } from "@/data/players"
import { cn } from "@/lib/utils"

const showcaseCards = [WORLD_CLASS_PLAYERS[20], WORLD_CLASS_PLAYERS[10], WORLD_CLASS_PLAYERS[22]] // Mbappé, Bellingham, Vinícius Jr

export function Hero() {
  return (
    <section className="relative min-h-screen flex items-center justify-center overflow-hidden">
      {/* Background effects */}
      <div className="absolute inset-0 bg-gradient-to-b from-green-950/30 via-background to-background" />
      <div className="absolute inset-0 pitch-pattern opacity-30" />

      {/* Radial glow */}
      <div className="absolute top-1/3 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[600px] h-[600px] bg-primary/10 rounded-full blur-[120px]" />

      <div className="relative z-10 max-w-6xl mx-auto px-4 sm:px-6 py-20 text-center">
        {/* Badge */}
        <div className="inline-flex items-center gap-2 bg-primary/10 border border-primary/20 rounded-full px-4 py-1.5 mb-8">
          <span className="w-2 h-2 bg-primary rounded-full animate-pulse" />
          <span className="text-primary text-sm font-medium">FIFA World Cup 2026</span>
        </div>

        {/* Headline — display face. Tighter tracking + slightly compressed
            leading so the two-line hero reads as one block. */}
        <h1 className="font-display text-4xl sm:text-6xl lg:text-7xl font-bold text-foreground mb-4 leading-[1.05] tracking-tight">
          Fantasy football with{" "}
          <span className="gradient-text">tradeable players</span>
        </h1>

        <p className="text-lg sm:text-xl text-muted max-w-2xl mx-auto mb-8 leading-relaxed">
          Claim your pack of player cards. Build your dream squad.
          Trade for unnoticed gems on the marketplace. Compete for exclusive cards.
        </p>

        {/* CTA buttons — sentence case across the board, primary CTA
            carries the pack-claim intent. */}
        <div className="flex flex-col sm:flex-row items-center justify-center gap-3 mb-12">
          <Link href="/profile">
            <Button size="lg" className="w-full sm:w-auto">
              Claim your free pack
            </Button>
          </Link>
          <a href="#how-it-works">
            <Button variant="outline" size="lg" className="w-full sm:w-auto">
              How it works
            </Button>
          </a>
        </div>

        {/* Countdown */}
        <div className="mb-16">
          <p className="text-muted text-xs mb-3 uppercase tracking-[0.18em] font-semibold">Kickoff in</p>
          <div className="flex justify-center">
            <Countdown />
          </div>
        </div>

        {/* Showcase cards */}
        <div className="flex items-center justify-center gap-2 sm:gap-6">
          {showcaseCards.map((player, i) => (
            <div
              key={player.id}
              className={cn("float-animation", i !== 1 && "hidden sm:block")}
              style={{ animationDelay: `${i * 0.5}s` }}
            >
              <PlayerCardComponent
                player={player}
                size={i === 1 ? "lg" : "md"}
                className={i === 1 ? "z-10" : "opacity-80 sm:opacity-90"}
              />
            </div>
          ))}
        </div>

        {/* Social proof — display face on the numerics so they read as
            headlines, not ad copy. Tabular for alignment. */}
        <div className="mt-16 flex flex-col sm:flex-row items-center justify-center gap-8 text-muted">
          <div className="flex items-center gap-2">
            <span className="font-display text-2xl font-semibold text-foreground tabular">Free</span>
            <span className="text-sm">to play</span>
          </div>
          <div className="hidden sm:block w-px h-8 bg-card-border" />
          <div className="flex items-center gap-2">
            <span className="font-display text-2xl font-semibold text-foreground tabular">11</span>
            <span className="text-sm">cards per pack</span>
          </div>
          <div className="hidden sm:block w-px h-8 bg-card-border" />
          <div className="flex items-center gap-2">
            <span className="font-display text-2xl font-semibold text-foreground tabular">48</span>
            <span className="text-sm">World Cup teams</span>
          </div>
        </div>
      </div>
    </section>
  )
}
