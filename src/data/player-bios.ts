// Player bios.
//
// Two-layer coverage so every card has SOMETHING to render in the
// composite Story slide:
//
//   1. Curated bios (CURATED_BIOS) — written by hand for the top tier.
//      ~30 World Class entries today; expand to Elite + standout
//      First Team entries over time. Tone: 2-3 sentence bio, fan-voice,
//      no specific match dates (stale fast). The strongest "fun fact"
//      is folded into the closing sentence.
//
//   2. Deterministic fallback (`generateFallbackBio`) — for every
//      player without a curated entry. Combines positional + rank +
//      rating flavour with a player-id hash so each card reads
//      slightly differently rather than as a samey template. Not
//      artisanal but never blank.
//
// The single export `getBio(player)` always returns a string.
// `funFacts` as a separate field is dropped — per ROADMAP, a fact
// either earns its place inside the bio or it doesn't ship at all.

import type { Player } from "@/types"

export const CURATED_BIOS: Record<string, string> = {
  // ---- Forwards ----
  "e-fwd-1":
    "France's generational talent. Blistering pace, two-footed finishing, and a habit of scoring in finals. Hat-trick in the 2022 World Cup final and still walked off losers — a wound he's been waiting four years to settle.",
  "e-fwd-2":
    "A 6'4\" goal machine who treats the penalty area like a personal workspace. Erling Haaland punishes defences that dare give him half a yard, and broke the Premier League single-season scoring record in his debut City year — left foot, right foot, head, doesn't care.",
  "e-fwd-3":
    "Brazil's heir apparent. Left-footed chaos down the wing, stepovers into highlight-reel finishes, and a choreographed dance routine for every goal. The Bernabéu roars every time he touches the ball.",
  "e-fwd-4":
    "The GOAT. Eight Ballons d'Or, a World Cup, and a career that rewrote football's ceiling — and even after the 2022 trophy, every touch is still a threat, every pass still a little poem.",
  "e-fwd-5":
    "Egypt's king. Mohamed Salah has rewritten what a right-winger can be — cut-inside, left-foot curlers, and 20+ goals a season for a decade at Liverpool. Built a school, water system, and hospital wing in his home town of Nagrig along the way.",
  "e-fwd-6":
    "England's captain and all-time top scorer. Harry Kane is the complete number nine — physical in the box, a deep-lying playmaker outside it, and a set-piece threat with either foot. Released from Arsenal's youth academy as a kid for being \"chubby\".",
  "e-fwd-7":
    "Homegrown Arsenal winger who plays with the calm of a man ten years older. Bukayo Saka carries the Gunners' attack and England's right flank — and after missing the decisive penalty at Euro 2020, came back the next tournament as a team leader.",
  "e-fwd-8":
    "England's Premier League Player of the Year. Phil Foden can drop a defence-splitting pass, cut in from the left and curl a finish, or drift into the 10 and run the game — City use him everywhere for a reason. Joined the academy at age 4 and never played for another club.",
  "e-fwd-9":
    "Argentina's reliable finisher. Lautaro Martínez hunts space in the six-yard box like few others, and his partnership with Messi in international finals speaks for itself. \"El Toro\" — the bull — a nickname his dad gave him that stuck.",
  "e-fwd-10":
    "Argentina's pressing machine. Julián Álvarez scores, assists, and runs channels for 95 minutes — and did all three alongside Messi on the way to a World Cup and a Copa América. Scored in both the WC semifinal and final at age 22.",

  // ---- Midfielders ----
  "e-mid-1":
    "England's young inheritance. Jude Bellingham bosses midfields he has no business bossing at his age — goals, assists, defensive work, captain's energy. Birmingham City retired his #22 shirt the day he left for Dortmund at 17.",
  "e-mid-2":
    "The best passer of his generation. Kevin De Bruyne can hit any line, any weight, any foot — and when he's healthy, Belgium and City look unplayable. Famously flopped at Chelsea as a teenager before becoming one of the world's best.",
  "e-mid-3":
    "Spain's midfield metronome. Pedri reads the game two passes ahead of everyone else — possession, rhythm, final-third entries, all from a 22-year-old who looks 17. Won the Kopa Trophy before he'd been a pro for two full years.",
  "e-mid-4":
    "Germany's creative heart. Florian Wirtz ran the Leverkusen side that won the Bundesliga unbeaten — left foot, right foot, inside or outside the box, the ball always goes where he wants. Came back from a full ACL tear before his 20th birthday and didn't lose a step.",
  "e-mid-5":
    "Arsenal's captain and Norway's 10. Martin Ødegaard takes a mid-table Arsenal and turns them into title chasers — short incisive passing, late runs into the box, calm on the armband. Made his Norway debut at 15, the youngest in their senior history.",
  "e-mid-6":
    "Portugal's engine since 2020. Bruno Fernandes lives between the lines — penalty-box arrivals, whipped set pieces, and a shot from distance that turned Manchester United from chaos into Cup contenders. Wears #8 in tribute to Paul Scholes, his boyhood hero.",
  "e-mid-7":
    "The face of Spain's next generation. Lamine Yamal turned 17 mid-Euro and played like he'd been there for a decade — became the youngest goalscorer in European Championship history. Fast, fearless, and famously bathed as a baby by Messi in a charity photo years before Barça signed him.",
  "e-mid-8":
    "Germany's dribbler-in-chief. Jamal Musiala glides past defenders in tight spaces — three left-to-right touches and he's in the box before you've planted your foot. Came through Chelsea's academy in England before picking Germany over the FA at international level.",
  "e-mid-9":
    "2024's Ballon d'Or winner. Rodri is the quiet engine of Manchester City and Spain — positional reads, ball retention, and a knack for scoring knockout-stage winners. Hadn't lost a club match in over a year until a 2024 knee injury broke the streak.",
  "e-mid-10":
    "Uruguay's box-to-box missile. Federico Valverde covers every blade of grass for Real Madrid, and when he plants his right foot from 25 yards, keepers just wave at it. Nicknamed \"Halcón\" — The Falcon — for his relentless counter-press.",

  // ---- Defenders ----
  "e-def-1":
    "The defender every attack has to account for. Virgil van Dijk wins everything in the air, reads the line, and can drop a 60-yard pass on demand. Was washing dishes in Bristol restaurants while playing for Groningen's youth team a decade ago.",
  "e-def-2":
    "Portugal's shield. Rúben Dias is the defender who kills attacks before they start — positional, aerial, and the voice that organises Manchester City's back line. Won Premier League Player of the Season in his first City campaign, unheard of for a defender.",
  "e-def-3":
    "Arsenal's tower. William Saliba spent three years loaned out of the club that bought him before finally taking the shirt — and became one of the best centre-backs in the world within a season. Didn't play a single Premier League minute for Arsenal in his first three years there.",
  "e-def-4":
    "Germany's enforcer. Antonio Rüdiger makes the kind of last-ditch blocks that win Champions League knockouts — and at Real Madrid, he's turned himself into a big-occasion specialist. Has won the UCL with both Chelsea and Madrid.",
  "e-def-5":
    "Croatia's modern defender. Joško Gvardiol slots across the back line or wide left, carries the ball into midfield, and defends like a throwback when he has to. Wore a protective face mask at the 2022 World Cup after breaking his nose weeks before, and kept it as a signature.",
  "e-def-6":
    "England's crossing wizard. Trent Alexander-Arnold's right foot has more assists than most midfielders — Liverpool's set-piece routine might as well be a one-man act. Started in Liverpool's academy as a midfielder before Klopp converted him to right-back.",
  "e-def-7":
    "Morocco's rocket. Achraf Hakimi attacks more than he defends — and at PSG, that's a feature not a bug. The engine of Morocco's historic 2022 semifinal run, and the player who knocked out his childhood-neighbour Spain to get there.",

  // ---- Goalkeepers ----
  "e-gk-1":
    "Belgium's 6'6\" wall. Thibaut Courtois plays the penalty area from back post to front — and on his biggest nights he puts on the kind of shot-stopping clinic that wins trophies on its own. Made nine saves in the 2022 Champions League final, the most by any keeper in a UCL final this century.",
  "e-gk-2":
    "Brazil's last line. Alisson Becker is the complete keeper — shot-stopping, distribution, command of his area, and the odd 95th-minute headed goal thrown in. Scored a stoppage-time winner for Liverpool with a header from a corner in 2021.",
  "e-gk-3":
    "Argentina's penalty specialist. Emiliano Martínez talked his way into Lionel Messi's World Cup story and stopped the decisive penalty in the 2022 final. Lifted the Golden Glove and did an unrepeatable celebration with the trophy on the way home.",
}

