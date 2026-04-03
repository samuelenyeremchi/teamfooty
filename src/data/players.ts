import { Player, Position, Rarity } from "@/types"

// Predicted 2026 World Cup squads - Elite & Standard tier players
// Common tier players are generated dynamically
// This is preliminary data - will be updated when official squads are announced

function createPlayer(
  id: string,
  name: string,
  shortName: string,
  nationality: string,
  nationalityCode: string,
  position: Position,
  rarity: Rarity,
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
    rarity,
    rating,
    maxSupply: rarity === "elite" ? 500 : rarity === "standard" ? 3000 : 99999,
    currentSupply: 0,
    stats,
  }
}

export const ELITE_PLAYERS: Player[] = [
  // Goalkeepers
  createPlayer("e-gk-1", "Thibaut Courtois", "Courtois", "Belgium", "BE", "GK", "elite", 90, { pace: 50, shooting: 20, passing: 55, dribbling: 30, defending: 40, physical: 82 }),
  createPlayer("e-gk-2", "Alisson Becker", "Alisson", "Brazil", "BR", "GK", "elite", 89, { pace: 52, shooting: 18, passing: 58, dribbling: 32, defending: 38, physical: 84 }),
  createPlayer("e-gk-3", "Emiliano Martínez", "E. Martínez", "Argentina", "AR", "GK", "elite", 88, { pace: 48, shooting: 22, passing: 52, dribbling: 28, defending: 42, physical: 80 }),

  // Defenders
  createPlayer("e-def-1", "Virgil van Dijk", "Van Dijk", "Netherlands", "NL", "DEF", "elite", 90, { pace: 72, shooting: 55, passing: 70, dribbling: 60, defending: 92, physical: 88 }),
  createPlayer("e-def-2", "Rúben Dias", "R. Dias", "Portugal", "PT", "DEF", "elite", 88, { pace: 65, shooting: 42, passing: 65, dribbling: 52, defending: 90, physical: 85 }),
  createPlayer("e-def-3", "William Saliba", "Saliba", "France", "FR", "DEF", "elite", 88, { pace: 75, shooting: 35, passing: 62, dribbling: 55, defending: 89, physical: 83 }),
  createPlayer("e-def-4", "Antonio Rüdiger", "Rüdiger", "Germany", "DE", "DEF", "elite", 87, { pace: 78, shooting: 48, passing: 58, dribbling: 50, defending: 87, physical: 86 }),
  createPlayer("e-def-5", "Josko Gvardiol", "Gvardiol", "Croatia", "HR", "DEF", "elite", 87, { pace: 76, shooting: 45, passing: 64, dribbling: 58, defending: 86, physical: 82 }),
  createPlayer("e-def-6", "Trent Alexander-Arnold", "TAA", "England", "GB", "DEF", "elite", 87, { pace: 78, shooting: 62, passing: 88, dribbling: 72, defending: 75, physical: 70 }),
  createPlayer("e-def-7", "Achraf Hakimi", "Hakimi", "Morocco", "MA", "DEF", "elite", 86, { pace: 92, shooting: 60, passing: 72, dribbling: 78, defending: 78, physical: 74 }),

  // Midfielders
  createPlayer("e-mid-1", "Jude Bellingham", "Bellingham", "England", "GB", "MID", "elite", 91, { pace: 78, shooting: 82, passing: 80, dribbling: 86, defending: 65, physical: 80 }),
  createPlayer("e-mid-2", "Kevin De Bruyne", "De Bruyne", "Belgium", "BE", "MID", "elite", 90, { pace: 72, shooting: 85, passing: 94, dribbling: 82, defending: 55, physical: 72 }),
  createPlayer("e-mid-3", "Pedri", "Pedri", "Spain", "ES", "MID", "elite", 89, { pace: 74, shooting: 70, passing: 88, dribbling: 90, defending: 62, physical: 65 }),
  createPlayer("e-mid-4", "Florian Wirtz", "Wirtz", "Germany", "DE", "MID", "elite", 89, { pace: 78, shooting: 80, passing: 85, dribbling: 88, defending: 48, physical: 62 }),
  createPlayer("e-mid-5", "Martin Ødegaard", "Ødegaard", "Norway", "NO", "MID", "elite", 88, { pace: 72, shooting: 78, passing: 90, dribbling: 86, defending: 52, physical: 60 }),
  createPlayer("e-mid-6", "Bruno Fernandes", "B. Fernandes", "Portugal", "PT", "MID", "elite", 88, { pace: 70, shooting: 82, passing: 86, dribbling: 80, defending: 55, physical: 72 }),
  createPlayer("e-mid-7", "Lamine Yamal", "L. Yamal", "Spain", "ES", "MID", "elite", 88, { pace: 92, shooting: 75, passing: 82, dribbling: 90, defending: 30, physical: 55 }),
  createPlayer("e-mid-8", "Jamal Musiala", "Musiala", "Germany", "DE", "MID", "elite", 88, { pace: 80, shooting: 76, passing: 80, dribbling: 92, defending: 38, physical: 62 }),
  createPlayer("e-mid-9", "Rodri", "Rodri", "Spain", "ES", "MID", "elite", 91, { pace: 58, shooting: 72, passing: 82, dribbling: 72, defending: 85, physical: 82 }),
  createPlayer("e-mid-10", "Federico Valverde", "Valverde", "Uruguay", "UY", "MID", "elite", 88, { pace: 85, shooting: 78, passing: 78, dribbling: 78, defending: 72, physical: 82 }),

  // Forwards
  createPlayer("e-fwd-1", "Kylian Mbappé", "Mbappé", "France", "FR", "FWD", "elite", 93, { pace: 97, shooting: 90, passing: 78, dribbling: 92, defending: 35, physical: 78 }),
  createPlayer("e-fwd-2", "Erling Haaland", "Haaland", "Norway", "NO", "FWD", "elite", 92, { pace: 88, shooting: 94, passing: 62, dribbling: 75, defending: 40, physical: 90 }),
  createPlayer("e-fwd-3", "Vinícius Jr", "Vinícius Jr", "Brazil", "BR", "FWD", "elite", 92, { pace: 95, shooting: 82, passing: 75, dribbling: 94, defending: 28, physical: 68 }),
  createPlayer("e-fwd-4", "Lionel Messi", "Messi", "Argentina", "AR", "FWD", "elite", 88, { pace: 65, shooting: 88, passing: 90, dribbling: 92, defending: 30, physical: 55 }),
  createPlayer("e-fwd-5", "Mohamed Salah", "Salah", "Egypt", "EG", "FWD", "elite", 89, { pace: 88, shooting: 88, passing: 78, dribbling: 86, defending: 42, physical: 72 }),
  createPlayer("e-fwd-6", "Harry Kane", "Kane", "England", "GB", "FWD", "elite", 89, { pace: 68, shooting: 92, passing: 82, dribbling: 78, defending: 48, physical: 78 }),
  createPlayer("e-fwd-7", "Bukayo Saka", "Saka", "England", "GB", "FWD", "elite", 88, { pace: 85, shooting: 78, passing: 82, dribbling: 88, defending: 55, physical: 68 }),
  createPlayer("e-fwd-8", "Phil Foden", "Foden", "England", "GB", "FWD", "elite", 88, { pace: 82, shooting: 80, passing: 84, dribbling: 90, defending: 42, physical: 58 }),
  createPlayer("e-fwd-9", "Lautaro Martínez", "Lautaro", "Argentina", "AR", "FWD", "elite", 88, { pace: 80, shooting: 86, passing: 68, dribbling: 82, defending: 42, physical: 80 }),
  createPlayer("e-fwd-10", "Julián Álvarez", "J. Álvarez", "Argentina", "AR", "FWD", "elite", 87, { pace: 82, shooting: 82, passing: 72, dribbling: 84, defending: 52, physical: 72 }),
]

