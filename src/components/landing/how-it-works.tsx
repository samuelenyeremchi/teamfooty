"use client"

import { Package, Users, Repeat, Trophy } from "lucide-react"

type Step = {
  number: string
  title: string
  description: string
  Icon: React.ComponentType<{ className?: string; strokeWidth?: number }>
}

// Four-step loop. Icons via Lucide at strokeWidth 1.75 to match the
// rest of the app's iconography. Numbers sit as a light foil behind
// the headline so the card reads as "step X: title" at a glance.
const steps: Step[] = [
  {
    number: "01",
    title: "Claim your free pack",
    description:
      "Sign up and get 11 random player cards instantly — plus $100 in trading credit. No purchase needed.",
    Icon: Package,
  },
  {
    number: "02",
    title: "Build your squad",
    description:
      "Pick 8 starters in a 1-3-3-1 formation and name your captain for 1.5× points. Bench three reserves.",
    Icon: Users,
  },
  {
    number: "03",
    title: "Trade to improve",
    description:
      "Buy and sell on the marketplace, or barter card-for-card with zero fees. 5% fee on cash trades builds the Season Pool — cards now, cash from S26/27.",
    Icon: Repeat,
  },
  {
    number: "04",
    title: "Earn rewards",
    description:
      "Rack up fantasy points from real World Cup matches. Top performers earn exclusive packs + guaranteed Elite cards for 2026/27.",
    Icon: Trophy,
  },
]

export function HowItWorks() {
  return (
    <section className="py-24 px-4 sm:px-6 relative" id="how-it-works">
      <div className="max-w-6xl mx-auto">
        <div className="text-center mb-16">
          <h2 className="font-display text-3xl sm:text-5xl font-bold text-foreground mb-4 tracking-tight leading-[1.05]">
            How it works
          </h2>
          <p className="text-muted text-lg max-w-xl mx-auto">
            From sign-up to Season Zero rewards in four steps.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
          {steps.map(({ number, title, description, Icon }) => (
            <div
              key={number}
              className="relative bg-card border border-card-border rounded-lg p-6 hover:border-primary/40 transition-colors group"
            >
              {/* Numeric watermark — sits behind the headline as brand
                  texture. text-foreground/5 reads as a pale foil in both
                  themes. */}
              <div
                className="font-display text-6xl font-black text-foreground/5 absolute top-4 right-5 tabular"
                aria-hidden
              >
                {number}
              </div>

              <div
                className="w-11 h-11 bg-primary/10 rounded-md flex items-center justify-center text-primary mb-5 group-hover:bg-primary/15 transition-colors"
                aria-hidden
              >
                <Icon className="w-5 h-5" strokeWidth={1.75} />
              </div>

              <h3 className="font-display text-lg font-semibold text-foreground mb-2 tracking-tight">
                {title}
              </h3>
              <p className="text-muted text-sm leading-relaxed">{description}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  )
}