// ---------- Deterministic fallback for uncurated players ----------
//
// Returns a serviceable bio for any Player object. Hashed off player.id
// so the same card always reads the same way between reloads, but
// different players land different combinations. Three layers:
//   * Opening: positional flavour
//   * Middle: rank flavour
//   * Closing: rating flavour
// Three-by-three-by-three template space gives ~27 base combinations
// before nation/rating substitutions, which is enough variety that the
// long tail doesn't read as templated.

const OPENINGS: Record<Player["position"], readonly string[]> = {
  FWD: [
    "{nation}'s goal threat.",
    "Striker for {nation}.",
    "Forward who will be marked tightly all tournament.",
    "{nation}'s box occupier.",
  ],
  MID: [
    "{nation}'s engine in midfield.",
    "Plays the middle for {nation}.",
    "{nation}'s tempo-setter.",
    "{nation}'s midfield connector.",
  ],
  DEF: [
    "Anchors the {nation} back line.",
    "{nation}'s defender.",
    "{nation}'s centre-half presence.",
    "Reads the line for {nation}.",
  ],
  GK: [
    "{nation}'s goalkeeper.",
    "Wears the gloves for {nation}.",
    "{nation}'s last line of defence.",
    "{nation}'s shot-stopper.",
  ],
}

const MIDDLES: Record<Player["rank"], string> = {
  "world-class":
    "Among the very best at his position in world football.",
  "elite":
    "An elite international with consistent club minutes at the top level.",
  "first-team":
    "A reliable first-team contributor at his club.",
  "squad-player":
    "A squad rotation player with international caps to his name.",
}

