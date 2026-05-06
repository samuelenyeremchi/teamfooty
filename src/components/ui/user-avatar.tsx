"use client"

import { useState } from "react"
import { cn } from "@/lib/utils"

// Avatar with profile image when present and a gradient-letter
// fallback otherwise. Used by the sidebar user chip, the own-profile
// hero, and the public-profile hero — all three previously rendered
// the same `displayName[0]` initial in the same brand→gold gradient,
// so the fallback colours are pinned here as the canonical source.
//
// We render a plain <img> rather than next/image because:
//   * URLs come from arbitrary OAuth providers (Google, Twitter, Line,
//     Farcaster, Telegram). Whitelisting all of them in next.config
//     would balloon over time.
//   * Avatars are small and not LCP-critical.
//
// onError flips to the letter fallback so a 404'd or rotated provider
// URL never leaves a broken image icon. The src attribute is only
// rendered when we have a usable URL, so the fallback path is the
// no-image-available default (not just an error path).

interface UserAvatarProps {
  src: string | null | undefined
  name: string | null | undefined
  size?: "sm" | "md" | "lg" | "xl"
  className?: string
}

const SIZE_CLASSES: Record<NonNullable<UserAvatarProps["size"]>, string> = {
  sm: "w-8 h-8 text-xs",
  md: "w-12 h-12 text-base",
  lg: "w-16 h-16 text-2xl md:w-20 md:h-20 md:text-3xl",
  xl: "w-16 h-16 text-2xl md:w-24 md:h-24 md:text-[28px]",
}

export function UserAvatar({ src, name, size = "md", className }: UserAvatarProps) {
  const [errored, setErrored] = useState(false)
  const showImage = !!src && !errored
  const initial = (name || "U")[0]?.toUpperCase() || "U"

  return (
    <div
      className={cn(
        "rounded-full overflow-hidden flex items-center justify-center shrink-0 serif text-text-inverse",
        SIZE_CLASSES[size],
        className,
      )}
      style={
        showImage
          ? undefined
          : {
              background: "linear-gradient(135deg, var(--brand) 0%, var(--brand-emphasis) 50%, var(--rank-worldclass) 100%)",
              fontWeight: 700,
            }
      }
    >
      {showImage ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={src!}
          alt={name ? `${name}'s profile picture` : "Profile picture"}
          referrerPolicy="no-referrer"
          loading="lazy"
          onError={() => setErrored(true)}
          className="w-full h-full object-cover"
        />
      ) : (
        initial
      )}
    </div>
  )
}