export const STANDARD_PLAYERS: Player[] = [
  // GKs
  createPlayer("s-gk-1", "Marc-André ter Stegen", "Ter Stegen", "Germany", "DE", "GK", "standard", 86, { pace: 45, shooting: 15, passing: 62, dribbling: 28, defending: 35, physical: 78 }),
  createPlayer("s-gk-2", "Mike Maignan", "Maignan", "France", "FR", "GK", "standard", 86, { pace: 52, shooting: 18, passing: 55, dribbling: 30, defending: 38, physical: 82 }),
  createPlayer("s-gk-3", "Ederson", "Ederson", "Brazil", "BR", "GK", "standard", 87, { pace: 55, shooting: 20, passing: 65, dribbling: 35, defending: 35, physical: 80 }),
  createPlayer("s-gk-4", "Dominik Livakovic", "Livakovic", "Croatia", "HR", "GK", "standard", 84, { pace: 48, shooting: 16, passing: 50, dribbling: 26, defending: 36, physical: 78 }),
  createPlayer("s-gk-5", "Yassine Bounou", "Bounou", "Morocco", "MA", "GK", "standard", 84, { pace: 45, shooting: 14, passing: 48, dribbling: 24, defending: 40, physical: 80 }),
  createPlayer("s-gk-6", "Jordan Pickford", "Pickford", "England", "GB", "GK", "standard", 84, { pace: 50, shooting: 18, passing: 55, dribbling: 28, defending: 36, physical: 76 }),

  // Defenders
  createPlayer("s-def-1", "Marquinhos", "Marquinhos", "Brazil", "BR", "DEF", "standard", 85, { pace: 72, shooting: 42, passing: 62, dribbling: 55, defending: 88, physical: 82 }),
  createPlayer("s-def-2", "Lisandro Martínez", "L. Martínez", "Argentina", "AR", "DEF", "standard", 85, { pace: 70, shooting: 40, passing: 60, dribbling: 52, defending: 85, physical: 80 }),
  createPlayer("s-def-3", "Jules Koundé", "Koundé", "France", "FR", "DEF", "standard", 85, { pace: 80, shooting: 45, passing: 65, dribbling: 62, defending: 84, physical: 75 }),
  createPlayer("s-def-4", "Kyle Walker", "Walker", "England", "GB", "DEF", "standard", 84, { pace: 88, shooting: 48, passing: 62, dribbling: 65, defending: 80, physical: 82 }),
  createPlayer("s-def-5", "Theo Hernández", "T. Hernández", "France", "FR", "DEF", "standard", 85, { pace: 90, shooting: 62, passing: 70, dribbling: 72, defending: 72, physical: 78 }),
  createPlayer("s-def-6", "Nicolás Otamendi", "Otamendi", "Argentina", "AR", "DEF", "standard", 82, { pace: 55, shooting: 45, passing: 52, dribbling: 48, defending: 84, physical: 82 }),
  createPlayer("s-def-7", "Denzel Dumfries", "Dumfries", "Netherlands", "NL", "DEF", "standard", 83, { pace: 82, shooting: 58, passing: 62, dribbling: 60, defending: 76, physical: 82 }),
  createPlayer("s-def-8", "Nathan Aké", "Aké", "Netherlands", "NL", "DEF", "standard", 83, { pace: 72, shooting: 38, passing: 60, dribbling: 55, defending: 82, physical: 78 }),
  createPlayer("s-def-9", "Dayo Upamecano", "Upamecano", "France", "FR", "DEF", "standard", 83, { pace: 78, shooting: 38, passing: 55, dribbling: 50, defending: 82, physical: 85 }),
  createPlayer("s-def-10", "Alphonso Davies", "A. Davies", "Canada", "CA", "DEF", "standard", 84, { pace: 94, shooting: 55, passing: 68, dribbling: 78, defending: 72, physical: 72 }),

  // Midfielders
  createPlayer("s-mid-1", "Declan Rice", "Rice", "England", "GB", "MID", "standard", 86, { pace: 68, shooting: 68, passing: 72, dribbling: 70, defending: 82, physical: 80 }),
  createPlayer("s-mid-2", "Frenkie de Jong", "F. de Jong", "Netherlands", "NL", "MID", "standard", 86, { pace: 72, shooting: 62, passing: 82, dribbling: 85, defending: 65, physical: 68 }),
  createPlayer("s-mid-3", "Gavi", "Gavi", "Spain", "ES", "MID", "standard", 85, { pace: 72, shooting: 68, passing: 78, dribbling: 82, defending: 65, physical: 72 }),
  createPlayer("s-mid-4", "Enzo Fernández", "E. Fernández", "Argentina", "AR", "MID", "standard", 85, { pace: 70, shooting: 72, passing: 82, dribbling: 78, defending: 72, physical: 75 }),
  createPlayer("s-mid-5", "Aurélien Tchouaméni", "Tchouaméni", "France", "FR", "MID", "standard", 85, { pace: 72, shooting: 65, passing: 75, dribbling: 70, defending: 82, physical: 82 }),
  createPlayer("s-mid-6", "Alexis Mac Allister", "Mac Allister", "Argentina", "AR", "MID", "standard", 85, { pace: 68, shooting: 70, passing: 80, dribbling: 78, defending: 68, physical: 72 }),
  createPlayer("s-mid-7", "Nicolò Barella", "Barella", "Italy", "IT", "MID", "standard", 86, { pace: 72, shooting: 72, passing: 82, dribbling: 78, defending: 72, physical: 78 }),
  createPlayer("s-mid-8", "Christian Pulisic", "Pulisic", "USA", "US", "MID", "standard", 82, { pace: 82, shooting: 72, passing: 75, dribbling: 82, defending: 38, physical: 62 }),
  createPlayer("s-mid-9", "Dani Olmo", "D. Olmo", "Spain", "ES", "MID", "standard", 85, { pace: 74, shooting: 78, passing: 82, dribbling: 84, defending: 42, physical: 60 }),
  createPlayer("s-mid-10", "Kobbie Mainoo", "Mainoo", "England", "GB", "MID", "standard", 82, { pace: 72, shooting: 62, passing: 75, dribbling: 78, defending: 68, physical: 70 }),

  // Forwards
  createPlayer("s-fwd-1", "Rodrygo", "Rodrygo", "Brazil", "BR", "FWD", "standard", 86, { pace: 88, shooting: 78, passing: 75, dribbling: 85, defending: 32, physical: 65 }),
  createPlayer("s-fwd-2", "Rafael Leão", "Leão", "Portugal", "PT", "FWD", "standard", 86, { pace: 92, shooting: 78, passing: 72, dribbling: 88, defending: 28, physical: 72 }),
  createPlayer("s-fwd-3", "Randal Kolo Muani", "Kolo Muani", "France", "FR", "FWD", "standard", 82, { pace: 82, shooting: 76, passing: 68, dribbling: 75, defending: 42, physical: 78 }),
  createPlayer("s-fwd-4", "Álvaro Morata", "Morata", "Spain", "ES", "FWD", "standard", 82, { pace: 74, shooting: 78, passing: 62, dribbling: 72, defending: 38, physical: 76 }),
  createPlayer("s-fwd-5", "Cody Gakpo", "Gakpo", "Netherlands", "NL", "FWD", "standard", 84, { pace: 82, shooting: 78, passing: 72, dribbling: 80, defending: 38, physical: 72 }),
  createPlayer("s-fwd-6", "Darwin Núñez", "D. Núñez", "Uruguay", "UY", "FWD", "standard", 84, { pace: 90, shooting: 82, passing: 58, dribbling: 75, defending: 35, physical: 82 }),
  createPlayer("s-fwd-7", "Ollie Watkins", "Watkins", "England", "GB", "FWD", "standard", 83, { pace: 82, shooting: 78, passing: 68, dribbling: 76, defending: 40, physical: 78 }),
  createPlayer("s-fwd-8", "Endrick", "Endrick", "Brazil", "BR", "FWD", "standard", 80, { pace: 82, shooting: 78, passing: 60, dribbling: 78, defending: 30, physical: 75 }),
  createPlayer("s-fwd-9", "Jonathan David", "J. David", "Canada", "CA", "FWD", "standard", 82, { pace: 82, shooting: 80, passing: 62, dribbling: 75, defending: 35, physical: 72 }),
  createPlayer("s-fwd-10", "Victor Osimhen", "Osimhen", "Nigeria", "NG", "FWD", "standard", 86, { pace: 88, shooting: 84, passing: 55, dribbling: 78, defending: 30, physical: 82 }),

  // Additional Standard players
  createPlayer("s-mid-11", "Takefusa Kubo", "Kubo", "Japan", "JP", "MID", "standard", 82, { pace: 80, shooting: 72, passing: 76, dribbling: 84, defending: 35, physical: 58 }),
  createPlayer("s-mid-12", "Piotr Zielinski", "Zielinski", "Poland", "PL", "MID", "standard", 83, { pace: 68, shooting: 74, passing: 80, dribbling: 82, defending: 52, physical: 68 }),
  createPlayer("s-mid-13", "Christian Eriksen", "Eriksen", "Denmark", "DK", "MID", "standard", 82, { pace: 58, shooting: 78, passing: 85, dribbling: 78, defending: 42, physical: 55 }),
  createPlayer("s-mid-14", "Hakan Çalhanoğlu", "Çalhanoğlu", "Turkey", "TR", "MID", "standard", 84, { pace: 62, shooting: 78, passing: 82, dribbling: 76, defending: 65, physical: 72 }),
  createPlayer("s-fwd-11", "Robert Lewandowski", "Lewandowski", "Poland", "PL", "FWD", "standard", 85, { pace: 62, shooting: 90, passing: 72, dribbling: 78, defending: 38, physical: 78 }),
  createPlayer("s-fwd-12", "Son Heung-min", "Son", "South Korea", "KR", "FWD", "standard", 86, { pace: 85, shooting: 84, passing: 78, dribbling: 82, defending: 38, physical: 65 }),
  createPlayer("s-fwd-13", "Alexander Isak", "Isak", "Sweden", "SE", "FWD", "standard", 84, { pace: 85, shooting: 82, passing: 68, dribbling: 80, defending: 32, physical: 72 }),
  createPlayer("s-def-11", "Joakim Mæhle", "Mæhle", "Denmark", "DK", "DEF", "standard", 82, { pace: 82, shooting: 58, passing: 68, dribbling: 70, defending: 74, physical: 72 }),
  createPlayer("s-def-12", "Kim Min-jae", "Kim", "South Korea", "KR", "DEF", "standard", 84, { pace: 72, shooting: 35, passing: 55, dribbling: 50, defending: 86, physical: 84 }),
  createPlayer("s-def-13", "Strahinja Pavlović", "Pavlović", "Serbia", "RS", "DEF", "standard", 82, { pace: 72, shooting: 38, passing: 52, dribbling: 48, defending: 82, physical: 85 }),
  createPlayer("s-gk-7", "Kasper Schmeichel", "Schmeichel", "Denmark", "DK", "GK", "standard", 82, { pace: 42, shooting: 14, passing: 48, dribbling: 22, defending: 38, physical: 72 }),
  createPlayer("s-gk-8", "Shuichi Gonda", "Gonda", "Japan", "JP", "GK", "standard", 80, { pace: 42, shooting: 12, passing: 45, dribbling: 20, defending: 36, physical: 74 }),
  createPlayer("s-mid-15", "Wataru Endō", "Endō", "Japan", "JP", "MID", "standard", 82, { pace: 60, shooting: 62, passing: 72, dribbling: 68, defending: 78, physical: 78 }),
  createPlayer("s-fwd-14", "Dusan Vlahović", "Vlahović", "Serbia", "RS", "FWD", "standard", 83, { pace: 78, shooting: 82, passing: 55, dribbling: 72, defending: 30, physical: 82 }),
]

