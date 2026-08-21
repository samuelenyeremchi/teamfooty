import { Player, Position, PlayerRank, SubPosition } from "@/types"
import seasonSeed from "./players-s2627.json"

// The player roster.
//
// ── Where it comes from ──
//
// `players-s2627.json`, written by `npm run ingest:rosters`: the
// curated launch pool, drawn from EA Sports FC ratings and joined to
// API-Football club ids. Every entry carries a `clubId`, which is what
// `isCardEligibleIn` gates domestic and continental competitions on.
//
// The previous source was `wc26-provisional.json` — a thousand
// national-team players with no club data at all. It is gone. Not
// because it was stale, but because it made every card ineligible for
// every competition: eligibility is `player.clubId ∈
// competition.participatingClubs`, and no entry in it had a clubId.
//
// ── The fallback ──
//
// The hand-typed lists below stay, and they are ALSO national-team
// players without clubs. They are not a substitute for the seed —
// nothing is eligible for anything on them either. They exist so the
// app renders in a checkout with no ingest run, and the console says
// as much rather than letting a silent empty roster look like a
// rendering bug.
//
// SUB-POSITION OVERRIDES: hand-typed entries below populate
// `subPosition` + `subPositions[]` post-hoc via SUB_POSITION_OVERRIDES
// (see bottom of file). Keeps the createPlayer signature lean instead
// of bloating each row with two more args. The seed bakes them in.

function createPlayer(
  id: string,
  name: string,
  shortName: string,
  nationality: string,
  nationalityCode: string,
  position: Position,
  rank: PlayerRank,
  rating: number,
  stats: { pace: number; shooting: number; passing: number; dribbling: number; defending: number; physical: number }
): Player {
  return {
    id,
    name,
    shortName,
    nationality,
    nationalityCode,
    position,
    rank,
    rating,
    stats,
  }
}

export const WORLD_CLASS_PLAYERS: Player[] = [
  // Goalkeepers
  createPlayer("e-gk-1", "Thibaut Courtois", "Courtois", "Belgium", "BE", "GK", "world-class", 90, { pace: 50, shooting: 20, passing: 55, dribbling: 30, defending: 40, physical: 82 }),
  createPlayer("e-gk-2", "Alisson Becker", "Alisson", "Brazil", "BR", "GK", "world-class", 89, { pace: 52, shooting: 18, passing: 58, dribbling: 32, defending: 38, physical: 84 }),
  createPlayer("e-gk-3", "Emiliano Martínez", "E. Martínez", "Argentina", "AR", "GK", "world-class", 88, { pace: 48, shooting: 22, passing: 52, dribbling: 28, defending: 42, physical: 80 }),

  // Defenders
  createPlayer("e-def-1", "Virgil van Dijk", "Van Dijk", "Netherlands", "NL", "DEF", "world-class", 90, { pace: 72, shooting: 55, passing: 70, dribbling: 60, defending: 92, physical: 88 }),
  createPlayer("e-def-2", "Rúben Dias", "R. Dias", "Portugal", "PT", "DEF", "world-class", 88, { pace: 65, shooting: 42, passing: 65, dribbling: 52, defending: 90, physical: 85 }),
  createPlayer("e-def-3", "William Saliba", "Saliba", "France", "FR", "DEF", "world-class", 88, { pace: 75, shooting: 35, passing: 62, dribbling: 55, defending: 89, physical: 83 }),
  createPlayer("e-def-4", "Antonio Rüdiger", "Rüdiger", "Germany", "DE", "DEF", "world-class", 87, { pace: 78, shooting: 48, passing: 58, dribbling: 50, defending: 87, physical: 86 }),
  createPlayer("e-def-5", "Josko Gvardiol", "Gvardiol", "Croatia", "HR", "DEF", "world-class", 87, { pace: 76, shooting: 45, passing: 64, dribbling: 58, defending: 86, physical: 82 }),
  createPlayer("e-def-6", "Trent Alexander-Arnold", "TAA", "England", "GB", "DEF", "world-class", 87, { pace: 78, shooting: 62, passing: 88, dribbling: 72, defending: 75, physical: 70 }),
  createPlayer("e-def-7", "Achraf Hakimi", "Hakimi", "Morocco", "MA", "DEF", "world-class", 86, { pace: 92, shooting: 60, passing: 72, dribbling: 78, defending: 78, physical: 74 }),

  // Midfielders
  createPlayer("e-mid-1", "Jude Bellingham", "Bellingham", "England", "GB", "MID", "world-class", 91, { pace: 78, shooting: 82, passing: 80, dribbling: 86, defending: 65, physical: 80 }),
  createPlayer("e-mid-2", "Kevin De Bruyne", "De Bruyne", "Belgium", "BE", "MID", "world-class", 90, { pace: 72, shooting: 85, passing: 94, dribbling: 82, defending: 55, physical: 72 }),
  createPlayer("e-mid-3", "Pedri", "Pedri", "Spain", "ES", "MID", "world-class", 89, { pace: 74, shooting: 70, passing: 88, dribbling: 90, defending: 62, physical: 65 }),
  createPlayer("e-mid-4", "Florian Wirtz", "Wirtz", "Germany", "DE", "MID", "world-class", 89, { pace: 78, shooting: 80, passing: 85, dribbling: 88, defending: 48, physical: 62 }),
  createPlayer("e-mid-5", "Martin Ødegaard", "Ødegaard", "Norway", "NO", "MID", "world-class", 88, { pace: 72, shooting: 78, passing: 90, dribbling: 86, defending: 52, physical: 60 }),
  createPlayer("e-mid-6", "Bruno Fernandes", "B. Fernandes", "Portugal", "PT", "MID", "world-class", 88, { pace: 70, shooting: 82, passing: 86, dribbling: 80, defending: 55, physical: 72 }),
  createPlayer("e-mid-7", "Lamine Yamal", "L. Yamal", "Spain", "ES", "MID", "world-class", 88, { pace: 92, shooting: 75, passing: 82, dribbling: 90, defending: 30, physical: 55 }),
  createPlayer("e-mid-8", "Jamal Musiala", "Musiala", "Germany", "DE", "MID", "world-class", 88, { pace: 80, shooting: 76, passing: 80, dribbling: 92, defending: 38, physical: 62 }),
  createPlayer("e-mid-9", "Rodri", "Rodri", "Spain", "ES", "MID", "world-class", 91, { pace: 58, shooting: 72, passing: 82, dribbling: 72, defending: 85, physical: 82 }),
  createPlayer("e-mid-10", "Federico Valverde", "Valverde", "Uruguay", "UY", "MID", "world-class", 88, { pace: 85, shooting: 78, passing: 78, dribbling: 78, defending: 72, physical: 82 }),

  // Forwards
  createPlayer("e-fwd-1", "Kylian Mbappé", "Mbappé", "France", "FR", "FWD", "world-class", 93, { pace: 97, shooting: 90, passing: 78, dribbling: 92, defending: 35, physical: 78 }),
  createPlayer("e-fwd-2", "Erling Haaland", "Haaland", "Norway", "NO", "FWD", "world-class", 92, { pace: 88, shooting: 94, passing: 62, dribbling: 75, defending: 40, physical: 90 }),
  createPlayer("e-fwd-3", "Vinícius Jr", "Vinícius Jr", "Brazil", "BR", "FWD", "world-class", 92, { pace: 95, shooting: 82, passing: 75, dribbling: 94, defending: 28, physical: 68 }),
  createPlayer("e-fwd-4", "Lionel Messi", "Messi", "Argentina", "AR", "FWD", "world-class", 88, { pace: 65, shooting: 88, passing: 90, dribbling: 92, defending: 30, physical: 55 }),
  createPlayer("e-fwd-5", "Mohamed Salah", "Salah", "Egypt", "EG", "FWD", "world-class", 89, { pace: 88, shooting: 88, passing: 78, dribbling: 86, defending: 42, physical: 72 }),
  createPlayer("e-fwd-6", "Harry Kane", "Kane", "England", "GB", "FWD", "world-class", 89, { pace: 68, shooting: 92, passing: 82, dribbling: 78, defending: 48, physical: 78 }),
  createPlayer("e-fwd-7", "Bukayo Saka", "Saka", "England", "GB", "FWD", "world-class", 88, { pace: 85, shooting: 78, passing: 82, dribbling: 88, defending: 55, physical: 68 }),
  createPlayer("e-fwd-8", "Phil Foden", "Foden", "England", "GB", "FWD", "world-class", 88, { pace: 82, shooting: 80, passing: 84, dribbling: 90, defending: 42, physical: 58 }),
  createPlayer("e-fwd-9", "Lautaro Martínez", "Lautaro", "Argentina", "AR", "FWD", "world-class", 88, { pace: 80, shooting: 86, passing: 68, dribbling: 82, defending: 42, physical: 80 }),
  createPlayer("e-fwd-10", "Julián Álvarez", "J. Álvarez", "Argentina", "AR", "FWD", "world-class", 87, { pace: 82, shooting: 82, passing: 72, dribbling: 84, defending: 52, physical: 72 }),
]

