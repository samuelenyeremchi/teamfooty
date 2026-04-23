// Player bio-meta: age, height, preferred foot, kit #.
//
// Keyed on canonical Player.id from players.ts. Opt-in like player-bios:
// players without an entry fall back cleanly (the meta strip simply
// doesn't render). Covers the 30 World Class players; Elite+ coverage is
// optional expansion work.
//
// Numbers are season-accurate as of the 2026 World Cup build window.
// Height values are metric ("1.94 m") to match the design voice.

export interface PlayerMeta {
  age: number
  height: string
  foot: "Left" | "Right" | "Both"
  kit?: number
}

export const PLAYER_META: Record<string, PlayerMeta> = {
  // ---- Forwards ----
  "e-fwd-1":  { age: 27, height: "1.78 m", foot: "Right", kit: 10 }, // Mbappé
  "e-fwd-2":  { age: 25, height: "1.94 m", foot: "Left",  kit: 9  }, // Haaland
  "e-fwd-3":  { age: 25, height: "1.76 m", foot: "Right", kit: 7  }, // Vinícius Jr
  "e-fwd-4":  { age: 38, height: "1.70 m", foot: "Left",  kit: 10 }, // Messi
  "e-fwd-5":  { age: 33, height: "1.75 m", foot: "Left",  kit: 11 }, // Salah
  "e-fwd-6":  { age: 32, height: "1.88 m", foot: "Right", kit: 9  }, // Kane
  "e-fwd-7":  { age: 24, height: "1.78 m", foot: "Left",  kit: 7  }, // Saka
  "e-fwd-8":  { age: 25, height: "1.71 m", foot: "Both",  kit: 47 }, // Foden
  "e-fwd-9":  { age: 28, height: "1.74 m", foot: "Right", kit: 10 }, // Lautaro
  "e-fwd-10": { age: 25, height: "1.70 m", foot: "Right", kit: 9  }, // J. Álvarez

  // ---- Midfielders ----
  "e-mid-1":  { age: 22, height: "1.86 m", foot: "Right", kit: 5  }, // Bellingham
  "e-mid-2":  { age: 34, height: "1.81 m", foot: "Right", kit: 7  }, // De Bruyne
  "e-mid-3":  { age: 23, height: "1.74 m", foot: "Right", kit: 20 }, // Pedri
  "e-mid-4":  { age: 22, height: "1.76 m", foot: "Right", kit: 10 }, // Wirtz
  "e-mid-5":  { age: 27, height: "1.78 m", foot: "Left",  kit: 8  }, // Ødegaard
  "e-mid-6":  { age: 31, height: "1.79 m", foot: "Right", kit: 8  }, // B. Fernandes
  "e-mid-7":  { age: 18, height: "1.80 m", foot: "Left",  kit: 19 }, // Yamal
  "e-mid-8":  { age: 22, height: "1.84 m", foot: "Right", kit: 10 }, // Musiala
  "e-mid-9":  { age: 29, height: "1.91 m", foot: "Right", kit: 16 }, // Rodri
  "e-mid-10": { age: 27, height: "1.88 m", foot: "Right", kit: 15 }, // Valverde

  // ---- Defenders ----
  "e-def-1":  { age: 34, height: "1.93 m", foot: "Right", kit: 4  }, // Van Dijk
  "e-def-2":  { age: 28, height: "1.87 m", foot: "Right", kit: 3  }, // R. Dias
  "e-def-3":  { age: 24, height: "1.92 m", foot: "Right", kit: 2  }, // Saliba
  "e-def-4":  { age: 32, height: "1.90 m", foot: "Right", kit: 2  }, // Rüdiger
  "e-def-5":  { age: 23, height: "1.85 m", foot: "Left",  kit: 24 }, // Gvardiol
  "e-def-6":  { age: 27, height: "1.80 m", foot: "Right", kit: 66 }, // TAA
  "e-def-7":  { age: 27, height: "1.81 m", foot: "Right", kit: 2  }, // Hakimi

  // ---- Goalkeepers ----
  "e-gk-1":   { age: 33, height: "1.99 m", foot: "Left",  kit: 1  }, // Courtois
  "e-gk-2":   { age: 33, height: "1.93 m", foot: "Right", kit: 1  }, // Alisson
  "e-gk-3":   { age: 33, height: "1.95 m", foot: "Left",  kit: 23 }, // E. Martínez
}

export function getPlayerMeta(playerId: string): PlayerMeta | null {
  return PLAYER_META[playerId] ?? null
}
