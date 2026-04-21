// Nation → two-stop gradient pair for card backdrops. Keyed by the
// same nationalityCode used in getFlagEmoji (ISO 3166-1 alpha-2 with
// "GB" overloaded for England, etc. — matches the seed data).
//
// Colors are pulled from the flag palette (not the current kit) so the
// theme reads as "national team" regardless of federation kit design.
// The gradient is applied at ~35% opacity behind the card's dark inner
// layer so the rating + rank glow still read clearly.

export interface NationGradient {
  /** Primary flag color — hex with leading #. */
  from: string
  /** Secondary flag color. */
  to: string
}

const DEFAULT_GRADIENT: NationGradient = { from: "#1e293b", to: "#0f172a" }

const NATION_COLORS: Record<string, NationGradient> = {
  // UEFA
  FR: { from: "#0055A4", to: "#EF4135" }, // France
  GB: { from: "#CF142B", to: "#FFFFFF" }, // England (Cross of St George)
  ES: { from: "#AA151B", to: "#F1BF00" }, // Spain
  DE: { from: "#DD0000", to: "#FFCC00" }, // Germany — red/gold (black stop reads as flat against the dark scrim)
  PT: { from: "#006600", to: "#FF0000" }, // Portugal
  NL: { from: "#AE1C28", to: "#21468B" }, // Netherlands
  BE: { from: "#000000", to: "#FDDA24" }, // Belgium
  HR: { from: "#171796", to: "#FF0000" }, // Croatia
  IT: { from: "#008C45", to: "#CD212A" }, // Italy
  CH: { from: "#DA291C", to: "#FFFFFF" }, // Switzerland
  NO: { from: "#BA0C2F", to: "#00205B" }, // Norway

  // CONMEBOL
  BR: { from: "#FEDD00", to: "#009B3A" }, // Brazil
  AR: { from: "#74ACDF", to: "#FFFFFF" }, // Argentina
  UY: { from: "#7FB3D5", to: "#FFFFFF" }, // Uruguay

  // CONCACAF
  US: { from: "#BF0A30", to: "#002868" }, // USA
  CA: { from: "#FF0000", to: "#FFFFFF" }, // Canada
  MX: { from: "#006847", to: "#CE1126" }, // Mexico

  // CAF
  MA: { from: "#C1272D", to: "#006233" }, // Morocco
  NG: { from: "#008751", to: "#FFFFFF" }, // Nigeria
  EG: { from: "#CE1126", to: "#FFFFFF" }, // Egypt — red/white (black stop reads as flat against the dark scrim)
  SN: { from: "#00853F", to: "#FDEF42" }, // Senegal
  ML: { from: "#14B53A", to: "#CE1126" }, // Mali
  DZ: { from: "#006233", to: "#D21034" }, // Algeria
}

export function getNationGradient(nationalityCode: string): NationGradient {
  return NATION_COLORS[nationalityCode] ?? DEFAULT_GRADIENT
}

// Deterministic 1-99 "kit number" derived from the player id. Keeps the
// card front interesting without a real squad-number feed. Two players on
// the same national team can collide — acceptable for seed art.
export function kitNumberFor(playerId: string): number {
  let hash = 0
  for (let i = 0; i < playerId.length; i++) {
    hash = ((hash << 5) - hash) + playerId.charCodeAt(i)
    hash |= 0
  }
  return (Math.abs(hash) % 99) + 1
}