const ELITE_PLAYERS: Player[] = [
  // GKs
  createPlayer("s-gk-1", "Marc-André ter Stegen", "Ter Stegen", "Germany", "DE", "GK", "elite", 86, { pace: 45, shooting: 15, passing: 62, dribbling: 28, defending: 35, physical: 78 }),
  createPlayer("s-gk-2", "Mike Maignan", "Maignan", "France", "FR", "GK", "elite", 86, { pace: 52, shooting: 18, passing: 55, dribbling: 30, defending: 38, physical: 82 }),
  createPlayer("s-gk-3", "Ederson", "Ederson", "Brazil", "BR", "GK", "elite", 87, { pace: 55, shooting: 20, passing: 65, dribbling: 35, defending: 35, physical: 80 }),
  createPlayer("s-gk-4", "Dominik Livakovic", "Livakovic", "Croatia", "HR", "GK", "elite", 84, { pace: 48, shooting: 16, passing: 50, dribbling: 26, defending: 36, physical: 78 }),
  createPlayer("s-gk-5", "Yassine Bounou", "Bounou", "Morocco", "MA", "GK", "elite", 84, { pace: 45, shooting: 14, passing: 48, dribbling: 24, defending: 40, physical: 80 }),
  createPlayer("s-gk-6", "Jordan Pickford", "Pickford", "England", "GB", "GK", "elite", 84, { pace: 50, shooting: 18, passing: 55, dribbling: 28, defending: 36, physical: 76 }),

  // Defenders
  createPlayer("s-def-1", "Marquinhos", "Marquinhos", "Brazil", "BR", "DEF", "elite", 85, { pace: 72, shooting: 42, passing: 62, dribbling: 55, defending: 88, physical: 82 }),
  createPlayer("s-def-2", "Lisandro Martínez", "L. Martínez", "Argentina", "AR", "DEF", "elite", 85, { pace: 70, shooting: 40, passing: 60, dribbling: 52, defending: 85, physical: 80 }),
  createPlayer("s-def-3", "Jules Koundé", "Koundé", "France", "FR", "DEF", "elite", 85, { pace: 80, shooting: 45, passing: 65, dribbling: 62, defending: 84, physical: 75 }),
  createPlayer("s-def-4", "Kyle Walker", "Walker", "England", "GB", "DEF", "elite", 84, { pace: 88, shooting: 48, passing: 62, dribbling: 65, defending: 80, physical: 82 }),
  createPlayer("s-def-5", "Theo Hernández", "T. Hernández", "France", "FR", "DEF", "elite", 85, { pace: 90, shooting: 62, passing: 70, dribbling: 72, defending: 72, physical: 78 }),
  createPlayer("s-def-6", "Nicolás Otamendi", "Otamendi", "Argentina", "AR", "DEF", "elite", 82, { pace: 55, shooting: 45, passing: 52, dribbling: 48, defending: 84, physical: 82 }),
  createPlayer("s-def-7", "Denzel Dumfries", "Dumfries", "Netherlands", "NL", "DEF", "elite", 83, { pace: 82, shooting: 58, passing: 62, dribbling: 60, defending: 76, physical: 82 }),
  createPlayer("s-def-8", "Nathan Aké", "Aké", "Netherlands", "NL", "DEF", "elite", 83, { pace: 72, shooting: 38, passing: 60, dribbling: 55, defending: 82, physical: 78 }),
  createPlayer("s-def-9", "Dayo Upamecano", "Upamecano", "France", "FR", "DEF", "elite", 83, { pace: 78, shooting: 38, passing: 55, dribbling: 50, defending: 82, physical: 85 }),
  createPlayer("s-def-10", "Alphonso Davies", "A. Davies", "Canada", "CA", "DEF", "elite", 84, { pace: 94, shooting: 55, passing: 68, dribbling: 78, defending: 72, physical: 72 }),

  // Midfielders
  createPlayer("s-mid-1", "Declan Rice", "Rice", "England", "GB", "MID", "elite", 86, { pace: 68, shooting: 68, passing: 72, dribbling: 70, defending: 82, physical: 80 }),
  createPlayer("s-mid-2", "Frenkie de Jong", "F. de Jong", "Netherlands", "NL", "MID", "elite", 86, { pace: 72, shooting: 62, passing: 82, dribbling: 85, defending: 65, physical: 68 }),
  createPlayer("s-mid-3", "Gavi", "Gavi", "Spain", "ES", "MID", "elite", 85, { pace: 72, shooting: 68, passing: 78, dribbling: 82, defending: 65, physical: 72 }),
  createPlayer("s-mid-4", "Enzo Fernández", "E. Fernández", "Argentina", "AR", "MID", "elite", 85, { pace: 70, shooting: 72, passing: 82, dribbling: 78, defending: 72, physical: 75 }),
  createPlayer("s-mid-5", "Aurélien Tchouaméni", "Tchouaméni", "France", "FR", "MID", "elite", 85, { pace: 72, shooting: 65, passing: 75, dribbling: 70, defending: 82, physical: 82 }),
  createPlayer("s-mid-6", "Alexis Mac Allister", "Mac Allister", "Argentina", "AR", "MID", "elite", 85, { pace: 68, shooting: 70, passing: 80, dribbling: 78, defending: 68, physical: 72 }),
  createPlayer("s-mid-7", "Nicolò Barella", "Barella", "Italy", "IT", "MID", "elite", 86, { pace: 72, shooting: 72, passing: 82, dribbling: 78, defending: 72, physical: 78 }),
  createPlayer("s-mid-8", "Christian Pulisic", "Pulisic", "USA", "US", "MID", "elite", 82, { pace: 82, shooting: 72, passing: 75, dribbling: 82, defending: 38, physical: 62 }),
  createPlayer("s-mid-9", "Dani Olmo", "D. Olmo", "Spain", "ES", "MID", "elite", 85, { pace: 74, shooting: 78, passing: 82, dribbling: 84, defending: 42, physical: 60 }),
  createPlayer("s-mid-10", "Kobbie Mainoo", "Mainoo", "England", "GB", "MID", "elite", 82, { pace: 72, shooting: 62, passing: 75, dribbling: 78, defending: 68, physical: 70 }),

  // Forwards
  createPlayer("s-fwd-1", "Rodrygo", "Rodrygo", "Brazil", "BR", "FWD", "elite", 86, { pace: 88, shooting: 78, passing: 75, dribbling: 85, defending: 32, physical: 65 }),
  createPlayer("s-fwd-2", "Rafael Leão", "Leão", "Portugal", "PT", "FWD", "elite", 86, { pace: 92, shooting: 78, passing: 72, dribbling: 88, defending: 28, physical: 72 }),
  createPlayer("s-fwd-3", "Randal Kolo Muani", "Kolo Muani", "France", "FR", "FWD", "elite", 82, { pace: 82, shooting: 76, passing: 68, dribbling: 75, defending: 42, physical: 78 }),
  createPlayer("s-fwd-4", "Álvaro Morata", "Morata", "Spain", "ES", "FWD", "elite", 82, { pace: 74, shooting: 78, passing: 62, dribbling: 72, defending: 38, physical: 76 }),
  createPlayer("s-fwd-5", "Cody Gakpo", "Gakpo", "Netherlands", "NL", "FWD", "elite", 84, { pace: 82, shooting: 78, passing: 72, dribbling: 80, defending: 38, physical: 72 }),
  createPlayer("s-fwd-6", "Darwin Núñez", "D. Núñez", "Uruguay", "UY", "FWD", "elite", 84, { pace: 90, shooting: 82, passing: 58, dribbling: 75, defending: 35, physical: 82 }),
  createPlayer("s-fwd-7", "Ollie Watkins", "Watkins", "England", "GB", "FWD", "elite", 83, { pace: 82, shooting: 78, passing: 68, dribbling: 76, defending: 40, physical: 78 }),
  createPlayer("s-fwd-8", "Endrick", "Endrick", "Brazil", "BR", "FWD", "elite", 80, { pace: 82, shooting: 78, passing: 60, dribbling: 78, defending: 30, physical: 75 }),
  createPlayer("s-fwd-9", "Jonathan David", "J. David", "Canada", "CA", "FWD", "elite", 82, { pace: 82, shooting: 80, passing: 62, dribbling: 75, defending: 35, physical: 72 }),
  createPlayer("s-fwd-10", "Victor Osimhen", "Osimhen", "Nigeria", "NG", "FWD", "elite", 86, { pace: 88, shooting: 84, passing: 55, dribbling: 78, defending: 30, physical: 82 }),

  // Additional Standard players
  createPlayer("s-mid-11", "Takefusa Kubo", "Kubo", "Japan", "JP", "MID", "elite", 82, { pace: 80, shooting: 72, passing: 76, dribbling: 84, defending: 35, physical: 58 }),
  createPlayer("s-mid-12", "Piotr Zielinski", "Zielinski", "Poland", "PL", "MID", "elite", 83, { pace: 68, shooting: 74, passing: 80, dribbling: 82, defending: 52, physical: 68 }),
  createPlayer("s-mid-13", "Christian Eriksen", "Eriksen", "Denmark", "DK", "MID", "elite", 82, { pace: 58, shooting: 78, passing: 85, dribbling: 78, defending: 42, physical: 55 }),
  createPlayer("s-mid-14", "Hakan Çalhanoğlu", "Çalhanoğlu", "Turkey", "TR", "MID", "elite", 84, { pace: 62, shooting: 78, passing: 82, dribbling: 76, defending: 65, physical: 72 }),
  createPlayer("s-fwd-11", "Robert Lewandowski", "Lewandowski", "Poland", "PL", "FWD", "elite", 85, { pace: 62, shooting: 90, passing: 72, dribbling: 78, defending: 38, physical: 78 }),
  createPlayer("s-fwd-12", "Son Heung-min", "Son", "South Korea", "KR", "FWD", "elite", 86, { pace: 85, shooting: 84, passing: 78, dribbling: 82, defending: 38, physical: 65 }),
  createPlayer("s-fwd-13", "Alexander Isak", "Isak", "Sweden", "SE", "FWD", "elite", 84, { pace: 85, shooting: 82, passing: 68, dribbling: 80, defending: 32, physical: 72 }),
  createPlayer("s-def-11", "Joakim Mæhle", "Mæhle", "Denmark", "DK", "DEF", "elite", 82, { pace: 82, shooting: 58, passing: 68, dribbling: 70, defending: 74, physical: 72 }),
  createPlayer("s-def-12", "Kim Min-jae", "Kim", "South Korea", "KR", "DEF", "elite", 84, { pace: 72, shooting: 35, passing: 55, dribbling: 50, defending: 86, physical: 84 }),
  createPlayer("s-def-13", "Strahinja Pavlović", "Pavlović", "Serbia", "RS", "DEF", "elite", 82, { pace: 72, shooting: 38, passing: 52, dribbling: 48, defending: 82, physical: 85 }),
  createPlayer("s-gk-7", "Kasper Schmeichel", "Schmeichel", "Denmark", "DK", "GK", "elite", 82, { pace: 42, shooting: 14, passing: 48, dribbling: 22, defending: 38, physical: 72 }),
  createPlayer("s-gk-8", "Shuichi Gonda", "Gonda", "Japan", "JP", "GK", "elite", 80, { pace: 42, shooting: 12, passing: 45, dribbling: 20, defending: 36, physical: 74 }),
  createPlayer("s-mid-15", "Wataru Endō", "Endō", "Japan", "JP", "MID", "elite", 82, { pace: 60, shooting: 62, passing: 72, dribbling: 68, defending: 78, physical: 78 }),
  createPlayer("s-fwd-14", "Dusan Vlahović", "Vlahović", "Serbia", "RS", "FWD", "elite", 83, { pace: 78, shooting: 82, passing: 55, dribbling: 72, defending: 30, physical: 82 }),
]