// Common players - a selection, more would be generated from full squad lists
export const COMMON_PLAYERS: Player[] = [
  // GKs
  createPlayer("c-gk-1", "Diogo Costa", "D. Costa", "Portugal", "PT", "GK", "common", 82, { pace: 48, shooting: 16, passing: 52, dribbling: 26, defending: 35, physical: 76 }),
  createPlayer("c-gk-2", "Gregor Kobel", "Kobel", "Switzerland", "CH", "GK", "common", 83, { pace: 46, shooting: 14, passing: 50, dribbling: 24, defending: 34, physical: 78 }),
  createPlayer("c-gk-3", "Guillermo Ochoa", "Ochoa", "Mexico", "MX", "GK", "common", 78, { pace: 42, shooting: 12, passing: 45, dribbling: 22, defending: 38, physical: 72 }),
  createPlayer("c-gk-4", "Matt Turner", "Turner", "USA", "US", "GK", "common", 78, { pace: 44, shooting: 14, passing: 48, dribbling: 22, defending: 34, physical: 74 }),
  createPlayer("c-gk-5", "Yann Sommer", "Sommer", "Switzerland", "CH", "GK", "common", 84, { pace: 42, shooting: 16, passing: 55, dribbling: 28, defending: 38, physical: 70 }),

  // Defenders
  createPlayer("c-def-1", "Sergiño Dest", "Dest", "USA", "US", "DEF", "common", 76, { pace: 82, shooting: 52, passing: 62, dribbling: 68, defending: 68, physical: 62 }),
  createPlayer("c-def-2", "Nayef Aguerd", "Aguerd", "Morocco", "MA", "DEF", "common", 78, { pace: 62, shooting: 35, passing: 55, dribbling: 48, defending: 80, physical: 78 }),
  createPlayer("c-def-3", "César Montes", "Montes", "Mexico", "MX", "DEF", "common", 76, { pace: 68, shooting: 32, passing: 50, dribbling: 42, defending: 78, physical: 80 }),
  createPlayer("c-def-4", "Alistair Johnston", "Johnston", "Canada", "CA", "DEF", "common", 76, { pace: 78, shooting: 42, passing: 58, dribbling: 55, defending: 72, physical: 74 }),
  createPlayer("c-def-5", "Ricardo Pepi", "Pepi", "USA", "US", "DEF", "common", 74, { pace: 72, shooting: 38, passing: 52, dribbling: 50, defending: 70, physical: 72 }),
  createPlayer("c-def-6", "Tosin Adarabioyo", "Tosin", "Nigeria", "NG", "DEF", "common", 78, { pace: 68, shooting: 35, passing: 52, dribbling: 48, defending: 80, physical: 82 }),
  createPlayer("c-def-7", "Stefan de Vrij", "De Vrij", "Netherlands", "NL", "DEF", "common", 80, { pace: 58, shooting: 42, passing: 60, dribbling: 50, defending: 82, physical: 78 }),
  createPlayer("c-def-8", "Gonçalo Inácio", "Inácio", "Portugal", "PT", "DEF", "common", 80, { pace: 68, shooting: 38, passing: 62, dribbling: 55, defending: 82, physical: 76 }),

  // Midfielders
  createPlayer("c-mid-1", "Weston McKennie", "McKennie", "USA", "US", "MID", "common", 78, { pace: 72, shooting: 62, passing: 68, dribbling: 70, defending: 68, physical: 78 }),
  createPlayer("c-mid-2", "Tyler Adams", "Adams", "USA", "US", "MID", "common", 78, { pace: 74, shooting: 55, passing: 68, dribbling: 72, defending: 72, physical: 72 }),
  createPlayer("c-mid-3", "Sofyan Amrabat", "Amrabat", "Morocco", "MA", "MID", "common", 80, { pace: 68, shooting: 55, passing: 68, dribbling: 70, defending: 78, physical: 80 }),
  createPlayer("c-mid-4", "Stephen Eustáquio", "Eustáquio", "Canada", "CA", "MID", "common", 78, { pace: 65, shooting: 62, passing: 72, dribbling: 70, defending: 70, physical: 72 }),
  createPlayer("c-mid-5", "Granit Xhaka", "Xhaka", "Switzerland", "CH", "MID", "common", 82, { pace: 58, shooting: 68, passing: 78, dribbling: 68, defending: 72, physical: 78 }),
  createPlayer("c-mid-6", "Edson Álvarez", "E. Álvarez", "Mexico", "MX", "MID", "common", 80, { pace: 62, shooting: 58, passing: 65, dribbling: 62, defending: 80, physical: 82 }),
  createPlayer("c-mid-7", "Yves Bissouma", "Bissouma", "Mali", "ML", "MID", "common", 80, { pace: 72, shooting: 60, passing: 65, dribbling: 72, defending: 78, physical: 82 }),
  createPlayer("c-mid-8", "Ismael Bennacer", "Bennacer", "Algeria", "DZ", "MID", "common", 80, { pace: 68, shooting: 58, passing: 72, dribbling: 78, defending: 72, physical: 68 }),

  // Forwards
  createPlayer("c-fwd-1", "Gio Reyna", "Reyna", "USA", "US", "FWD", "common", 78, { pace: 78, shooting: 68, passing: 72, dribbling: 80, defending: 32, physical: 58 }),
  createPlayer("c-fwd-2", "Hakim Ziyech", "Ziyech", "Morocco", "MA", "FWD", "common", 80, { pace: 70, shooting: 76, passing: 82, dribbling: 85, defending: 30, physical: 55 }),
  createPlayer("c-fwd-3", "Hirving Lozano", "Lozano", "Mexico", "MX", "FWD", "common", 78, { pace: 88, shooting: 72, passing: 65, dribbling: 80, defending: 28, physical: 62 }),
  createPlayer("c-fwd-4", "Xherdan Shaqiri", "Shaqiri", "Switzerland", "CH", "FWD", "common", 76, { pace: 65, shooting: 78, passing: 75, dribbling: 82, defending: 25, physical: 62 }),
  createPlayer("c-fwd-5", "Sadio Mané", "Mané", "Senegal", "SN", "FWD", "common", 82, { pace: 85, shooting: 78, passing: 68, dribbling: 82, defending: 38, physical: 75 }),
  createPlayer("c-fwd-6", "Richarlison", "Richarlison", "Brazil", "BR", "FWD", "common", 80, { pace: 82, shooting: 76, passing: 60, dribbling: 76, defending: 35, physical: 78 }),
  createPlayer("c-fwd-7", "Breel Embolo", "Embolo", "Switzerland", "CH", "FWD", "common", 78, { pace: 82, shooting: 72, passing: 58, dribbling: 72, defending: 32, physical: 80 }),
  createPlayer("c-fwd-8", "Ademola Lookman", "Lookman", "Nigeria", "NG", "FWD", "common", 82, { pace: 84, shooting: 76, passing: 70, dribbling: 82, defending: 30, physical: 65 }),

  // Japan
  createPlayer("c-def-9", "Ko Itakura", "Itakura", "Japan", "JP", "DEF", "common", 78, { pace: 68, shooting: 35, passing: 58, dribbling: 50, defending: 80, physical: 78 }),
  createPlayer("c-mid-9", "Kaoru Mitoma", "Mitoma", "Japan", "JP", "MID", "common", 80, { pace: 85, shooting: 70, passing: 72, dribbling: 82, defending: 32, physical: 58 }),
  createPlayer("c-fwd-9", "Takuma Asano", "Asano", "Japan", "JP", "FWD", "common", 76, { pace: 88, shooting: 68, passing: 58, dribbling: 72, defending: 28, physical: 65 }),
  createPlayer("c-mid-10", "Daichi Kamada", "Kamada", "Japan", "JP", "MID", "common", 78, { pace: 72, shooting: 70, passing: 74, dribbling: 76, defending: 48, physical: 62 }),

  // South Korea
  createPlayer("c-mid-11", "Lee Kang-in", "Lee Kang-in", "South Korea", "KR", "MID", "common", 80, { pace: 72, shooting: 72, passing: 78, dribbling: 82, defending: 38, physical: 58 }),
  createPlayer("c-fwd-10", "Hwang Hee-chan", "Hwang", "South Korea", "KR", "FWD", "common", 78, { pace: 88, shooting: 72, passing: 62, dribbling: 74, defending: 32, physical: 72 }),
  createPlayer("c-def-10", "Kim Young-gwon", "Kim YG", "South Korea", "KR", "DEF", "common", 76, { pace: 62, shooting: 32, passing: 52, dribbling: 45, defending: 78, physical: 78 }),

  // Australia
  createPlayer("c-gk-6", "Mat Ryan", "Ryan", "Australia", "AU", "GK", "common", 76, { pace: 42, shooting: 12, passing: 45, dribbling: 20, defending: 34, physical: 72 }),
  createPlayer("c-mid-12", "Aaron Mooy", "Mooy", "Australia", "AU", "MID", "common", 76, { pace: 58, shooting: 62, passing: 72, dribbling: 68, defending: 62, physical: 68 }),
  createPlayer("c-fwd-11", "Mitchell Duke", "Duke", "Australia", "AU", "FWD", "common", 72, { pace: 72, shooting: 68, passing: 52, dribbling: 60, defending: 35, physical: 80 }),

  // Saudi Arabia
  createPlayer("c-gk-7", "Mohammed Al-Owais", "Al-Owais", "Saudi Arabia", "SA", "GK", "common", 76, { pace: 44, shooting: 12, passing: 42, dribbling: 18, defending: 36, physical: 76 }),
  createPlayer("c-mid-13", "Salem Al-Dawsari", "Al-Dawsari", "Saudi Arabia", "SA", "MID", "common", 78, { pace: 78, shooting: 72, passing: 72, dribbling: 80, defending: 32, physical: 58 }),
  createPlayer("c-fwd-12", "Firas Al-Buraikan", "Al-Buraikan", "Saudi Arabia", "SA", "FWD", "common", 74, { pace: 80, shooting: 72, passing: 58, dribbling: 72, defending: 25, physical: 68 }),

  // Senegal
  createPlayer("c-def-11", "Kalidou Koulibaly", "Koulibaly", "Senegal", "SN", "DEF", "common", 80, { pace: 68, shooting: 38, passing: 55, dribbling: 52, defending: 84, physical: 85 }),
  createPlayer("c-mid-14", "Idrissa Gueye", "Gueye", "Senegal", "SN", "MID", "common", 78, { pace: 68, shooting: 58, passing: 68, dribbling: 68, defending: 78, physical: 78 }),

  // Cameroon
  createPlayer("c-gk-8", "André Onana", "Onana", "Cameroon", "CM", "GK", "common", 82, { pace: 52, shooting: 18, passing: 62, dribbling: 35, defending: 35, physical: 78 }),
  createPlayer("c-fwd-13", "Eric Maxim Choupo-Moting", "Choupo-Moting", "Cameroon", "CM", "FWD", "common", 76, { pace: 65, shooting: 72, passing: 58, dribbling: 68, defending: 32, physical: 82 }),

  // Ghana
  createPlayer("c-mid-15", "Mohammed Kudus", "Kudus", "Ghana", "GH", "MID", "common", 80, { pace: 78, shooting: 74, passing: 68, dribbling: 82, defending: 42, physical: 72 }),
  createPlayer("c-fwd-14", "Inaki Williams", "I. Williams", "Ghana", "GH", "FWD", "common", 78, { pace: 90, shooting: 72, passing: 58, dribbling: 76, defending: 28, physical: 78 }),
  createPlayer("c-def-12", "Mohammed Salisu", "Salisu", "Ghana", "GH", "DEF", "common", 78, { pace: 72, shooting: 32, passing: 50, dribbling: 48, defending: 80, physical: 82 }),

  // Colombia
  createPlayer("c-fwd-15", "Luis Díaz", "L. Díaz", "Colombia", "CO", "FWD", "common", 82, { pace: 88, shooting: 76, passing: 72, dribbling: 84, defending: 32, physical: 62 }),
  createPlayer("c-mid-16", "James Rodríguez", "James", "Colombia", "CO", "MID", "common", 78, { pace: 55, shooting: 75, passing: 85, dribbling: 78, defending: 30, physical: 52 }),
  createPlayer("c-def-13", "Davinson Sánchez", "D. Sánchez", "Colombia", "CO", "DEF", "common", 78, { pace: 72, shooting: 35, passing: 48, dribbling: 45, defending: 80, physical: 82 }),

  // Ecuador
  createPlayer("c-fwd-16", "Enner Valencia", "E. Valencia", "Ecuador", "EC", "FWD", "common", 78, { pace: 78, shooting: 76, passing: 55, dribbling: 68, defending: 28, physical: 78 }),
  createPlayer("c-mid-17", "Moisés Caicedo", "Caicedo", "Ecuador", "EC", "MID", "common", 82, { pace: 72, shooting: 62, passing: 72, dribbling: 72, defending: 80, physical: 80 }),
  createPlayer("c-def-14", "Pervis Estupiñán", "Estupiñán", "Ecuador", "EC", "DEF", "common", 80, { pace: 85, shooting: 55, passing: 68, dribbling: 68, defending: 74, physical: 72 }),

  // Denmark
  createPlayer("c-fwd-17", "Rasmus Højlund", "Højlund", "Denmark", "DK", "FWD", "common", 80, { pace: 82, shooting: 78, passing: 58, dribbling: 74, defending: 28, physical: 78 }),
  createPlayer("c-def-15", "Andreas Christensen", "Christensen", "Denmark", "DK", "DEF", "common", 80, { pace: 60, shooting: 38, passing: 62, dribbling: 55, defending: 82, physical: 72 }),

  // Sweden
  createPlayer("c-mid-18", "Dejan Kulusevski", "Kulusevski", "Sweden", "SE", "MID", "common", 80, { pace: 78, shooting: 70, passing: 74, dribbling: 80, defending: 42, physical: 72 }),
  createPlayer("c-fwd-18", "Viktor Gyökeres", "Gyökeres", "Sweden", "SE", "FWD", "common", 82, { pace: 82, shooting: 82, passing: 58, dribbling: 76, defending: 32, physical: 82 }),

  // Poland
  createPlayer("c-gk-9", "Wojciech Szczęsny", "Szczęsny", "Poland", "PL", "GK", "common", 82, { pace: 42, shooting: 14, passing: 48, dribbling: 22, defending: 38, physical: 76 }),
  createPlayer("c-mid-19", "Nicola Zalewski", "Zalewski", "Poland", "PL", "MID", "common", 76, { pace: 80, shooting: 58, passing: 68, dribbling: 74, defending: 55, physical: 62 }),
  createPlayer("c-def-16", "Jan Bednarek", "Bednarek", "Poland", "PL", "DEF", "common", 76, { pace: 62, shooting: 32, passing: 48, dribbling: 42, defending: 78, physical: 80 }),

  // Serbia
  createPlayer("c-mid-20", "Sergej Milinković-Savić", "SMS", "Serbia", "RS", "MID", "common", 80, { pace: 62, shooting: 74, passing: 78, dribbling: 76, defending: 62, physical: 82 }),
  createPlayer("c-fwd-19", "Aleksandar Mitrović", "Mitrović", "Serbia", "RS", "FWD", "common", 78, { pace: 62, shooting: 80, passing: 52, dribbling: 62, defending: 35, physical: 85 }),

  // Turkey
  createPlayer("c-def-17", "Merih Demiral", "Demiral", "Turkey", "TR", "DEF", "common", 78, { pace: 70, shooting: 38, passing: 48, dribbling: 45, defending: 82, physical: 82 }),
  createPlayer("c-fwd-20", "Arda Güler", "A. Güler", "Turkey", "TR", "FWD", "common", 80, { pace: 72, shooting: 78, passing: 80, dribbling: 84, defending: 25, physical: 52 }),
  createPlayer("c-mid-21", "Kenan Yıldız", "K. Yıldız", "Turkey", "TR", "MID", "common", 78, { pace: 78, shooting: 72, passing: 72, dribbling: 80, defending: 30, physical: 58 }),

  // Tunisia
  createPlayer("c-def-18", "Dylan Bronn", "Bronn", "Tunisia", "TN", "DEF", "common", 74, { pace: 62, shooting: 35, passing: 50, dribbling: 45, defending: 76, physical: 78 }),
  createPlayer("c-mid-22", "Aïssa Laïdouni", "Laïdouni", "Tunisia", "TN", "MID", "common", 76, { pace: 72, shooting: 58, passing: 68, dribbling: 68, defending: 72, physical: 78 }),

  // Iran
  createPlayer("c-fwd-21", "Mehdi Taremi", "Taremi", "Iran", "IR", "FWD", "common", 80, { pace: 72, shooting: 80, passing: 62, dribbling: 72, defending: 38, physical: 78 }),
  createPlayer("c-gk-10", "Alireza Beiranvand", "Beiranvand", "Iran", "IR", "GK", "common", 76, { pace: 42, shooting: 12, passing: 42, dribbling: 18, defending: 35, physical: 78 }),

  // Costa Rica
  createPlayer("c-gk-11", "Keylor Navas", "Navas", "Costa Rica", "CR", "GK", "common", 80, { pace: 48, shooting: 14, passing: 45, dribbling: 22, defending: 38, physical: 72 }),
  createPlayer("c-def-19", "Francisco Calvo", "Calvo", "Costa Rica", "CR", "DEF", "common", 74, { pace: 68, shooting: 35, passing: 48, dribbling: 42, defending: 74, physical: 76 }),

  // Qatar
  createPlayer("c-fwd-22", "Almoez Ali", "Almoez Ali", "Qatar", "QA", "FWD", "common", 74, { pace: 78, shooting: 72, passing: 52, dribbling: 68, defending: 22, physical: 65 }),
  createPlayer("c-mid-23", "Akram Afif", "Afif", "Qatar", "QA", "MID", "common", 76, { pace: 80, shooting: 68, passing: 72, dribbling: 78, defending: 28, physical: 55 }),

  // Ukraine
  createPlayer("c-fwd-23", "Artem Dovbyk", "Dovbyk", "Ukraine", "UA", "FWD", "common", 80, { pace: 72, shooting: 80, passing: 55, dribbling: 68, defending: 28, physical: 82 }),
  createPlayer("c-mid-24", "Oleksandr Zinchenko", "Zinchenko", "Ukraine", "UA", "MID", "common", 80, { pace: 68, shooting: 58, passing: 78, dribbling: 75, defending: 68, physical: 62 }),
  createPlayer("c-fwd-24", "Mykhailo Mudryk", "Mudryk", "Ukraine", "UA", "FWD", "common", 78, { pace: 92, shooting: 68, passing: 65, dribbling: 80, defending: 25, physical: 55 }),

  // Austria
  createPlayer("c-def-20", "David Alaba", "Alaba", "Austria", "AT", "DEF", "common", 82, { pace: 72, shooting: 62, passing: 72, dribbling: 68, defending: 82, physical: 75 }),
  createPlayer("c-mid-25", "Marcel Sabitzer", "Sabitzer", "Austria", "AT", "MID", "common", 78, { pace: 72, shooting: 72, passing: 72, dribbling: 72, defending: 62, physical: 72 }),
  createPlayer("c-mid-26", "Konrad Laimer", "Laimer", "Austria", "AT", "MID", "common", 78, { pace: 78, shooting: 60, passing: 68, dribbling: 70, defending: 72, physical: 80 }),

  // Scotland
  createPlayer("c-mid-27", "Scott McTominay", "McTominay", "Scotland", "GB-SCT", "MID", "common", 78, { pace: 72, shooting: 72, passing: 68, dribbling: 68, defending: 72, physical: 82 }),
  createPlayer("c-def-21", "Andrew Robertson", "Robertson", "Scotland", "GB-SCT", "DEF", "common", 82, { pace: 78, shooting: 50, passing: 78, dribbling: 68, defending: 76, physical: 72 }),

  // Wales
  createPlayer("c-mid-28", "Aaron Ramsey", "Ramsey", "Wales", "GB-WLS", "MID", "common", 74, { pace: 62, shooting: 68, passing: 72, dribbling: 72, defending: 55, physical: 58 }),

  // Paraguay
  createPlayer("c-def-22", "Omar Alderete", "Alderete", "Paraguay", "PY", "DEF", "common", 76, { pace: 62, shooting: 35, passing: 48, dribbling: 42, defending: 78, physical: 80 }),
  createPlayer("c-mid-29", "Miguel Almirón", "Almirón", "Paraguay", "PY", "MID", "common", 78, { pace: 85, shooting: 70, passing: 72, dribbling: 80, defending: 32, physical: 58 }),

  // Peru
  createPlayer("c-fwd-25", "Gianluca Lapadula", "Lapadula", "Peru", "PE", "FWD", "common", 74, { pace: 68, shooting: 72, passing: 52, dribbling: 65, defending: 30, physical: 78 }),

  // Jamaica
  createPlayer("c-fwd-26", "Leon Bailey", "Bailey", "Jamaica", "JM", "FWD", "common", 78, { pace: 90, shooting: 72, passing: 62, dribbling: 80, defending: 25, physical: 62 }),
  createPlayer("c-mid-30", "Michail Antonio", "Antonio", "Jamaica", "JM", "MID", "common", 76, { pace: 78, shooting: 72, passing: 55, dribbling: 68, defending: 35, physical: 85 }),
]

export const ALL_PLAYERS = [...ELITE_PLAYERS, ...STANDARD_PLAYERS, ...COMMON_PLAYERS]

export function getPlayersByPosition(position: Position): Player[] {
  return ALL_PLAYERS.filter((p) => p.position === position)
}

export function getPlayersByRarity(rarity: Rarity): Player[] {
  return ALL_PLAYERS.filter((p) => p.rarity === rarity)
}

export function getPlayerById(id: string): Player | undefined {
  return ALL_PLAYERS.find((p) => p.id === id)
}