const CLOSINGS: readonly { min: number; lines: readonly string[] }[] = [
  { min: 90, lines: [
    "Carries the team when the moment demands it.",
    "Will decide knockout games on his own.",
  ] },
  { min: 86, lines: [
    "A name nobody overlooks on the team-sheet.",
    "Brings game-changing minutes whenever he's on.",
  ] },
  { min: 81, lines: [
    "Has the tools to make a moment when the chance arrives.",
    "Brings the kind of cameos that swing tight games.",
  ] },
  { min: 76, lines: [
    "Looks to turn club minutes into a tournament impact.",
    "A useful option off the bench in tight knockouts.",
  ] },
  { min: 0, lines: [
    "Will be hoping the tournament gives him a breakthrough moment.",
    "Camp depth — there to keep the senior names sharp in training.",
  ] },
]

function hash(s: string): number {
  let h = 0
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0
  return Math.abs(h)
}

function generateFallbackBio(player: Player): string {
  const seed = hash(player.id)
  const openings = OPENINGS[player.position]
  const opening = openings[seed % openings.length].replace("{nation}", player.nationality)
  const middle = MIDDLES[player.rank]
  const tier = CLOSINGS.find((t) => player.rating >= t.min) ?? CLOSINGS[CLOSINGS.length - 1]
  const closing = tier.lines[(seed >> 5) % tier.lines.length]
  return `${opening} ${middle} ${closing}`
}

/** Returns a non-empty bio for any player. Curated content if available,
 *  generated fallback otherwise. Callers don't need to null-check. */
export function getBio(player: Player): string {
  return CURATED_BIOS[player.id] ?? generateFallbackBio(player)
}

/** True when the bio for this player is from the curated layer (vs the
 *  deterministic fallback). UI can use this to mute or de-emphasise the
 *  fallback bios if it cares to differentiate. */
export function isBioCurated(playerId: string): boolean {
  return playerId in CURATED_BIOS
}