// Common players - a selection, more would be generated from full squad lists
const SQUAD_PLAYERS: Player[] = [
  // GKs
  createPlayer("c-gk-1", "Diogo Costa", "D. Costa", "Portugal", "PT", "GK", "first-team", 82, { pace: 48, shooting: 16, passing: 52, dribbling: 26, defending: 35, physical: 76 }),
  createPlayer("c-gk-2", "Gregor Kobel", "Kobel", "Switzerland", "CH", "GK", "first-team", 83, { pace: 46, shooting: 14, passing: 50, dribbling: 24, defending: 34, physical: 78 }),
  createPlayer("c-gk-3", "Guillermo Ochoa", "Ochoa", "Mexico", "MX", "GK", "squad-player", 78, { pace: 42, shooting: 12, passing: 45, dribbling: 22, defending: 38, physical: 72 }),
  createPlayer("c-gk-4", "Matt Turner", "Turner", "USA", "US", "GK", "squad-player", 78, { pace: 44, shooting: 14, passing: 48, dribbling: 22, defending: 34, physical: 74 }),
  createPlayer("c-gk-5", "Yann Sommer", "Sommer", "Switzerland", "CH", "GK", "first-team", 84, { pace: 42, shooting: 16, passing: 55, dribbling: 28, defending: 38, physical: 70 }),

  // Defenders
  createPlayer("c-def-1", "Sergiño Dest", "Dest", "USA", "US", "DEF", "squad-player", 76, { pace: 82, shooting: 52, passing: 62, dribbling: 68, defending: 68, physical: 62 }),
  createPlayer("c-def-2", "Nayef Aguerd", "Aguerd", "Morocco", "MA", "DEF", "squad-player", 78, { pace: 62, shooting: 35, passing: 55, dribbling: 48, defending: 80, physical: 78 }),
  createPlayer("c-def-3", "César Montes", "Montes", "Mexico", "MX", "DEF", "squad-player", 76, { pace: 68, shooting: 32, passing: 50, dribbling: 42, defending: 78, physical: 80 }),
  createPlayer("c-def-4", "Alistair Johnston", "Johnston", "Canada", "CA", "DEF", "squad-player", 76, { pace: 78, shooting: 42, passing: 58, dribbling: 55, defending: 72, physical: 74 }),
  createPlayer("c-def-5", "Ricardo Pepi", "Pepi", "USA", "US", "DEF", "squad-player", 74, { pace: 72, shooting: 38, passing: 52, dribbling: 50, defending: 70, physical: 72 }),
  createPlayer("c-def-6", "Tosin Adarabioyo", "Tosin", "Nigeria", "NG", "DEF", "squad-player", 78, { pace: 68, shooting: 35, passing: 52, dribbling: 48, defending: 80, physical: 82 }),
  createPlayer("c-def-7", "Stefan de Vrij", "De Vrij", "Netherlands", "NL", "DEF", "first-team", 80, { pace: 58, shooting: 42, passing: 60, dribbling: 50, defending: 82, physical: 78 }),
  createPlayer("c-def-8", "Gonçalo Inácio", "Inácio", "Portugal", "PT", "DEF", "first-team", 80, { pace: 68, shooting: 38, passing: 62, dribbling: 55, defending: 82, physical: 76 }),

  // Midfielders
  createPlayer("c-mid-1", "Weston McKennie", "McKennie", "USA", "US", "MID", "squad-player", 78, { pace: 72, shooting: 62, passing: 68, dribbling: 70, defending: 68, physical: 78 }),
  createPlayer("c-mid-2", "Tyler Adams", "Adams", "USA", "US", "MID", "squad-player", 78, { pace: 74, shooting: 55, passing: 68, dribbling: 72, defending: 72, physical: 72 }),
  createPlayer("c-mid-3", "Sofyan Amrabat", "Amrabat", "Morocco", "MA", "MID", "first-team", 80, { pace: 68, shooting: 55, passing: 68, dribbling: 70, defending: 78, physical: 80 }),
  createPlayer("c-mid-4", "Stephen Eustáquio", "Eustáquio", "Canada", "CA", "MID", "squad-player", 78, { pace: 65, shooting: 62, passing: 72, dribbling: 70, defending: 70, physical: 72 }),
  createPlayer("c-mid-5", "Granit Xhaka", "Xhaka", "Switzerland", "CH", "MID", "first-team", 82, { pace: 58, shooting: 68, passing: 78, dribbling: 68, defending: 72, physical: 78 }),
  createPlayer("c-mid-6", "Edson Álvarez", "E. Álvarez", "Mexico", "MX", "MID", "first-team", 80, { pace: 62, shooting: 58, passing: 65, dribbling: 62, defending: 80, physical: 82 }),
  createPlayer("c-mid-7", "Yves Bissouma", "Bissouma", "Mali", "ML", "MID", "first-team", 80, { pace: 72, shooting: 60, passing: 65, dribbling: 72, defending: 78, physical: 82 }),
  createPlayer("c-mid-8", "Ismael Bennacer", "Bennacer", "Algeria", "DZ", "MID", "first-team", 80, { pace: 68, shooting: 58, passing: 72, dribbling: 78, defending: 72, physical: 68 }),

  // Forwards
  createPlayer("c-fwd-1", "Gio Reyna", "Reyna", "USA", "US", "FWD", "squad-player", 78, { pace: 78, shooting: 68, passing: 72, dribbling: 80, defending: 32, physical: 58 }),
  createPlayer("c-fwd-2", "Hakim Ziyech", "Ziyech", "Morocco", "MA", "FWD", "first-team", 80, { pace: 70, shooting: 76, passing: 82, dribbling: 85, defending: 30, physical: 55 }),
  createPlayer("c-fwd-3", "Hirving Lozano", "Lozano", "Mexico", "MX", "FWD", "squad-player", 78, { pace: 88, shooting: 72, passing: 65, dribbling: 80, defending: 28, physical: 62 }),
  createPlayer("c-fwd-4", "Xherdan Shaqiri", "Shaqiri", "Switzerland", "CH", "FWD", "squad-player", 76, { pace: 65, shooting: 78, passing: 75, dribbling: 82, defending: 25, physical: 62 }),
  createPlayer("c-fwd-5", "Sadio Mané", "Mané", "Senegal", "SN", "FWD", "first-team", 82, { pace: 85, shooting: 78, passing: 68, dribbling: 82, defending: 38, physical: 75 }),
  createPlayer("c-fwd-6", "Richarlison", "Richarlison", "Brazil", "BR", "FWD", "first-team", 80, { pace: 82, shooting: 76, passing: 60, dribbling: 76, defending: 35, physical: 78 }),
  createPlayer("c-fwd-7", "Breel Embolo", "Embolo", "Switzerland", "CH", "FWD", "squad-player", 78, { pace: 82, shooting: 72, passing: 58, dribbling: 72, defending: 32, physical: 80 }),
  createPlayer("c-fwd-8", "Ademola Lookman", "Lookman", "Nigeria", "NG", "FWD", "first-team", 82, { pace: 84, shooting: 76, passing: 70, dribbling: 82, defending: 30, physical: 65 }),

  // Japan
  createPlayer("c-def-9", "Ko Itakura", "Itakura", "Japan", "JP", "DEF", "squad-player", 78, { pace: 68, shooting: 35, passing: 58, dribbling: 50, defending: 80, physical: 78 }),
  createPlayer("c-mid-9", "Kaoru Mitoma", "Mitoma", "Japan", "JP", "MID", "first-team", 80, { pace: 85, shooting: 70, passing: 72, dribbling: 82, defending: 32, physical: 58 }),
  createPlayer("c-fwd-9", "Takuma Asano", "Asano", "Japan", "JP", "FWD", "squad-player", 76, { pace: 88, shooting: 68, passing: 58, dribbling: 72, defending: 28, physical: 65 }),
  createPlayer("c-mid-10", "Daichi Kamada", "Kamada", "Japan", "JP", "MID", "squad-player", 78, { pace: 72, shooting: 70, passing: 74, dribbling: 76, defending: 48, physical: 62 }),

  // South Korea
  createPlayer("c-mid-11", "Lee Kang-in", "Lee Kang-in", "South Korea", "KR", "MID", "first-team", 80, { pace: 72, shooting: 72, passing: 78, dribbling: 82, defending: 38, physical: 58 }),
  createPlayer("c-fwd-10", "Hwang Hee-chan", "Hwang", "South Korea", "KR", "FWD", "squad-player", 78, { pace: 88, shooting: 72, passing: 62, dribbling: 74, defending: 32, physical: 72 }),
  createPlayer("c-def-10", "Kim Young-gwon", "Kim YG", "South Korea", "KR", "DEF", "squad-player", 76, { pace: 62, shooting: 32, passing: 52, dribbling: 45, defending: 78, physical: 78 }),

  // Australia
  createPlayer("c-gk-6", "Mat Ryan", "Ryan", "Australia", "AU", "GK", "squad-player", 76, { pace: 42, shooting: 12, passing: 45, dribbling: 20, defending: 34, physical: 72 }),
  createPlayer("c-mid-12", "Aaron Mooy", "Mooy", "Australia", "AU", "MID", "squad-player", 76, { pace: 58, shooting: 62, passing: 72, dribbling: 68, defending: 62, physical: 68 }),
  createPlayer("c-fwd-11", "Mitchell Duke", "Duke", "Australia", "AU", "FWD", "squad-player", 72, { pace: 72, shooting: 68, passing: 52, dribbling: 60, defending: 35, physical: 80 }),

  // Saudi Arabia
  createPlayer("c-gk-7", "Mohammed Al-Owais", "Al-Owais", "Saudi Arabia", "SA", "GK", "squad-player", 76, { pace: 44, shooting: 12, passing: 42, dribbling: 18, defending: 36, physical: 76 }),
  createPlayer("c-mid-13", "Salem Al-Dawsari", "Al-Dawsari", "Saudi Arabia", "SA", "MID", "squad-player", 78, { pace: 78, shooting: 72, passing: 72, dribbling: 80, defending: 32, physical: 58 }),
  createPlayer("c-fwd-12", "Firas Al-Buraikan", "Al-Buraikan", "Saudi Arabia", "SA", "FWD", "squad-player", 74, { pace: 80, shooting: 72, passing: 58, dribbling: 72, defending: 25, physical: 68 }),

  // Senegal
  createPlayer("c-def-11", "Kalidou Koulibaly", "Koulibaly", "Senegal", "SN", "DEF", "first-team", 80, { pace: 68, shooting: 38, passing: 55, dribbling: 52, defending: 84, physical: 85 }),
  createPlayer("c-mid-14", "Idrissa Gueye", "Gueye", "Senegal", "SN", "MID", "squad-player", 78, { pace: 68, shooting: 58, passing: 68, dribbling: 68, defending: 78, physical: 78 }),

  // Cameroon
  createPlayer("c-gk-8", "André Onana", "Onana", "Cameroon", "CM", "GK", "first-team", 82, { pace: 52, shooting: 18, passing: 62, dribbling: 35, defending: 35, physical: 78 }),
  createPlayer("c-fwd-13", "Eric Maxim Choupo-Moting", "Choupo-Moting", "Cameroon", "CM", "FWD", "squad-player", 76, { pace: 65, shooting: 72, passing: 58, dribbling: 68, defending: 32, physical: 82 }),

  // Ghana
  createPlayer("c-mid-15", "Mohammed Kudus", "Kudus", "Ghana", "GH", "MID", "first-team", 80, { pace: 78, shooting: 74, passing: 68, dribbling: 82, defending: 42, physical: 72 }),
  createPlayer("c-fwd-14", "Inaki Williams", "I. Williams", "Ghana", "GH", "FWD", "squad-player", 78, { pace: 90, shooting: 72, passing: 58, dribbling: 76, defending: 28, physical: 78 }),
  createPlayer("c-def-12", "Mohammed Salisu", "Salisu", "Ghana", "GH", "DEF", "squad-player", 78, { pace: 72, shooting: 32, passing: 50, dribbling: 48, defending: 80, physical: 82 }),

  // Colombia
  createPlayer("c-fwd-15", "Luis Díaz", "L. Díaz", "Colombia", "CO", "FWD", "first-team", 82, { pace: 88, shooting: 76, passing: 72, dribbling: 84, defending: 32, physical: 62 }),
  createPlayer("c-mid-16", "James Rodríguez", "James", "Colombia", "CO", "MID", "squad-player", 78, { pace: 55, shooting: 75, passing: 85, dribbling: 78, defending: 30, physical: 52 }),
  createPlayer("c-def-13", "Davinson Sánchez", "D. Sánchez", "Colombia", "CO", "DEF", "squad-player", 78, { pace: 72, shooting: 35, passing: 48, dribbling: 45, defending: 80, physical: 82 }),

  // Ecuador
  createPlayer("c-fwd-16", "Enner Valencia", "E. Valencia", "Ecuador", "EC", "FWD", "squad-player", 78, { pace: 78, shooting: 76, passing: 55, dribbling: 68, defending: 28, physical: 78 }),
  createPlayer("c-mid-17", "Moisés Caicedo", "Caicedo", "Ecuador", "EC", "MID", "first-team", 82, { pace: 72, shooting: 62, passing: 72, dribbling: 72, defending: 80, physical: 80 }),
  createPlayer("c-def-14", "Pervis Estupiñán", "Estupiñán", "Ecuador", "EC", "DEF", "first-team", 80, { pace: 85, shooting: 55, passing: 68, dribbling: 68, defending: 74, physical: 72 }),

  // Denmark
  createPlayer("c-fwd-17", "Rasmus Højlund", "Højlund", "Denmark", "DK", "FWD", "first-team", 80, { pace: 82, shooting: 78, passing: 58, dribbling: 74, defending: 28, physical: 78 }),
  createPlayer("c-def-15", "Andreas Christensen", "Christensen", "Denmark", "DK", "DEF", "first-team", 80, { pace: 60, shooting: 38, passing: 62, dribbling: 55, defending: 82, physical: 72 }),

  // Sweden
  createPlayer("c-mid-18", "Dejan Kulusevski", "Kulusevski", "Sweden", "SE", "MID", "first-team", 80, { pace: 78, shooting: 70, passing: 74, dribbling: 80, defending: 42, physical: 72 }),
  createPlayer("c-fwd-18", "Viktor Gyökeres", "Gyökeres", "Sweden", "SE", "FWD", "first-team", 82, { pace: 82, shooting: 82, passing: 58, dribbling: 76, defending: 32, physical: 82 }),

  // Poland
  createPlayer("c-gk-9", "Wojciech Szczęsny", "Szczęsny", "Poland", "PL", "GK", "first-team", 82, { pace: 42, shooting: 14, passing: 48, dribbling: 22, defending: 38, physical: 76 }),
  createPlayer("c-mid-19", "Nicola Zalewski", "Zalewski", "Poland", "PL", "MID", "squad-player", 76, { pace: 80, shooting: 58, passing: 68, dribbling: 74, defending: 55, physical: 62 }),
  createPlayer("c-def-16", "Jan Bednarek", "Bednarek", "Poland", "PL", "DEF", "squad-player", 76, { pace: 62, shooting: 32, passing: 48, dribbling: 42, defending: 78, physical: 80 }),

  // Serbia
  createPlayer("c-mid-20", "Sergej Milinković-Savić", "SMS", "Serbia", "RS", "MID", "first-team", 80, { pace: 62, shooting: 74, passing: 78, dribbling: 76, defending: 62, physical: 82 }),
  createPlayer("c-fwd-19", "Aleksandar Mitrović", "Mitrović", "Serbia", "RS", "FWD", "squad-player", 78, { pace: 62, shooting: 80, passing: 52, dribbling: 62, defending: 35, physical: 85 }),

  // Turkey
  createPlayer("c-def-17", "Merih Demiral", "Demiral", "Turkey", "TR", "DEF", "squad-player", 78, { pace: 70, shooting: 38, passing: 48, dribbling: 45, defending: 82, physical: 82 }),
  createPlayer("c-fwd-20", "Arda Güler", "A. Güler", "Turkey", "TR", "FWD", "first-team", 80, { pace: 72, shooting: 78, passing: 80, dribbling: 84, defending: 25, physical: 52 }),
  createPlayer("c-mid-21", "Kenan Yıldız", "K. Yıldız", "Turkey", "TR", "MID", "squad-player", 78, { pace: 78, shooting: 72, passing: 72, dribbling: 80, defending: 30, physical: 58 }),

  // Tunisia
  createPlayer("c-def-18", "Dylan Bronn", "Bronn", "Tunisia", "TN", "DEF", "squad-player", 74, { pace: 62, shooting: 35, passing: 50, dribbling: 45, defending: 76, physical: 78 }),
  createPlayer("c-mid-22", "Aïssa Laïdouni", "Laïdouni", "Tunisia", "TN", "MID", "squad-player", 76, { pace: 72, shooting: 58, passing: 68, dribbling: 68, defending: 72, physical: 78 }),

  // Iran
  createPlayer("c-fwd-21", "Mehdi Taremi", "Taremi", "Iran", "IR", "FWD", "first-team", 80, { pace: 72, shooting: 80, passing: 62, dribbling: 72, defending: 38, physical: 78 }),
  createPlayer("c-gk-10", "Alireza Beiranvand", "Beiranvand", "Iran", "IR", "GK", "squad-player", 76, { pace: 42, shooting: 12, passing: 42, dribbling: 18, defending: 35, physical: 78 }),

  // Costa Rica
  createPlayer("c-gk-11", "Keylor Navas", "Navas", "Costa Rica", "CR", "GK", "first-team", 80, { pace: 48, shooting: 14, passing: 45, dribbling: 22, defending: 38, physical: 72 }),
  createPlayer("c-def-19", "Francisco Calvo", "Calvo", "Costa Rica", "CR", "DEF", "squad-player", 74, { pace: 68, shooting: 35, passing: 48, dribbling: 42, defending: 74, physical: 76 }),

  // Qatar
  createPlayer("c-fwd-22", "Almoez Ali", "Almoez Ali", "Qatar", "QA", "FWD", "squad-player", 74, { pace: 78, shooting: 72, passing: 52, dribbling: 68, defending: 22, physical: 65 }),
  createPlayer("c-mid-23", "Akram Afif", "Afif", "Qatar", "QA", "MID", "squad-player", 76, { pace: 80, shooting: 68, passing: 72, dribbling: 78, defending: 28, physical: 55 }),

  // Ukraine
  createPlayer("c-fwd-23", "Artem Dovbyk", "Dovbyk", "Ukraine", "UA", "FWD", "first-team", 80, { pace: 72, shooting: 80, passing: 55, dribbling: 68, defending: 28, physical: 82 }),
  createPlayer("c-mid-24", "Oleksandr Zinchenko", "Zinchenko", "Ukraine", "UA", "MID", "first-team", 80, { pace: 68, shooting: 58, passing: 78, dribbling: 75, defending: 68, physical: 62 }),
  createPlayer("c-fwd-24", "Mykhailo Mudryk", "Mudryk", "Ukraine", "UA", "FWD", "squad-player", 78, { pace: 92, shooting: 68, passing: 65, dribbling: 80, defending: 25, physical: 55 }),

  // Austria
  createPlayer("c-def-20", "David Alaba", "Alaba", "Austria", "AT", "DEF", "first-team", 82, { pace: 72, shooting: 62, passing: 72, dribbling: 68, defending: 82, physical: 75 }),
  createPlayer("c-mid-25", "Marcel Sabitzer", "Sabitzer", "Austria", "AT", "MID", "squad-player", 78, { pace: 72, shooting: 72, passing: 72, dribbling: 72, defending: 62, physical: 72 }),
  createPlayer("c-mid-26", "Konrad Laimer", "Laimer", "Austria", "AT", "MID", "squad-player", 78, { pace: 78, shooting: 60, passing: 68, dribbling: 70, defending: 72, physical: 80 }),

  // Scotland
  createPlayer("c-mid-27", "Scott McTominay", "McTominay", "Scotland", "GB-SCT", "MID", "squad-player", 78, { pace: 72, shooting: 72, passing: 68, dribbling: 68, defending: 72, physical: 82 }),
  createPlayer("c-def-21", "Andrew Robertson", "Robertson", "Scotland", "GB-SCT", "DEF", "first-team", 82, { pace: 78, shooting: 50, passing: 78, dribbling: 68, defending: 76, physical: 72 }),

  // Wales
  createPlayer("c-mid-28", "Aaron Ramsey", "Ramsey", "Wales", "GB-WLS", "MID", "squad-player", 74, { pace: 62, shooting: 68, passing: 72, dribbling: 72, defending: 55, physical: 58 }),

  // Paraguay
  createPlayer("c-def-22", "Omar Alderete", "Alderete", "Paraguay", "PY", "DEF", "squad-player", 76, { pace: 62, shooting: 35, passing: 48, dribbling: 42, defending: 78, physical: 80 }),
  createPlayer("c-mid-29", "Miguel Almirón", "Almirón", "Paraguay", "PY", "MID", "squad-player", 78, { pace: 85, shooting: 70, passing: 72, dribbling: 80, defending: 32, physical: 58 }),

  // Peru
  createPlayer("c-fwd-25", "Gianluca Lapadula", "Lapadula", "Peru", "PE", "FWD", "squad-player", 74, { pace: 68, shooting: 72, passing: 52, dribbling: 65, defending: 30, physical: 78 }),

  // Jamaica
  createPlayer("c-fwd-26", "Leon Bailey", "Bailey", "Jamaica", "JM", "FWD", "squad-player", 78, { pace: 90, shooting: 72, passing: 62, dribbling: 80, defending: 25, physical: 62 }),
  createPlayer("c-mid-30", "Michail Antonio", "Antonio", "Jamaica", "JM", "MID", "squad-player", 76, { pace: 78, shooting: 72, passing: 55, dribbling: 68, defending: 35, physical: 85 }),
]

/** Sub-position seed for hand-typed marquee players. Keyed by
 *  player.id. `primary` lights up the card chip; `also` extends the
 *  positions slide on the composite-card-modal. Versatile players
 *  (Mbappé covers LW + ST, Valverde covers CM + RB + RW) get the
 *  full list. Players not in this map default to a sensible single
 *  role inferred from primary position (CB for DEF, CM for MID, ST
 *  for FWD, GK for GK).
 *
 *  The scraped seed (`wc26-provisional.json`) bakes subPosition and
 *  subPositions directly into each Player object, bypassing this
 *  map entirely. This map only services the hand-typed fallback. */
const SUB_POSITION_OVERRIDES: Record<string, { primary: SubPosition; also?: SubPosition[] }> = {
  // World class — GKs
  "e-gk-1":  { primary: "GK" },
  "e-gk-2":  { primary: "GK" },
  "e-gk-3":  { primary: "GK" },
  // World class — DEFs
  "e-def-1": { primary: "CB" },                          // Van Dijk
  "e-def-2": { primary: "CB" },                          // R. Dias
  "e-def-3": { primary: "CB" },                          // Saliba
  "e-def-4": { primary: "CB", also: ["LB"] },            // Rüdiger
  "e-def-5": { primary: "CB", also: ["LB"] },            // Gvardiol
  "e-def-6": { primary: "RB", also: ["CM"] },            // TAA
  "e-def-7": { primary: "RB" },                          // Hakimi
  // World class — MIDs
  "e-mid-1": { primary: "AM", also: ["CM"] },            // Bellingham
  "e-mid-2": { primary: "AM", also: ["CM"] },            // De Bruyne
  "e-mid-3": { primary: "CM", also: ["AM"] },            // Pedri
  "e-mid-4": { primary: "AM" },                          // Wirtz
  "e-mid-5": { primary: "AM" },                          // Ødegaard
  "e-mid-6": { primary: "AM", also: ["CM"] },            // B. Fernandes
  "e-mid-7": { primary: "RW" },                          // L. Yamal
  "e-mid-8": { primary: "AM", also: ["LW", "RW"] },      // Musiala
  "e-mid-9": { primary: "DM" },                          // Rodri
  "e-mid-10": { primary: "CM", also: ["RB", "RW"] },     // Valverde
  // World class — FWDs
  "e-fwd-1": { primary: "LW", also: ["ST"] },            // Mbappé
  "e-fwd-2": { primary: "ST" },                          // Haaland
  "e-fwd-3": { primary: "LW" },                          // Vinícius Jr
  "e-fwd-4": { primary: "RW", also: ["AM", "ST"] },      // Messi
  "e-fwd-5": { primary: "RW" },                          // Salah
  "e-fwd-6": { primary: "ST", also: ["AM"] },            // Kane
  "e-fwd-7": { primary: "RW", also: ["LW"] },            // Saka
  "e-fwd-8": { primary: "AM", also: ["LW", "RW"] },      // Foden
  "e-fwd-9": { primary: "ST" },                          // Lautaro
  "e-fwd-10": { primary: "ST", also: ["AM"] },           // J. Álvarez
  // Elite — GKs
  "s-gk-1":  { primary: "GK" }, "s-gk-2":  { primary: "GK" }, "s-gk-3":  { primary: "GK" },
  "s-gk-4":  { primary: "GK" }, "s-gk-5":  { primary: "GK" }, "s-gk-6":  { primary: "GK" },
  // Elite — DEFs
  "s-def-1":  { primary: "CB" },                         // Marquinhos
  "s-def-2":  { primary: "CB" },                         // L. Martínez
  "s-def-3":  { primary: "CB", also: ["RB"] },           // Koundé
  "s-def-4":  { primary: "RB" },                         // Walker
  "s-def-5":  { primary: "LB" },                         // T. Hernández
  "s-def-6":  { primary: "CB" },                         // Otamendi
  "s-def-7":  { primary: "RB" },                         // Dumfries
  "s-def-8":  { primary: "CB", also: ["LB"] },           // Aké
  "s-def-9":  { primary: "CB" },                         // Upamecano
  "s-def-10": { primary: "LB" },                         // A. Davies
  // Elite — MIDs
  "s-mid-1":  { primary: "DM", also: ["CM"] },           // Rice
  "s-mid-2":  { primary: "CM" },                         // F. de Jong
  "s-mid-3":  { primary: "CM", also: ["AM"] },           // Gavi
  "s-mid-4":  { primary: "CM", also: ["DM"] },           // E. Fernández
  "s-mid-5":  { primary: "DM", also: ["CB"] },           // Tchouaméni
  "s-mid-6":  { primary: "CM" },                         // Mac Allister
  "s-mid-7":  { primary: "CM" },                         // Barella
  "s-mid-8":  { primary: "LW", also: ["RW", "AM"] },     // Pulisic
  "s-mid-9":  { primary: "AM", also: ["LW", "RW"] },     // D. Olmo
  "s-mid-10": { primary: "CM" },                         // Mainoo
  // Elite — FWDs
  "s-fwd-1":  { primary: "RW", also: ["LW", "ST"] },     // Rodrygo
  "s-fwd-2":  { primary: "LW" },                         // Leão
  "s-fwd-3":  { primary: "ST" },                         // Kolo Muani
  "s-fwd-4":  { primary: "ST" },                         // Morata
  "s-fwd-5":  { primary: "LW", also: ["ST"] },           // Gakpo
  "s-fwd-6":  { primary: "ST" },                         // D. Núñez
  "s-fwd-7":  { primary: "ST" },                         // Watkins
  "s-fwd-8":  { primary: "ST" },                         // Endrick
  "s-fwd-9":  { primary: "ST" },                         // J. David
  "s-fwd-10": { primary: "ST" },                         // Osimhen
}

/** Sensible single-role default by primary 4-bucket position. Used
 *  for hand-typed players who don't yet have an entry in
 *  SUB_POSITION_OVERRIDES — keeps the positions-slide pitch from
 *  rendering a sea of grey for unlabelled players. */
function defaultSub(p: Position): SubPosition {
  switch (p) {
    case "GK":  return "GK"
    case "DEF": return "CB"
    case "MID": return "CM"
    case "FWD": return "ST"
  }
}

function enrichWithSubPositions(player: Player): Player {
  if (player.subPosition || player.subPositions) return player    // already enriched
  const override = SUB_POSITION_OVERRIDES[player.id]
  if (!override) {
    const fallback = defaultSub(player.position)
    return { ...player, subPosition: fallback, subPositions: [fallback] }
  }
  const list = [override.primary, ...(override.also ?? [])]
  return { ...player, subPosition: override.primary, subPositions: list }
}

/** Hand-typed fallback — enriched with sub-position metadata so the
 *  composite-card-modal positions slide + browse-row display read
 *  correctly even before the scrape pipeline runs. */
const FALLBACK_PLAYERS: Player[] = [...WORLD_CLASS_PLAYERS, ...ELITE_PLAYERS, ...SQUAD_PLAYERS]
  .map(enrichWithSubPositions)

/** True when the roster is the ingest's output rather than the
 *  hand-typed stand-in. Anything that depends on eligibility should
 *  check this before concluding that a user simply owns nothing
 *  playable. */
export const HAS_SEASON_SEED =
  Array.isArray(seasonSeed) && (seasonSeed as unknown[]).length > 0

/**
 * Active player roster.
 *
 * The season seed when it exists; the hand-typed list otherwise. The
 * fallback is a development convenience and NOT a working game — its
 * players have no club, so no card built on them is eligible for any
 * competition.
 */
export const ALL_PLAYERS: Player[] = HAS_SEASON_SEED
  ? (seasonSeed as unknown as Player[]).map(enrichWithSubPositions)
  : FALLBACK_PLAYERS

if (!HAS_SEASON_SEED && process.env.NODE_ENV !== "test") {
  // Loud, once, at import. A roster of national-team players in a club
  // competition is the kind of wrong that looks fine until nothing
  // scores.
  console.warn(
    "[players] No season seed — running on the hand-typed fallback.\n" +
      "          These players have no clubId, so NOTHING is eligible for any\n" +
      "          competition. Run: npm run ingest:rosters -- --ratings <EA file>",
  )
}

export function getPlayerById(id: string): Player | undefined {
  return ALL_PLAYERS.find((p) => p.id === id)
}
